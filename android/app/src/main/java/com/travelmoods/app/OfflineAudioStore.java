package com.travelmoods.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class OfflineAudioStore {

    public interface DownloadCallback {
        void onProgress(String trackId, int percent, long bytesDownloaded, long totalBytes);
        void onComplete(JSONObject trackEntry);
        void onError(String trackId, String message);
    }

    private static final String INDEX_FILE_NAME = "offline_tracks_index.json";
    private static final String DOWNLOAD_CHANNEL_ID = "travel_moods_downloads";
    private static final Object INDEX_LOCK = new Object();
    private static final ExecutorService DOWNLOAD_EXECUTOR = Executors.newFixedThreadPool(2);
    private static final Map<String, Boolean> ACTIVE_DOWNLOADS = new ConcurrentHashMap<>();

    private OfflineAudioStore() {
    }

    private static File getOfflineDir(@NonNull Context ctx) {
        File ext = ctx.getExternalFilesDir(Environment.DIRECTORY_MUSIC);
        File base = ext != null ? ext : ctx.getFilesDir();
        File dir = new File(base, "offline");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        return dir;
    }

    private static File getIndexFile(@NonNull Context ctx) {
        return new File(ctx.getFilesDir(), INDEX_FILE_NAME);
    }

    private static String safeId(@NonNull String rawId) {
        String cleaned = rawId.replaceAll("[^a-zA-Z0-9_-]", "_");
        return cleaned.isEmpty() ? "track" : cleaned;
    }

    @Nullable
    public static File getOfflineFile(@NonNull Context ctx, @Nullable String trackId) {
        if (trackId == null || trackId.trim().isEmpty()) return null;
        String cleanId = trackId.trim();
        synchronized (INDEX_LOCK) {
            JSONArray arr = readIndexLocked(ctx);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (cleanId.equals(o.optString("trackId")) || cleanId.equals(o.optString("id"))) {
                    String path = o.optString("filePath", "");
                    if (!path.isEmpty()) {
                        File f = new File(path);
                        if (f.exists() && f.length() > 1024) {
                            return f;
                        }
                    }
                }
            }
        }
        File direct = new File(getOfflineDir(ctx), safeId(cleanId) + ".mp4");
        return (direct.exists() && direct.length() > 1024) ? direct : null;
    }

    @Nullable
    public static String getOfflineUriString(@NonNull Context ctx, @Nullable String trackId) {
        File f = getOfflineFile(ctx, trackId);
        return f != null ? Uri.fromFile(f).toString() : null;
    }

    public static JSONArray listOfflineTracks(@NonNull Context ctx) {
        synchronized (INDEX_LOCK) {
            JSONArray arr = readIndexLocked(ctx);
            JSONArray valid = new JSONArray();
            boolean changed = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) {
                    changed = true;
                    continue;
                }
                String path = o.optString("filePath", "");
                File f = path.isEmpty() ? null : new File(path);
                if (f != null && f.exists() && f.length() > 1024) {
                    valid.put(o);
                } else {
                    changed = true;
                }
            }
            if (changed) {
                writeIndexLocked(ctx, valid);
            }
            return valid;
        }
    }

    public static boolean removeOfflineTrack(@NonNull Context ctx, @Nullable String trackId) {
        if (trackId == null || trackId.trim().isEmpty()) return false;
        String cleanId = trackId.trim();
        synchronized (INDEX_LOCK) {
            JSONArray arr = readIndexLocked(ctx);
            JSONArray updated = new JSONArray();
            boolean removed = false;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject o = arr.optJSONObject(i);
                if (o == null) continue;
                if (cleanId.equals(o.optString("trackId")) || cleanId.equals(o.optString("id"))) {
                    removed = true;
                    String path = o.optString("filePath", "");
                    if (!path.isEmpty()) {
                        File f = new File(path);
                        if (f.exists()) {
                            //noinspection ResultOfMethodCallIgnored
                            f.delete();
                        }
                    }
                } else {
                    updated.put(o);
                }
            }
            File direct = new File(getOfflineDir(ctx), safeId(cleanId) + ".mp4");
            if (direct.exists()) {
                removed = true;
                //noinspection ResultOfMethodCallIgnored
                direct.delete();
            }
            writeIndexLocked(ctx, updated);
            return removed;
        }
    }

    public static void downloadTrack(
            @NonNull Context context,
            @NonNull String trackId,
            @NonNull String rawUrl,
            @NonNull String title,
            @NonNull String artist,
            @NonNull String album,
            @NonNull String artworkUrl,
            @NonNull String duration,
            @Nullable DownloadCallback callback) {
        final Context appCtx = context.getApplicationContext();
        final String cleanId = trackId.trim();
        if (cleanId.isEmpty() || rawUrl.trim().isEmpty()) {
            if (callback != null) callback.onError(cleanId, "Missing track ID or URL");
            return;
        }
        if (ACTIVE_DOWNLOADS.putIfAbsent(cleanId, Boolean.TRUE) != null) {
            if (callback != null) callback.onError(cleanId, "Download already in progress");
            return;
        }

        DOWNLOAD_EXECUTOR.execute(() -> {
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            ensureChannel(nm);
            int notifId = 4100 + Math.abs(cleanId.hashCode() % 900);
            File targetFile = new File(getOfflineDir(appCtx), safeId(cleanId) + ".mp4");
            File partFile = new File(getOfflineDir(appCtx), safeId(cleanId) + ".mp4.part");
            HttpURLConnection conn = null;

            try {
                File existing = getOfflineFile(appCtx, cleanId);
                if (existing != null && existing.length() > 1024) {
                    JSONObject entry = buildEntry(cleanId, title, artist, album, artworkUrl, duration, existing);
                    upsertIndex(appCtx, entry);
                    if (callback != null) callback.onComplete(entry);
                    return;
                }

                URL url = new URL(rawUrl);
                String proto = url.getProtocol();
                if (!"https".equalsIgnoreCase(proto) && !"http".equalsIgnoreCase(proto)) {
                    throw new IllegalArgumentException("Unsupported download scheme: " + proto);
                }

                conn = openConnectionWithRedirects(url, 3);
                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    throw new IllegalStateException("HTTP " + status);
                }

                long totalBytes = conn.getContentLengthLong();
                postProgressNotification(appCtx, nm, notifId, title, 0, true, false);

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile)) {
                    byte[] buf = new byte[16384];
                    long downloaded = 0L;
                    int lastNotifiedPct = -1;
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                        downloaded += read;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(100, (downloaded * 100L) / totalBytes);
                            if (pct >= lastNotifiedPct + 10 || pct == 100) {
                                lastNotifiedPct = pct;
                                postProgressNotification(appCtx, nm, notifId, title, pct, false, false);
                                if (callback != null) callback.onProgress(cleanId, pct, downloaded, totalBytes);
                            }
                        }
                    }
                    out.getFD().sync();
                }

                if (partFile.length() <= 1024) {
                    throw new IllegalStateException("Downloaded file was empty");
                }
                if (targetFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }
                if (!partFile.renameTo(targetFile)) {
                    throw new IllegalStateException("Could not finalize downloaded audio file");
                }

                JSONObject entry = buildEntry(cleanId, title, artist, album, artworkUrl, duration, targetFile);
                upsertIndex(appCtx, entry);
                postProgressNotification(appCtx, nm, notifId, title, 100, false, true);
                if (callback != null) callback.onComplete(entry);
            } catch (Throwable err) {
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }
                cancelNotification(nm, notifId);
                if (callback != null) {
                    callback.onError(cleanId, err.getMessage() != null ? err.getMessage() : "Offline download failed");
                }
            } finally {
                ACTIVE_DOWNLOADS.remove(cleanId);
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static HttpURLConnection openConnectionWithRedirects(URL startUrl, int maxHops) throws Exception {
        URL current = startUrl;
        for (int hop = 0; hop <= maxHops; hop++) {
            HttpURLConnection conn = (HttpURLConnection) current.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("User-Agent", "TravelMoods/1.0 Android");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                    || code == HttpURLConnection.HTTP_MOVED_TEMP
                    || code == 307
                    || code == 308) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IllegalStateException("Empty redirect location");
                }
                current = new URL(current, loc);
                continue;
            }
            return conn;
        }
        throw new IllegalStateException("Too many redirects");
    }

    private static JSONObject buildEntry(
            String trackId,
            String title,
            String artist,
            String album,
            String artworkUrl,
            String duration,
            File file) throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", trackId);
        o.put("trackId", trackId);
        o.put("title", title.isEmpty() ? "Travel Moods" : title);
        o.put("artist", artist.isEmpty() ? "Travel Moods" : artist);
        o.put("album", album.isEmpty() ? "Travel Moods" : album);
        o.put("artworkUrl", artworkUrl);
        o.put("duration", duration.isEmpty() ? "0:00" : duration);
        o.put("filePath", file.getAbsolutePath());
        o.put("fileUri", Uri.fromFile(file).toString());
        o.put("fileSize", file.length());
        o.put("downloadedAt", System.currentTimeMillis());
        return o;
    }

    private static void upsertIndex(@NonNull Context ctx, @NonNull JSONObject entry) {
        String cleanId = entry.optString("trackId");
        synchronized (INDEX_LOCK) {
            JSONArray arr = readIndexLocked(ctx);
            JSONArray updated = new JSONArray();
            updated.put(entry);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject prev = arr.optJSONObject(i);
                if (prev != null && !cleanId.equals(prev.optString("trackId"))) {
                    updated.put(prev);
                }
            }
            writeIndexLocked(ctx, updated);
        }
    }

    private static JSONArray readIndexLocked(@NonNull Context ctx) {
        File idx = getIndexFile(ctx);
        if (!idx.exists()) return new JSONArray();
        try (FileInputStream fis = new FileInputStream(idx);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) != -1) {
                bos.write(buf, 0, n);
            }
            String json = bos.toString(StandardCharsets.UTF_8.name());
            return json.trim().isEmpty() ? new JSONArray() : new JSONArray(json);
        } catch (Throwable ignored) {
            return new JSONArray();
        }
    }

    private static void writeIndexLocked(@NonNull Context ctx, @NonNull JSONArray arr) {
        File idx = getIndexFile(ctx);
        File tmp = new File(ctx.getFilesDir(), INDEX_FILE_NAME + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmp)) {
            fos.write(arr.toString().getBytes(StandardCharsets.UTF_8));
            fos.getFD().sync();
        } catch (Throwable ignored) {
            return;
        }
        if (idx.exists()) {
            //noinspection ResultOfMethodCallIgnored
            idx.delete();
        }
        //noinspection ResultOfMethodCallIgnored
        tmp.renameTo(idx);
    }

    private static void ensureChannel(@Nullable NotificationManager nm) {
        if (nm == null) return;
        if (nm.getNotificationChannel(DOWNLOAD_CHANNEL_ID) == null) {
            NotificationChannel ch = new NotificationChannel(
                    DOWNLOAD_CHANNEL_ID,
                    "Offline Downloads",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            ch.setDescription("Offline track download progress");
            nm.createNotificationChannel(ch);
        }
    }

    private static void postProgressNotification(
            Context ctx,
            @Nullable NotificationManager nm,
            int notifId,
            String title,
            int pct,
            boolean indeterminate,
            boolean finished) {
        if (nm == null) return;
        try {
            NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, DOWNLOAD_CHANNEL_ID)
                    .setSmallIcon(android.R.drawable.stat_sys_download)
                    .setContentTitle(finished ? "Saved for offline playback" : "Downloading " + title)
                    .setContentText(finished ? title : pct + "%")
                    .setOnlyAlertOnce(true)
                    .setAutoCancel(finished)
                    .setOngoing(!finished);
            if (!finished) {
                b.setProgress(100, pct, indeterminate);
            } else {
                b.setSmallIcon(android.R.drawable.stat_sys_download_done);
            }
            nm.notify(notifId, b.build());
        } catch (SecurityException ignored) {
        } catch (Throwable ignored) {
        }
    }

    private static void cancelNotification(@Nullable NotificationManager nm, int notifId) {
        if (nm == null) return;
        try {
            nm.cancel(notifId);
        } catch (Throwable ignored) {
        }
    }
}
