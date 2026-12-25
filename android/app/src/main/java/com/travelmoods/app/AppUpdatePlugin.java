package com.travelmoods.app;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.content.pm.PackageInfoCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "AppUpdate")
public class AppUpdatePlugin extends Plugin {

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

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private volatile long activeDownloadId = -1L;
    private volatile File pendingApkFile = null;
    private BroadcastReceiver downloadReceiver = null;
    private final Runnable progressPoller = new Runnable() {
        @Override
        public void run() {
            pollDownloadProgress();
        }
    };

    private static class InstalledAppMeta {
        long versionCode;
        String versionName;
        boolean isDebuggable;
        boolean canRequestInstall;
        String packageName;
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
                String relBody = fetchText(GITHUB_RELEASES_API);
                if (relBody == null || relBody.isEmpty()) {
                    call.reject("Failed to query GitHub Releases");
                    return;
                }
                JSONObject rel = new JSONObject(relBody);
                String releaseUrl = rel.optString("html_url", FALLBACK_RELEASES_URL);
                String publishedAt = rel.optString("published_at", "");
                String notes = rel.optString("body", "");

                String apkUrl = DEFAULT_APK_URL;
                String apkManifestUrl = "";
                long apkSize = 0L;
                String apkUpdatedAt = publishedAt;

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
                            if (!upd.isEmpty()) apkUpdatedAt = upd;
                        } else if ("apk-manifest.json".equals(name)) {
                            apkManifestUrl = asset.optString("browser_download_url", "");
                        }
                    }
                }

                long remoteVersionCode = 0L;
                String remoteVersionName = "";
                String remoteSignedMode = "";
                long minOtaVersionCode = 0L;

                if (!apkManifestUrl.isEmpty()) {
                    try {
                        String mRaw = fetchText(apkManifestUrl);
                        if (mRaw != null && !mRaw.isEmpty()) {
                            JSONObject m = new JSONObject(mRaw);
                            remoteVersionCode = m.optLong("versionCode", 0L);
                            remoteVersionName = m.optString("versionName", "");
                            remoteSignedMode = m.optString("signedMode", "");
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

                boolean remoteIsRelease = "release".equalsIgnoreCase(remoteSignedMode);
                boolean requiresReinstall = meta.isDebuggable && remoteIsRelease;
                boolean updateAvailable = remoteVersionCode > meta.versionCode;

                JSObject res = new JSObject();
                res.put("updateAvailable", updateAvailable);
                res.put("installedVersionCode", meta.versionCode);
                res.put("installedVersionName", meta.versionName);
                res.put("isDebugBuild", meta.isDebuggable);
                res.put("remoteVersionCode", remoteVersionCode);
                res.put("remoteVersionName", remoteVersionName.isEmpty() ? "Latest" : remoteVersionName);
                res.put("remoteSignedMode", remoteSignedMode.isEmpty() ? "unknown" : remoteSignedMode);
                res.put("minOtaVersionCode", minOtaVersionCode);
                res.put("requiresReinstall", requiresReinstall);
                res.put("canInstall", meta.canRequestInstall);
                res.put("downloadUrl", apkUrl);
                res.put("releaseUrl", releaseUrl);
                res.put("sizeBytes", apkSize);
                res.put("publishedAt", apkUpdatedAt);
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

        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) {
            call.reject("DownloadManager unavailable");
            return;
        }

        cleanupActiveDownload(ctx, dm);

        File baseExtDir = ctx.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (baseExtDir == null) {
            call.reject("External downloads directory unavailable");
            return;
        }
        File updatesDir = new File(baseExtDir, "updates");
        if (!updatesDir.exists()) {
            updatesDir.mkdirs();
        }
        File outFile = new File(updatesDir, "travel-moods-update.apk");
        if (outFile.exists()) {
            // Delete previous partial/old APK before enqueueing fresh download
            outFile.delete();
        }
        pendingApkFile = outFile;

        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(rawUrl));
        req.setTitle("Travel Moods Update");
        req.setDescription("Downloading latest Android APK...");
        req.setMimeType("application/vnd.android.package-archive");
        req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        req.setAllowedOverMetered(true);
        req.setAllowedOverRoaming(true);
        req.setDestinationInExternalFilesDir(
                ctx, Environment.DIRECTORY_DOWNLOADS, "updates/travel-moods-update.apk");

        registerCompletionReceiver(ctx);
        activeDownloadId = dm.enqueue(req);
        emitProgress(0, 0L, 0L, "downloading", "Starting download...");
        mainHandler.removeCallbacks(progressPoller);
        mainHandler.postDelayed(progressPoller, 400);

        JSObject res = new JSObject();
        res.put("status", "started");
        res.put("downloadId", activeDownloadId);
        call.resolve(res);
    }

    private void registerCompletionReceiver(Context ctx) {
        unregisterCompletionReceiver(ctx);
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null) return;
                long finishedId = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
                if (finishedId == -1L || finishedId != activeDownloadId) return;
                handleDownloadFinished(context);
            }
        };
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        ContextCompat.registerReceiver(ctx, downloadReceiver, filter, ContextCompat.RECEIVER_EXPORTED);
    }

    private void unregisterCompletionReceiver(Context ctx) {
        if (downloadReceiver != null) {
            try {
                ctx.unregisterReceiver(downloadReceiver);
            } catch (Throwable ignored) {
            }
            downloadReceiver = null;
        }
    }

    private void cleanupActiveDownload(Context ctx, DownloadManager dm) {
        mainHandler.removeCallbacks(progressPoller);
        if (activeDownloadId != -1L && dm != null) {
            try {
                dm.remove(activeDownloadId);
            } catch (Throwable ignored) {
            }
            activeDownloadId = -1L;
        }
        unregisterCompletionReceiver(ctx);
    }

    private void pollDownloadProgress() {
        long dlId = activeDownloadId;
        if (dlId == -1L) return;
        Context ctx = getContext();
        if (ctx == null) return;
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        if (dm == null) return;

        DownloadManager.Query q = new DownloadManager.Query().setFilterById(dlId);
        try (Cursor c = dm.query(q)) {
            if (c != null && c.moveToFirst()) {
                int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long downloaded = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                int pct = total > 0 ? (int) Math.min(100, (downloaded * 100L) / total) : 0;
                if (status == DownloadManager.STATUS_SUCCESSFUL) {
                    handleDownloadFinished(ctx);
                    return;
                } else if (status == DownloadManager.STATUS_FAILED) {
                    cleanupActiveDownload(ctx, dm);
                    emitProgress(0, downloaded, total, "error", "APK download failed");
                    return;
                } else {
                    emitProgress(pct, downloaded, total, "downloading", "Downloading update...");
                }
            }
        } catch (Throwable ignored) {
        }
        if (activeDownloadId != -1L) {
            mainHandler.postDelayed(progressPoller, 450);
        }
    }

    private void handleDownloadFinished(Context ctx) {
        long dlId = activeDownloadId;
        if (dlId == -1L) return;
        mainHandler.removeCallbacks(progressPoller);
        DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
        unregisterCompletionReceiver(ctx);
        activeDownloadId = -1L;

        boolean ok = false;
        long totalSize = 0L;
        if (dm != null) {
            try (Cursor c = dm.query(new DownloadManager.Query().setFilterById(dlId))) {
                if (c != null && c.moveToFirst()) {
                    int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                    totalSize = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                    ok = (status == DownloadManager.STATUS_SUCCESSFUL);
                }
            } catch (Throwable ignored) {
            }
        }

        File apk = pendingApkFile;
        if (!ok || apk == null || !apk.exists() || apk.length() < 1024 * 512) {
            emitProgress(0, 0L, totalSize, "error", "Downloaded APK verification failed");
            return;
        }

        emitProgress(100, apk.length(), apk.length(), "installing", "Opening Android package installer...");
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

    private String fetchText(String urlStr) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(12000);
            conn.setRequestProperty("Accept", "application/json");
            conn.setRequestProperty("User-Agent", "TravelMoods-Android-Updater/1.0");
            int code = conn.getResponseCode();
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

    @Override
    protected void handleOnDestroy() {
        mainHandler.removeCallbacks(progressPoller);
        Context ctx = getContext();
        if (ctx != null) {
            unregisterCompletionReceiver(ctx);
        }
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
