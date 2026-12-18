package com.travelmoods.app;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.session.MediaController;
import androidx.media3.session.SessionToken;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONException;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.function.Consumer;

@CapacitorPlugin(name = "NativeQueue")
public class NativeQueuePlugin extends Plugin {

    private MediaController controller;
    private ListenableFuture<MediaController> controllerFuture;
    private final List<Consumer<MediaController>> pendingActions = new ArrayList<>();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private String lastPauseReason = "none";

    private synchronized void withController(Consumer<MediaController> action) {
        mainHandler.post(() -> {
            if (controller != null && controller.isConnected()) {
                try {
                    action.accept(controller);
                } catch (Throwable ignored) {
                }
                return;
            }
            if (controller != null && !controller.isConnected()) {
                controller = null;
                controllerFuture = null;
            }
            pendingActions.add(action);
            ensureControllerConnecting();
        });
    }

    private void ensureControllerConnecting() {
        if (controllerFuture != null) return;
        Context ctx = getContext().getApplicationContext();
        SessionToken sessionToken = new SessionToken(ctx, new ComponentName(ctx, NativeQueueService.class));
        controllerFuture = new MediaController.Builder(ctx, sessionToken).buildAsync();
        controllerFuture.addListener(() -> {
            try {
                MediaController mc = controllerFuture.get();
                controller = mc;
                attachControllerListener(mc);
                List<Consumer<MediaController>> actions;
                synchronized (NativeQueuePlugin.this) {
                    actions = new ArrayList<>(pendingActions);
                    pendingActions.clear();
                }
                for (Consumer<MediaController> act : actions) {
                    try {
                        act.accept(mc);
                    } catch (Throwable ignored) {
                    }
                }
            } catch (Throwable err) {
                controllerFuture = null;
                synchronized (NativeQueuePlugin.this) {
                    pendingActions.clear();
                }
                JSObject payload = new JSObject();
                payload.put("message", err.getMessage() != null ? err.getMessage() : "Controller connect failed");
                notifyListeners("trackError", payload);
            }
        }, ContextCompat.getMainExecutor(getContext()));
    }

