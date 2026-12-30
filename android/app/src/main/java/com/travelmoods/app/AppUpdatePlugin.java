package com.travelmoods.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

    private static final String DEFAULT_APK_MANIFEST_URL =
            "https://github.com/akramiyi/travel-moods/releases/download/latest/apk-manifest.json";
    private static final String GITHUB_RELEASES_API =
            "https://api.github.com/repos/akramiyi/travel-moods/releases/latest";
    private static final String FALLBACK_RELEASES_URL =
            "https://github.com/akramiyi/travel-moods/releases/latest";
    private static final String DEFAULT_APK_URL =
            "https://github.com/akramiyi/travel-moods/releases/download/latest/travel-moods.apk";
    private static final Pattern VERSION_TAG_PATTERN =
            Pattern.compile("\\[tm-version:(\\d+):([^\\]]+)\\]");
    private static final Pattern SIGNED_TAG_PATTERN =
            Pattern.compile("\\[tm-signed:(release|debug)\\]");

    private static final int PARALLEL_STREAMS = 4;
    private static final long MIN_PARALLEL_BYTES = 1_500_000L;
    private static final int STREAM_BUFFER_BYTES = 64 * 1024;
    private static final int PROGRESS_EMIT_INTERVAL_MS = 140;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService downloadExecutor = Executors.newSingleThreadExecutor();
    private final AtomicLong downloadSeq = new AtomicLong(0L);
    private final Object progressLock = new Object();

    private static class InstalledAppMeta {
        long versionCode;
        String versionName;
        boolean isDebuggable;
        boolean canRequestInstall;
        String packageName;
        String nativeSignature;
    }

    private static class HeadProbeResult {
        final String resolvedUrl;
        final long contentLength;
        final boolean acceptRanges;

        HeadProbeResult(String resolvedUrl, long contentLength, boolean acceptRanges) {
            this.resolvedUrl = resolvedUrl;
            this.contentLength = contentLength;
            this.acceptRanges = acceptRanges;
        }
    }

    private InstalledAppMeta readInstalledMeta() {
        InstalledAppMeta meta = new InstalledAppMeta();
        Context ctx = getContext();
        meta.packageName = ctx.getPackageName();
        meta.versionCode = 1L;
        meta.versionName = "1.0";
        meta.isDebuggable = (ctx.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        meta.canRequestInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
                ctx.getPackageManager().canRequestPackageInstalls();
        String sig = "";
        try {
            sig = BuildConfig.NATIVE_SIGNATURE != null ? BuildConfig.NATIVE_SIGNATURE : "";
        } catch (Throwable ignored) {
        }
        meta.nativeSignature = sig;
        try {
            PackageInfo info = Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    ? ctx.getPackageManager().getPackageInfo(
                            meta.packageName, PackageManager.PackageInfoFlags.of(0))
                    : ctx.getPackageManager().getPackageInfo(meta.packageName, 0);
            meta.versionCode = PackageInfoCompat.getLongVersionCode(info);
            if (info.versionName != null && !info.versionName.isEmpty()) {
                meta.versionName = info.versionName;
            }
        } catch (Throwable ignored) {
        }
        return meta;
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        InstalledAppMeta meta = readInstalledMeta();
        JSObject res = new JSObject();
        res.put("versionCode", meta.versionCode);
        res.put("versionName", meta.versionName);
        res.put("packageName", meta.packageName);
        res.put("isDebugBuild", meta.isDebuggable);
        res.put("canRequestPackageInstalls", meta.canRequestInstall);
        res.put("nativeSignature", meta.nativeSignature);
        call.resolve(res);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            JSObject res = new JSObject();
            res.put("opened", false);
            res.put("alreadyAllowed", true);
            call.resolve(res);
            return;
        }
        try {
            Context ctx = getContext();
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject res = new JSObject();
            res.put("opened", true);
            res.put("alreadyAllowed", false);
            call.resolve(res);
        } catch (Throwable err) {
            call.reject("Unable to open install permission settings", err.getMessage());
        }
    }

    @PluginMethod
    public void checkForApkUpdate(PluginCall call) {
        final InstalledAppMeta meta = readInstalledMeta();
        executor.execute(() -> {
            try {
                long remoteVersionCode = 0L;
                String remoteVersionName = "";
                String remoteSignedMode = "";
                String remoteNativeSignature = "";
                long minOtaVersionCode = 0L;
                long apkSize = 0L;
                String publishedAt = "";
                String apkUrl = DEFAULT_APK_URL;
                String releaseUrl = FALLBACK_RELEASES_URL;

                // Fast path: 1 direct request to apk-manifest.json (avoids api.github.com round trip & IP rate limit)
                try {
                    String mRaw = fetchText(DEFAULT_APK_MANIFEST_URL + "?t=" + System.currentTimeMillis(), 5000, 7000);
                    if (mRaw != null && !mRaw.isEmpty()) {
                        JSONObject m = new JSONObject(mRaw);
                        remoteVersionCode = m.optLong("versionCode", 0L);
                        remoteVersionName = m.optString("versionName", "");
                        remoteSignedMode = m.optString("signedMode", "");
                        remoteNativeSignature = m.optString("nativeSignature", "");
                        minOtaVersionCode = m.optLong("minNativeVersionCode", 0L);
                        apkSize = m.optLong("sizeBytes", 0L);
                        publishedAt = m.optString("publishedAt", "");
                        String mApkUrl = m.optString("downloadUrl", "");
                        if (mApkUrl.startsWith("https://")) apkUrl = mApkUrl;
                    }
                } catch (Throwable ignored) {
                }

                // Fallback to GitHub Releases API only if fast manifest lookup failed
                if (remoteVersionCode <= 0L) {
                    String relBody = fetchText(GITHUB_RELEASES_API, 6000, 8000);
                    if (relBody == null || relBody.isEmpty()) {
                        call.reject("Failed to query APK update manifest");
                        return;
                    }
                    JSONObject rel = new JSONObject(relBody);
                    releaseUrl = rel.optString("html_url", FALLBACK_RELEASES_URL);
                    publishedAt = rel.optString("published_at", "");
                    String notes = rel.optString("body", "");
                    String apkManifestUrl = "";

                    JSONArray assets = rel.optJSONArray("assets");
                    if (assets != null) {
                        for (int i = 0; i < assets.length(); i++) {
                            JSONObject asset = assets.optJSONObject(i);
                            if (asset == null) continue;
                            String name = asset.optString("name", "");
                            if (name.endsWith(".apk")) {
                                apkUrl = asset.optString("browser_download_url", apkUrl);
                                apkSize = asset.optLong("size", 0L);
                                String upd = asset.optString("updated_at", "");
                                if (!upd.isEmpty()) publishedAt = upd;
                            } else if ("apk-manifest.json".equals(name)) {
                                apkManifestUrl = asset.optString("browser_download_url", "");
                            }
                        }
                    }

                    if (!apkManifestUrl.isEmpty()) {
                        try {
                            String mRaw = fetchText(apkManifestUrl, 5000, 7000);
                            if (mRaw != null && !mRaw.isEmpty()) {
                                JSONObject m = new JSONObject(mRaw);
                                remoteVersionCode = m.optLong("versionCode", 0L);
                                remoteVersionName = m.optString("versionName", "");
                                remoteSignedMode = m.optString("signedMode", "");
                                remoteNativeSignature = m.optString("nativeSignature", "");
                                minOtaVersionCode = m.optLong("minNativeVersionCode", 0L);
                                String mApkUrl = m.optString("downloadUrl", "");
                                if (mApkUrl.startsWith("https://")) apkUrl = mApkUrl;
                            }
                        } catch (Throwable ignored) {
                        }
                    }

                    if (remoteVersionCode <= 0L && !notes.isEmpty()) {
                        Matcher vm = VERSION_TAG_PATTERN.matcher(notes);
                        if (vm.find()) {
                            try {
                                remoteVersionCode = Long.parseLong(vm.group(1));
                                remoteVersionName = vm.group(2);
                            } catch (NumberFormatException ignored) {
                            }
                        }
                        Matcher sm = SIGNED_TAG_PATTERN.matcher(notes);
                        if (sm.find()) {
                            remoteSignedMode = sm.group(1);
                        }
                    }
                }

                boolean remoteIsRelease = "release".equalsIgnoreCase(remoteSignedMode);
                boolean requiresReinstall = meta.isDebuggable && remoteIsRelease;
                boolean updateAvailable = remoteVersionCode > meta.versionCode;
                boolean nativeSignatureMismatch =
                        !remoteNativeSignature.isEmpty() && !remoteNativeSignature.equals(meta.nativeSignature);
                boolean nativeUpdateRequired =
                        meta.versionCode < minOtaVersionCode ||
                        requiresReinstall ||
                        (updateAvailable && (meta.nativeSignature.isEmpty() || nativeSignatureMismatch));

                JSObject res = new JSObject();
                res.put("updateAvailable", updateAvailable);
                res.put("nativeUpdateRequired", nativeUpdateRequired);
                res.put("installedVersionCode", meta.versionCode);
                res.put("installedVersionName", meta.versionName);
                res.put("installedNativeSignature", meta.nativeSignature);
                res.put("isDebugBuild", meta.isDebuggable);
                res.put("remoteVersionCode", remoteVersionCode);
                res.put("remoteVersionName", remoteVersionName.isEmpty() ? "Latest" : remoteVersionName);
                res.put("remoteSignedMode", remoteSignedMode.isEmpty() ? "unknown" : remoteSignedMode);
                res.put("nativeSignature", remoteNativeSignature);
                res.put("minOtaVersionCode", minOtaVersionCode);
                res.put("requiresReinstall", requiresReinstall);
                res.put("canInstall", meta.canRequestInstall);
                res.put("downloadUrl", apkUrl);
                res.put("releaseUrl", releaseUrl);
                res.put("sizeBytes", apkSize);
                res.put("publishedAt", publishedAt);
                call.resolve(res);
            } catch (Throwable err) {
                call.reject("Update check error: " + err.getMessage());
            }
        });
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String rawUrl = call.getString("url", DEFAULT_APK_URL);
        if (rawUrl == null || !rawUrl.startsWith("https://")) {
            call.reject("Invalid APK URL");
            return;
        }
        Context ctx = getContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                !ctx.getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent settingsIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName()));
                settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(settingsIntent);
            } catch (Throwable ignored) {
            }
            JSObject out = new JSObject();
            out.put("status", "permission_required");
            call.resolve(out);
            return;
        }

        File baseExtDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (baseExtDir == null) {
            call.reject("External downloads directory unavailable");
            return;
        }
        File updatesDir = new File(baseExtDir, "updates");
        if (!updatesDir.exists() && !updatesDir.mkdirs()) {
            call.reject("Failed to create updates directory");
            return;
        }

        final long seq = downloadSeq.incrementAndGet();
        final File partFile = new File(updatesDir, "travel-moods-update.apk.part");
        final File outFile = new File(updatesDir, "travel-moods-update.apk");

        emitProgress(0, 0L, 0L, "downloading", "Connecting...");

        downloadExecutor.execute(() -> runDirectApkDownload(ctx, rawUrl, seq, partFile, outFile));

        JSObject res = new JSObject();
        res.put("status", "started");
        call.resolve(res);
    }

    private void runDirectApkDownload(
            Context ctx, String rawUrl, long seq, File partFile, File outFile) {
        try {
            if (partFile.exists()) partFile.delete();
            if (outFile.exists()) outFile.delete();

            HeadProbeResult head = probeUrl(rawUrl, 8000);
            if (seq != downloadSeq.get()) return;

            String targetUrl = head.resolvedUrl;
            long expectedSize = head.contentLength;
            boolean ok = false;

            if (head.acceptRanges && expectedSize >= MIN_PARALLEL_BYTES) {
                ok = downloadParallelRanges(targetUrl, expectedSize, partFile, seq);
            }
            if (!ok && seq == downloadSeq.get()) {
                if (partFile.exists()) partFile.delete();
                long streamedSize = downloadSingleStream(targetUrl, expectedSize, partFile, seq);
                if (streamedSize > 0) {
                    expectedSize = expectedSize > 0 ? expectedSize : streamedSize;
                    ok = true;
                }
            }

            if (seq != downloadSeq.get()) return;

            if (!ok || !isValidApkFile(partFile, expectedSize)) {
                if (partFile.exists()) partFile.delete();
                emitProgress(0, 0L, Math.max(0L, expectedSize), "error", "APK download incomplete or corrupted");
                return;
            }

            if (outFile.exists()) outFile.delete();
            if (!partFile.renameTo(outFile)) {
                copyFileBytes(partFile, outFile);
                partFile.delete();
            }

            long finalLen = outFile.length();
            emitProgress(100, finalLen, finalLen, "installing", "Opening Android package installer...");
            launchApkInstaller(ctx, outFile);
        } catch (Throwable err) {
            if (seq == downloadSeq.get()) {
                if (partFile.exists()) partFile.delete();
                emitProgress(0, 0L, 0L, "error", "Download failed: " + err.getMessage());
            }
        }
    }

    private HeadProbeResult probeUrl(String urlStr, int timeoutMs) {
        String current = urlStr;
        for (int hops = 0; hops < 8; hops++) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(current).openConnection();
                conn.setRequestMethod("HEAD");
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(timeoutMs);
                conn.setReadTimeout(timeoutMs);
                conn.setRequestProperty("Accept-Encoding", "identity");
                conn.setRequestProperty("User-Agent", "TravelMoods-Android-Updater/2.0");
                int code = conn.getResponseCode();
                if (isRedirect(code)) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) break;
                    current = new URL(new URL(current), loc).toString();
                    continue;
                }
                if (code >= 200 && code < 300) {
                    long len = conn.getContentLengthLong();
                    String ranges = conn.getHeaderField("Accept-Ranges");
                    boolean supportsRanges = ranges != null && ranges.toLowerCase().contains("bytes");
                    return new HeadProbeResult(current, len, supportsRanges);
                }
                break;
            } catch (Throwable ignored) {
                break;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return new HeadProbeResult(current, -1L, false);
    }

    private boolean downloadParallelRanges(
            String resolvedUrl, long totalBytes, File partFile, long seq) {
        try (RandomAccessFile raf = new RandomAccessFile(partFile, "rw")) {
            raf.setLength(totalBytes);
        } catch (IOException err) {
            return false;
        }

        final AtomicLong totalRead = new AtomicLong(0L);
        final int[] lastPct = new int[] { -1 };
        final long[] lastEmitAt = new long[] { 0L };

        ExecutorService pool = Executors.newFixedThreadPool(PARALLEL_STREAMS);
        List<Future<Boolean>> futures = new ArrayList<>(PARALLEL_STREAMS);
        long baseChunk = totalBytes / PARALLEL_STREAMS;

        try {
            for (int i = 0; i < PARALLEL_STREAMS; i++) {
                final long start = i * baseChunk;
                final long end = (i == PARALLEL_STREAMS - 1) ? (totalBytes - 1) : ((i + 1) * baseChunk - 1);
                Callable<Boolean> task = () -> downloadRangeChunk(
                        resolvedUrl, partFile, start, end, totalBytes, seq, totalRead, lastPct, lastEmitAt);
                futures.add(pool.submit(task));
            }
            for (Future<Boolean> f : futures) {
                if (!Boolean.TRUE.equals(f.get())) {
                    return false;
                }
            }
            return seq == downloadSeq.get() && totalRead.get() == totalBytes;
        } catch (Throwable err) {
            return false;
        } finally {
            pool.shutdownNow();
        }
    }

    private boolean downloadRangeChunk(
            String resolvedUrl,
            File partFile,
            long rangeStart,
            long rangeEnd,
            long totalBytes,
            long seq,
            AtomicLong totalRead,
            int[] lastPct,
            long[] lastEmitAt) {
        long cursor = rangeStart;
        byte[] buf = new byte[STREAM_BUFFER_BYTES];

        for (int attempt = 0; attempt < 2; attempt++) {
            HttpURLConnection conn = null;
            try (RandomAccessFile raf = new RandomAccessFile(partFile, "rw")) {
                raf.seek(cursor);
                conn = openGetFollowingRedirects(resolvedUrl, cursor, rangeEnd, 8000, 15000);
                if (conn == null) continue;
                int code = conn.getResponseCode();
                if (code != HttpURLConnection.HTTP_PARTIAL && code != HttpURLConnection.HTTP_OK) {
                    continue;
                }
                if (code == HttpURLConnection.HTTP_OK && rangeStart > 0) {
                    // Server ignored Range header; abort parallel and fall back to single stream
                    return false;
                }
                try (InputStream in = new BufferedInputStream(conn.getInputStream(), STREAM_BUFFER_BYTES)) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        if (seq != downloadSeq.get()) return false;
                        long remaining = (rangeEnd - cursor) + 1L;
                        if (remaining <= 0) break;
                        int toWrite = (int) Math.min(n, remaining);
                        raf.write(buf, 0, toWrite);
                        cursor += toWrite;
                        long nowTotal = totalRead.addAndGet(toWrite);
                        maybeEmitThrottledProgress(nowTotal, totalBytes, lastPct, lastEmitAt);
                        if (cursor > rangeEnd) break;
                    }
                }
                if (cursor > rangeEnd) return true;
            } catch (Throwable ignored) {
                // Retry once from exact cursor
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return cursor > rangeEnd;
    }

    private long downloadSingleStream(
            String urlStr, long knownTotal, File partFile, long seq) throws IOException {
        HttpURLConnection conn = openGetFollowingRedirects(urlStr, -1L, -1L, 8000, 20000);
        if (conn == null) {
            throw new IOException("Unable to connect");
        }
        try {
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) {
                throw new IOException("HTTP " + code);
            }
            long headerLen = conn.getContentLengthLong();
            long total = headerLen > 0 ? headerLen : knownTotal;
            long written = 0L;
            int[] lastPct = new int[] { -1 };
            long[] lastEmitAt = new long[] { 0L };
            byte[] buf = new byte[STREAM_BUFFER_BYTES];

            try (InputStream in = new BufferedInputStream(conn.getInputStream(), STREAM_BUFFER_BYTES);
                 BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(partFile), STREAM_BUFFER_BYTES)) {
                int n;
                while ((n = in.read(buf)) != -1) {
                    if (seq != downloadSeq.get()) return -1L;
                    out.write(buf, 0, n);
                    written += n;
                    maybeEmitThrottledProgress(written, total, lastPct, lastEmitAt);
                }
                out.flush();
            }
            return written;
        } finally {
            conn.disconnect();
        }
    }

    private HttpURLConnection openGetFollowingRedirects(
            String urlStr, long rangeStart, long rangeEnd, int connectMs, int readMs) throws IOException {
        String current = urlStr;
        for (int hops = 0; hops < 8; hops++) {
            HttpURLConnection conn = (HttpURLConnection) new URL(current).openConnection();
            conn.setRequestMethod("GET");
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(connectMs);
            conn.setReadTimeout(readMs);
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "TravelMoods-Android-Updater/2.0");
            if (rangeStart >= 0 && rangeEnd >= rangeStart) {
                conn.setRequestProperty("Range", "bytes=" + rangeStart + "-" + rangeEnd);
            }
            int code = conn.getResponseCode();
            if (isRedirect(code)) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) return null;
                current = new URL(new URL(current), loc).toString();
                continue;
            }
            return conn;
        }
        return null;
    }

    private boolean isRedirect(int code) {
        return code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308;
    }

    private void maybeEmitThrottledProgress(
            long downloaded, long total, int[] lastPct, long[] lastEmitAt) {
        int pct = total > 0 ? (int) Math.min(99, (downloaded * 100L) / total) : 0;
        long now = System.currentTimeMillis();
        synchronized (progressLock) {
            if (pct == lastPct[0] && (now - lastEmitAt[0]) < PROGRESS_EMIT_INTERVAL_MS) {
                return;
            }
            if ((now - lastEmitAt[0]) < PROGRESS_EMIT_INTERVAL_MS && pct < 99) {
                return;
            }
            lastPct[0] = pct;
            lastEmitAt[0] = now;
        }
        emitProgress(pct, downloaded, Math.max(0L, total), "downloading", "Downloading update...");
    }

    private boolean isValidApkFile(File apk, long expectedSize) {
        if (apk == null || !apk.exists()) return false;
        long len = apk.length();
        if (len < 512L * 1024L) return false;
        if (expectedSize > 0L && len != expectedSize) return false;
        // Verify APK starts with ZIP magic bytes ('PK')
        try (FileInputStream fis = new FileInputStream(apk)) {
            int b0 = fis.read();
            int b1 = fis.read();
            return b0 == 0x50 && b1 == 0x4B;
        } catch (IOException err) {
            return false;
        }
    }

    private void copyFileBytes(File src, File dst) throws IOException {
        byte[] buf = new byte[STREAM_BUFFER_BYTES];
        try (InputStream in = new BufferedInputStream(new FileInputStream(src), STREAM_BUFFER_BYTES);
             BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(dst), STREAM_BUFFER_BYTES)) {
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            out.flush();
        }
    }

    private void launchApkInstaller(Context ctx, File apk) {
        try {
            Uri apkUri = FileProvider.getUriForFile(
                    ctx, ctx.getPackageName() + ".fileprovider", apk);
            Intent installIntent = new Intent(Intent.ACTION_VIEW);
            installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(installIntent);
        } catch (Throwable err) {
            emitProgress(100, apk.length(), apk.length(), "error",
                    "Installer launch failed: " + err.getMessage());
        }
    }

    private void emitProgress(int percent, long downloaded, long total, String status, String message) {
        JSObject ev = new JSObject();
        ev.put("percent", percent);
        ev.put("downloadedBytes", downloaded);
        ev.put("totalBytes", total);
        ev.put("status", status);
        ev.put("message", message);
        notifyListeners("apkDownloadProgress", ev);
    }

    private String fetchText(String urlStr, int connectMs, int readMs) throws Exception {
        String current = urlStr;
        for (int hops = 0; hops < 6; hops++) {
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(current).openConnection();
                conn.setInstanceFollowRedirects(false);
                conn.setConnectTimeout(connectMs);
                conn.setReadTimeout(readMs);
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("User-Agent", "TravelMoods-Android-Updater/2.0");
                int code = conn.getResponseCode();
                if (isRedirect(code)) {
                    String loc = conn.getHeaderField("Location");
                    if (loc == null || loc.isEmpty()) throw new RuntimeException("Empty redirect");
                    current = new URL(new URL(current), loc).toString();
                    continue;
                }
                if (code < 200 || code >= 300) {
                    throw new RuntimeException("HTTP " + code);
                }
                try (BufferedReader br = new BufferedReader(
                        new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                    StringBuilder sb = new StringBuilder();
                    String line;
                    while ((line = br.readLine()) != null) {
                        sb.append(line).append('\n');
                    }
                    return sb.toString();
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        throw new RuntimeException("Too many redirects");
    }

    @Override
    protected void handleOnDestroy() {
        downloadSeq.incrementAndGet();
        executor.shutdownNow();
        downloadExecutor.shutdownNow();
        super.handleOnDestroy();
    }
}