    private void attachControllerListener(MediaController mc) {
        mc.addListener(new Player.Listener() {
            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (mediaItem == null) return;
                JSObject data = new JSObject();
                data.put("index", mc.getCurrentMediaItemIndex());
                data.put("trackId", mediaItem.mediaId);
                data.put("title", mediaItem.mediaMetadata.title != null ? mediaItem.mediaMetadata.title.toString() : "");
                data.put("artist", mediaItem.mediaMetadata.artist != null ? mediaItem.mediaMetadata.artist.toString() : "");
                data.put("reason", reason);
                notifyListeners("trackChange", data);
            }

            @Override
            public void onPlaybackSuppressionReasonChanged(int playbackSuppressionReason) {
                JSObject data = new JSObject();
                if (playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_TRANSIENT_AUDIO_FOCUS_LOSS) {
                    lastPauseReason = "audioFocusLossTransient";
                    data.put("isPlaying", false);
                    data.put("state", "paused");
                    data.put("reason", "audioFocusLossTransient");
                    notifyListeners("stateChange", data);
                } else if (playbackSuppressionReason == Player.PLAYBACK_SUPPRESSION_REASON_NONE) {
                    if ("audioFocusLossTransient".equals(lastPauseReason)) {
                        lastPauseReason = "none";
                        data.put("isPlaying", mc.isPlaying());
                        data.put("state", mc.isPlaying() ? "playing" : "paused");
                        data.put("reason", "audioFocusGain");
                        notifyListeners("stateChange", data);
                    }
                }
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (!playWhenReady) {
                    if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_FOCUS_LOSS) {
                        lastPauseReason = "audioFocusLoss";
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY) {
                        lastPauseReason = "becomingNoisy";
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE) {
                        lastPauseReason = "remotePause";
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                        lastPauseReason = "user";
                    }
                    JSObject data = new JSObject();
                    data.put("isPlaying", false);
                    data.put("state", "paused");
                    data.put("reason", lastPauseReason);
                    notifyListeners("stateChange", data);
                } else {
                    lastPauseReason = "none";
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                if (!isPlaying && mc.getPlayWhenReady()
                        && mc.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE
                        && mc.getPlaybackState() == Player.STATE_BUFFERING) {
                    JSObject buf = new JSObject();
                    buf.put("isPlaying", true);
                    buf.put("state", "playing");
                    buf.put("reason", "buffering");
                    notifyListeners("stateChange", buf);
                    return;
                }
                JSObject data = new JSObject();
                data.put("isPlaying", isPlaying);
                data.put("state", isPlaying ? "playing" : "paused");
                data.put("reason", isPlaying ? "playing" : lastPauseReason);
                notifyListeners("stateChange", data);
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_READY && mc.getPlayWhenReady()
                        && mc.getPlaybackSuppressionReason() == Player.PLAYBACK_SUPPRESSION_REASON_NONE) {
                    JSObject ready = new JSObject();
                    ready.put("isPlaying", true);
                    ready.put("state", "playing");
                    ready.put("reason", "playing");
                    notifyListeners("stateChange", ready);
                } else if (playbackState == Player.STATE_ENDED) {
                    JSObject data = new JSObject();
                    data.put("index", mc.getCurrentMediaItemIndex());
                    notifyListeners("queueEnded", data);
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                JSObject data = new JSObject();
                int idx = mc.getCurrentMediaItemIndex();
                MediaItem cur = mc.getCurrentMediaItem();
                data.put("index", idx);
                data.put("trackId", cur != null ? cur.mediaId : "");
                data.put("errorCode", error.errorCode);
                data.put("errorCodeName", error.getErrorCodeName());
                data.put("message", error.getMessage() != null ? error.getMessage() : "Playback error");
                notifyListeners("trackError", data);
            }
        });
    }

    private List<MediaItem> parseMediaItems(JSArray arr) {
        List<MediaItem> items = new ArrayList<>();
        if (arr == null) return items;
        for (int i = 0; i < arr.length(); i++) {
            try {
                JSONObject obj = arr.getJSONObject(i);
                String url = obj.optString("url", "");
                if (url.isEmpty()) continue;
                String id = obj.optString("id", "track_" + i);
                String title = obj.optString("title", "Travel Moods");
                String artist = obj.optString("artist", "Travel Moods");
                String album = obj.optString("album", "Travel Moods");
                String artwork = obj.optString("artworkUrl", "");

                MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                        .setTitle(title)
                        .setArtist(artist)
                        .setAlbumTitle(album);
                if (!artwork.isEmpty()) {
                    metaBuilder.setArtworkUri(Uri.parse(artwork));
                }

                MediaItem item = new MediaItem.Builder()
                        .setMediaId(id)
                        .setUri(url)
                        .setMediaMetadata(metaBuilder.build())
                        .build();
                items.add(item);
            } catch (JSONException ignored) {
            }
        }
        return items;
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray rawItems = call.getArray("items");
        List<MediaItem> mediaItems = parseMediaItems(rawItems);
        if (mediaItems.isEmpty()) {
            call.reject("Empty queue items");
            return;
        }
        int requestedIndex = call.getInt("startIndex", 0);
        int safeIndex = Math.max(0, Math.min(requestedIndex, mediaItems.size() - 1));
        double resumeAtSec = call.getDouble("resumeAtSec", 0.0);
        long startPosMs = resumeAtSec > 0 ? (long) (resumeAtSec * 1000.0) : 0L;
        boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", true));
        double volume = call.getDouble("volume", 1.0);

        withController(mc -> {
            lastPauseReason = autoplay ? "none" : "user";
            mc.setVolume((float) Math.max(0.0, Math.min(1.0, volume)));
            mc.setMediaItems(mediaItems, safeIndex, startPosMs);
            mc.prepare();
            if (autoplay) {
                mc.play();
            } else {
                mc.pause();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void addQueueItems(PluginCall call) {
        JSArray rawItems = call.getArray("items");
        List<MediaItem> candidateItems = parseMediaItems(rawItems);
        if (candidateItems.isEmpty()) {
            call.resolve();
            return;
        }
        withController(mc -> {
            Set<String> existingIds = new HashSet<>();
            int count = mc.getMediaItemCount();
            for (int i = 0; i < count; i++) {
                existingIds.add(mc.getMediaItemAt(i).mediaId);
            }
            List<MediaItem> toAppend = new ArrayList<>();
            for (MediaItem item : candidateItems) {
                if (!existingIds.contains(item.mediaId)) {
                    existingIds.add(item.mediaId);
                    toAppend.add(item);
                }
            }
            if (!toAppend.isEmpty()) {
                mc.addMediaItems(toAppend);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void replaceUpcomingItems(PluginCall call) {
        JSArray rawItems = call.getArray("items");
        List<MediaItem> upcomingItems = parseMediaItems(rawItems);
        withController(mc -> {
            int curIdx = mc.getCurrentMediaItemIndex();
            int count = mc.getMediaItemCount();
            if (curIdx < 0 || curIdx >= count) {
                call.resolve();
                return;
            }
            String currentId = mc.getMediaItemAt(curIdx).mediaId;
            List<MediaItem> filtered = new ArrayList<>();
            Set<String> seen = new HashSet<>();
            seen.add(currentId);
            for (MediaItem item : upcomingItems) {
                if (!seen.contains(item.mediaId)) {
                    seen.add(item.mediaId);
                    filtered.add(item);
                }
            }
            int fromIdx = curIdx + 1;
            if (fromIdx < count) {
                mc.replaceMediaItems(fromIdx, count, filtered);
            } else if (!filtered.isEmpty()) {
                mc.addMediaItems(filtered);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "none";
            if (mc.getPlaybackState() == Player.STATE_IDLE && mc.getMediaItemCount() > 0) {
                mc.prepare();
            }
            mc.play();
            call.resolve();
        });
    }

    @PluginMethod
    public void pause(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "user";
            mc.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void next(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "none";
            if (mc.hasNextMediaItem()) {
                mc.seekToNextMediaItem();
                mc.play();
                call.resolve(new JSObject().put("moved", true));
            } else {
                call.resolve(new JSObject().put("moved", false));
            }
        });
    }

    @PluginMethod
    public void prev(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "none";
            if (mc.hasPreviousMediaItem()) {
                mc.seekToPreviousMediaItem();
                mc.play();
                call.resolve(new JSObject().put("moved", true));
            } else {
                call.resolve(new JSObject().put("moved", false));
            }
        });
    }

    @PluginMethod
    public void playIndex(PluginCall call) {
        int index = call.getInt("index", 0);
        withController(mc -> {
            int count = mc.getMediaItemCount();
            if (count > 0 && index >= 0 && index < count) {
                lastPauseReason = "none";
                mc.seekToDefaultPosition(index);
                mc.prepare();
                mc.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void seekTo(PluginCall call) {
        double timeSec = call.getDouble("time", 0.0);
        withController(mc -> {
            long durMs = mc.getDuration();
            if (durMs == C.TIME_UNSET || durMs <= 0 || Double.isNaN(timeSec)) {
                call.resolve(new JSObject().put("ok", false));
                return;
            }
            long maxMs = Math.max(0L, durMs - 500L);
            long clampedMs = Math.max(0L, Math.min((long) (timeSec * 1000.0), maxMs));
            mc.seekTo(clampedMs);
            call.resolve(new JSObject().put("ok", true));
        });
    }

    @PluginMethod
    public void setScrubbing(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        NativeQueueService.setScrubbingModeEnabled(enabled);
        call.resolve();
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        double volume = call.getDouble("volume", 1.0);
        withController(mc -> {
            mc.setVolume((float) Math.max(0.0, Math.min(1.0, volume)));
            call.resolve();
        });
    }

    @PluginMethod
    public void setRate(PluginCall call) {
        double rate = call.getDouble("rate", 1.0);
        withController(mc -> {
            mc.setPlaybackSpeed((float) Math.max(0.25, Math.min(2.0, rate)));
            call.resolve();
        });
    }

    @PluginMethod
    public void setRepeatMode(PluginCall call) {
        String mode = call.getString("mode", "off");
        withController(mc -> {
            if ("one".equals(mode)) {
                mc.setRepeatMode(Player.REPEAT_MODE_ONE);
            } else if ("all".equals(mode)) {
                mc.setRepeatMode(Player.REPEAT_MODE_ALL);
            } else {
                mc.setRepeatMode(Player.REPEAT_MODE_OFF);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "user";
            mc.stop();
            mc.clearMediaItems();
            call.resolve();
        });
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        withController(mc -> {
            long posMs = Math.max(0L, mc.getCurrentPosition());
            long durMs = mc.getDuration();
            double durSec = (durMs != C.TIME_UNSET && durMs > 0) ? (durMs / 1000.0) : 0.0;
            MediaItem cur = mc.getCurrentMediaItem();
            JSObject res = new JSObject();
            res.put("index", mc.getCurrentMediaItemIndex());
            res.put("trackId", cur != null ? cur.mediaId : "");
            res.put("currentTime", posMs / 1000.0);
            res.put("duration", durSec);
            res.put("isPlaying", mc.isPlaying());
            res.put("queueSize", mc.getMediaItemCount());
            res.put("pauseReason", lastPauseReason);
            call.resolve(res);
        });
    }

    @PluginMethod
    public void isBatteryOptimizationIgnored(PluginCall call) {
        boolean ignored = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                ignored = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
            }
        }
        JSObject res = new JSObject();
        res.put("ignored", ignored);
        call.resolve(res);
    }

    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        String pkg = getContext().getPackageName();
        if (pm != null && pm.isIgnoringBatteryOptimizations(pkg)) {
            call.resolve(new JSObject().put("opened", false).put("alreadyIgnored", true));
            return;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + pkg));
            getActivity().startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Throwable err) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                getActivity().startActivity(fallback);
                call.resolve(new JSObject().put("opened", true).put("fallback", true));
            } catch (Throwable err2) {
                call.reject("Could not open battery settings");
            }
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
        }
        controller = null;
        super.handleOnDestroy();
    }
}
