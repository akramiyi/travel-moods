package com.travelmoods.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.net.ConnectivityManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.util.Log;
import android.view.HapticFeedbackConstants;
import android.webkit.WebView;
import androidx.activity.result.ActivityResult;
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
import com.getcapacitor.annotation.ActivityCallback;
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
    private volatile String lastPauseReason = "none";
    private volatile boolean listenerRegisteredOnService = false;
    private AudioManager audioManager;
    private AudioDeviceCallback audioOutputCallback;
    private volatile String lastEmittedOutputKey = "";
    private volatile String connectedA2dpName = null;
    private BluetoothAdapter bluetoothAdapter;
    private BluetoothProfile a2dpProxy = null;
    private static volatile NativeQueuePlugin activeInstance = null;

    public static void refreshAudioOutputNow() {
        NativeQueuePlugin inst = activeInstance;
        if (inst == null) return;
        inst.mainHandler.post(() -> {
            inst.attachA2dpProxyIfPermitted();
            inst.emitAudioOutputChanged(false);
        });
    }

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        mainHandler.post(() -> {
            ensureServiceListenerRegistered();
            ensureControllerConnecting(false);
        });
        try {
            attachA2dpProxyIfPermitted();
            audioManager = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && audioOutputCallback == null) {
                audioOutputCallback = new AudioDeviceCallback() {
                    @Override
                    public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                        emitAudioOutputChanged(false);
                        mainHandler.postDelayed(() -> emitAudioOutputChanged(false), 350);
                    }

                    @Override
                    public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                        emitAudioOutputChanged(false);
                        mainHandler.postDelayed(() -> emitAudioOutputChanged(false), 350);
                    }
                };
                audioManager.registerAudioDeviceCallback(audioOutputCallback, mainHandler);
                emitAudioOutputChanged(true);
            }
        } catch (Throwable ignored) {
        }
    }

    @SuppressLint("MissingPermission")
    private boolean hasBluetoothConnectPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        return ContextCompat.checkSelfPermission(getContext(), Manifest.permission.BLUETOOTH_CONNECT)
                == PackageManager.PERMISSION_GRANTED;
    }

    @SuppressLint("MissingPermission")
    private void attachA2dpProxyIfPermitted() {
        if (!hasBluetoothConnectPermission()) return;
        try {
            if (bluetoothAdapter == null) {
                BluetoothManager bm = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
                bluetoothAdapter = bm != null ? bm.getAdapter() : BluetoothAdapter.getDefaultAdapter();
            }
            if (bluetoothAdapter == null) return;
            if (a2dpProxy != null) {
                refreshConnectedA2dpName();
                return;
            }
            bluetoothAdapter.getProfileProxy(getContext(), new BluetoothProfile.ServiceListener() {
                @Override
                public void onServiceConnected(int profile, BluetoothProfile proxy) {
                    if (profile == BluetoothProfile.A2DP) {
                        a2dpProxy = proxy;
                        refreshConnectedA2dpName();
                        emitAudioOutputChanged(false);
                    }
                }

                @Override
                public void onServiceDisconnected(int profile) {
                    if (profile == BluetoothProfile.A2DP) {
                        a2dpProxy = null;
                        connectedA2dpName = null;
                        emitAudioOutputChanged(false);
                    }
                }
            }, BluetoothProfile.A2DP);
        } catch (Throwable ignored) {
        }
    }

    @SuppressLint("MissingPermission")
    private void refreshConnectedA2dpName() {
        if (!hasBluetoothConnectPermission() || a2dpProxy == null) return;
        try {
            List<BluetoothDevice> devices = a2dpProxy.getConnectedDevices();
            String resolved = null;
            if (devices != null) {
                for (BluetoothDevice d : devices) {
                    if (d == null) continue;
                    String n = d.getName();
                    if (n != null && !n.trim().isEmpty()) {
                        resolved = n.trim();
                        break;
                    }
                }
            }
            connectedA2dpName = resolved;
        } catch (Throwable ignored) {
        }
    }

    private JSObject buildAudioOutputInfo() {
        String name = "This phone";
        String type = "speaker";
        boolean isExternal = false;
        if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
                String btName = null;
                String btScoName = null;
                String wiredName = null;
                String modelLower = Build.MODEL != null ? Build.MODEL.trim().toLowerCase() : "";
                String deviceLower = Build.DEVICE != null ? Build.DEVICE.trim().toLowerCase() : "";
                for (AudioDeviceInfo dev : outputs) {
                    if (dev == null || !dev.isSink())
                        continue;
                    int devType = dev.getType();
                    CharSequence rawName = dev.getProductName();
                    String candidate = rawName != null ? rawName.toString().trim() : "";
                    String candidateLower = candidate.toLowerCase();
                    boolean validLabel = !candidate.isEmpty()
                            && !candidateLower.equals(modelLower)
                            && !candidateLower.equals(deviceLower)
                            && !"speaker".equals(candidateLower)
                            && !"earpiece".equals(candidateLower)
                            && !"telephony".equals(candidateLower);
                    if (devType == AudioDeviceInfo.TYPE_WIRED_HEADSET
                            || devType == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                            || devType == AudioDeviceInfo.TYPE_USB_HEADSET
                            || devType == AudioDeviceInfo.TYPE_LINE_ANALOG
                            || devType == AudioDeviceInfo.TYPE_AUX_LINE) {
                        wiredName = validLabel ? candidate : "Wired Headphones";
                    } else if (devType == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                            || devType == AudioDeviceInfo.TYPE_BLE_HEADSET
                            || devType == AudioDeviceInfo.TYPE_BLE_SPEAKER
                            || devType == AudioDeviceInfo.TYPE_HEARING_AID) {
                        if (btName == null || validLabel) {
                            btName = validLabel ? candidate : "Bluetooth Audio";
                        }
                    } else if (devType == AudioDeviceInfo.TYPE_BLUETOOTH_SCO) {
                        if (btScoName == null || validLabel) {
                            btScoName = validLabel ? candidate : "Bluetooth Audio";
                        }
                    }
                }
                refreshConnectedA2dpName();
                @SuppressWarnings("deprecation")
                boolean a2dpOn = audioManager.isBluetoothA2dpOn();
                @SuppressWarnings("deprecation")
                boolean wiredOn = audioManager.isWiredHeadsetOn();
                String resolvedBtName = btName != null ? btName : btScoName;
                if ((resolvedBtName == null || "Bluetooth Audio".equals(resolvedBtName))
                        && connectedA2dpName != null && !connectedA2dpName.isEmpty()) {
                    if (resolvedBtName != null || a2dpOn) {
                        resolvedBtName = connectedA2dpName;
                    }
                }
                if (resolvedBtName == null && a2dpOn) {
                    resolvedBtName = (connectedA2dpName != null && !connectedA2dpName.isEmpty())
                            ? connectedA2dpName
                            : "Bluetooth Audio";
                }
                if (wiredName != null && (!a2dpOn || resolvedBtName == null)) {
                    name = wiredName;
                    type = "wired";
                    isExternal = true;
                } else if (resolvedBtName != null) {
                    name = resolvedBtName;
                    type = "bluetooth";
                    isExternal = true;
                } else if (wiredOn) {
                    name = "Wired Headphones";
                    type = "wired";
                    isExternal = true;
                }
            } catch (Throwable ignored) {
            }
        }
        JSObject res = new JSObject();
        res.put("name", name);
        res.put("type", type);
        res.put("isExternal", isExternal);
        return res;
    }

    private void emitAudioOutputChanged(boolean force) {
        JSObject info = buildAudioOutputInfo();
        String key = info.optString("type") + "|" + info.optString("name");
        if (!force && key.equals(lastEmittedOutputKey))
            return;
        lastEmittedOutputKey = key;
        mainHandler.post(() -> notifyListeners("audioOutputChanged", info));
    }

    private synchronized void withController(Consumer<MediaController> action) {
        mainHandler.post(() -> {
            ensureServiceListenerRegistered();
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
            ensureControllerConnecting(true);
        });
    }

    private void ensureServiceListenerRegistered() {
        if (listenerRegisteredOnService)
            return;
        listenerRegisteredOnService = true;
        NativeQueueService.setEventListener(new NativeQueueService.ServiceEventListener() {
            @Override
            public void onAudioFocusReasonChanged(String reason, boolean isPlaying) {
                String mappedReason = "none".equals(reason) ? "audioFocusGain" : mapFocusReasonForJs(reason);
                lastPauseReason = mappedReason;
                JSObject data = new JSObject();
                data.put("isPlaying", isPlaying);
                data.put("state", isPlaying ? "playing" : "paused");
                data.put("reason", mappedReason);
                data.put("audioFocusLossReason", reason);
                notifyListeners("stateChange", data);
            }

            @Override
            public void onNativeQueueToppedUp(List<String> addedTrackIds) {
                JSObject data = new JSObject();
                JSArray ids = new JSArray();
                if (addedTrackIds != null) {
                    for (String tid : addedTrackIds) {
                        if (tid != null && !tid.isEmpty())
                            ids.put(tid);
                    }
                }
                data.put("count", addedTrackIds != null ? addedTrackIds.size() : 0);
                data.put("trackIds", ids);
                notifyListeners("queueToppedUp", data);
            }

            @Override
            public void onNativeTrackSkippedOnError(int failedIndex, String failedTrackId, String message,
                    boolean handledNatively) {
                JSObject data = new JSObject();
                data.put("index", failedIndex);
                data.put("trackId", failedTrackId);
                data.put("handledNatively", handledNatively);
                data.put("message", message != null ? message : "Native resolve/playback error");
                notifyListeners("trackError", data);
            }

            @Override
            public void onNativeToggleLike(String trackId, boolean liked) {
                mainHandler.post(() -> {
                    JSObject data = new JSObject();
                    data.put("trackId", trackId != null ? trackId : "");
                    data.put("liked", liked);
                    notifyListeners("nativeLikeToggle", data);
                });
            }
        });
    }

    private String mapFocusReasonForJs(String serviceReason) {
        if ("transient".equals(serviceReason))
            return "audioFocusLossTransient";
        if ("duck".equals(serviceReason))
            return "audioFocusDuck";
        if ("permanent".equals(serviceReason))
            return "audioFocusLoss";
        return serviceReason;
    }

    private void ensureServiceStarted() {
        try {
            Context ctx = getContext().getApplicationContext();
            ctx.startService(new Intent(ctx, NativeQueueService.class));
        } catch (Exception ignored) {
        }
    }

    private void ensureControllerConnecting(boolean startServiceFirst) {
        if (controllerFuture != null)
            return;
        Context ctx = getContext().getApplicationContext();
        if (startServiceFirst) {
            ensureServiceStarted();
        }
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
                if (mediaItem == null)
                    return;
                // Keep playbackState locked to 'playing' during transitions unless user
                // explicitly paused
                if (!NativeQueueService.isUserPaused()
                        && "none".equals(NativeQueueService.getAudioFocusLossReason())) {
                    JSObject st = new JSObject();
                    st.put("isPlaying", true);
                    st.put("state", "playing");
                    st.put("reason", "transition");
                    st.put("audioFocusLossReason", "none");
                    notifyListeners("stateChange", st);
                }
                JSObject data = new JSObject();
                data.put("index", mc.getCurrentMediaItemIndex());
                data.put("trackId", mediaItem.mediaId);
                data.put("title",
                        mediaItem.mediaMetadata.title != null ? mediaItem.mediaMetadata.title.toString() : "");
                data.put("artist",
                        mediaItem.mediaMetadata.artist != null ? mediaItem.mediaMetadata.artist.toString() : "");
                data.put("album",
                        mediaItem.mediaMetadata.albumTitle != null ? mediaItem.mediaMetadata.albumTitle.toString()
                                : "");
                data.put("artworkUrl",
                        mediaItem.mediaMetadata.artworkUri != null ? mediaItem.mediaMetadata.artworkUri.toString()
                                : "");
                data.put("reason", reason);
                notifyListeners("trackChange", data);
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                String focusReason = NativeQueueService.getAudioFocusLossReason();
                boolean callPending = NativeQueueService.isCallResumePending();
                if (!playWhenReady) {
                    if (callPending || "transient".equals(focusReason)) {
                        lastPauseReason = "audioFocusLossTransient";
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) {
                        lastPauseReason = "sleepEndOfTrack";
                        NativeQueueService.setUserExplicitPause(true);
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY) {
                        lastPauseReason = "becomingNoisy";
                        NativeQueueService.setUserExplicitPause(true);
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_REMOTE) {
                        lastPauseReason = "remotePause";
                        NativeQueueService.setUserExplicitPause(true);
                    } else if (reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                        if (!"none".equals(focusReason)) {
                            lastPauseReason = mapFocusReasonForJs(focusReason);
                        } else if (NativeQueueService.isUserPaused()) {
                            lastPauseReason = "user";
                        }
                    } else if (!"none".equals(focusReason)) {
                        lastPauseReason = mapFocusReasonForJs(focusReason);
                    }
                    JSObject data = new JSObject();
                    data.put("isPlaying", false);
                    data.put("state", "paused");
                    data.put("reason", lastPauseReason);
                    data.put("audioFocusLossReason", focusReason);
                    notifyListeners("stateChange", data);
                } else {
                    lastPauseReason = "none";
                    JSObject data = new JSObject();
                    data.put("isPlaying", true);
                    data.put("state", "playing");
                    data.put("reason", "playing");
                    data.put("audioFocusLossReason", focusReason);
                    notifyListeners("stateChange", data);
                }
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                String focusReason = NativeQueueService.getAudioFocusLossReason();
                // Strict State Lock (#9): NEVER emit paused on buffering or track transition
                // unless user/focus paused
                if (!isPlaying
                        && !NativeQueueService.isUserPaused()
                        && "none".equals(focusReason)
                        && (mc.getPlayWhenReady() || mc.getPlaybackState() == Player.STATE_BUFFERING)) {
                    JSObject buf = new JSObject();
                    buf.put("isPlaying", true);
                    buf.put("state", "playing");
                    buf.put("reason", "buffering");
                    buf.put("audioFocusLossReason", "none");
                    notifyListeners("stateChange", buf);
                    return;
                }
                JSObject data = new JSObject();
                data.put("isPlaying", isPlaying);
                data.put("state", isPlaying ? "playing" : "paused");
                data.put("reason", isPlaying ? "playing" : lastPauseReason);
                data.put("audioFocusLossReason", focusReason);
                notifyListeners("stateChange", data);
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                String focusReason = NativeQueueService.getAudioFocusLossReason();
                if (playbackState == Player.STATE_BUFFERING
                        && !NativeQueueService.isUserPaused()
                        && "none".equals(focusReason)) {
                    JSObject buf = new JSObject();
                    buf.put("isPlaying", true);
                    buf.put("state", "playing");
                    buf.put("reason", "buffering");
                    buf.put("audioFocusLossReason", "none");
                    notifyListeners("stateChange", buf);
                } else if (playbackState == Player.STATE_READY
                        && mc.getPlayWhenReady()
                        && !NativeQueueService.isUserPaused()
                        && "none".equals(focusReason)) {
                    JSObject ready = new JSObject();
                    ready.put("isPlaying", true);
                    ready.put("state", "playing");
                    ready.put("reason", "playing");
                    ready.put("audioFocusLossReason", "none");
                    notifyListeners("stateChange", ready);
                } else if (playbackState == Player.STATE_ENDED) {
                    JSObject data = new JSObject();
                    data.put("index", mc.getCurrentMediaItemIndex());
                    notifyListeners("queueEnded", data);
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                // NativeQueueService owns playback error recovery (out-of-range seek, network
                // retry,
                // expired URL re-resolve, and skipping broken tracks) and notifies JS via
                // onNativeTrackSkippedOnError once recovery completes or fails. Avoid emitting
                // a
                // duplicate premature trackError here that would race with native recovery.
                Log.w("TravelMoodsNQPlugin", "MediaController observed player error: "
                        + error.getErrorCodeName()
                        + " (" + error.errorCode + ")");
            }
        });
    }

    private List<MediaItem> parseMediaItems(JSArray arr) {
        List<MediaItem> items = new ArrayList<>();
        if (arr == null)
            return items;
        for (int i = 0; i < arr.length(); i++) {
            try {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("trackId", "");
                if (id.isEmpty())
                    id = obj.optString("id", "track_" + i);
                String offlineUri = OfflineAudioStore.getOfflineUriString(getContext(), id);
                String url = (offlineUri != null && !offlineUri.isEmpty()) ? offlineUri : obj.optString("url", "");
                if (url.isEmpty())
                    continue;
                String title = obj.optString("title", "Travel Moods");
                String artist = obj.optString("artist", "Travel Moods");
                String album = obj.optString("album", "Travel Moods");
                String artwork = obj.optString("artworkUrl", "");

                MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                        .setTitle(title)
                        .setDisplayTitle(title)
                        .setArtist(artist)
                        .setSubtitle(artist)
                        .setAlbumTitle(album)
                        .setAlbumArtist(artist)
                        .setIsPlayable(true)
                        .setIsBrowsable(false)
                        .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC);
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

    private List<NativeQueueService.PendingTrackInfo> parsePendingItems(JSArray arr) {
        List<NativeQueueService.PendingTrackInfo> items = new ArrayList<>();
        if (arr == null)
            return items;
        for (int i = 0; i < arr.length(); i++) {
            try {
                JSONObject obj = arr.getJSONObject(i);
                String id = obj.optString("trackId", "");
                if (id.isEmpty())
                    id = obj.optString("id", "");
                if (id.isEmpty())
                    continue;
                items.add(new NativeQueueService.PendingTrackInfo(
                        id,
                        obj.optString("title", "Travel Moods"),
                        obj.optString("artist", "Travel Moods"),
                        obj.optString("album", "Travel Moods"),
                        obj.optString("artworkUrl", "")));
            } catch (JSONException ignored) {
            }
        }
        return items;
    }

    private List<String> parseStringList(JSArray arr) {
        List<String> list = new ArrayList<>();
        if (arr == null)
            return list;
        for (int i = 0; i < arr.length(); i++) {
            try {
                String v = arr.getString(i);
                if (v != null && !v.trim().isEmpty()) {
                    list.add(v.trim());
                }
            } catch (JSONException ignored) {
            }
        }
        return list;
    }

    private void syncTasteProfileFromCall(PluginCall call, boolean clearStrictIfMissing) {
        JSArray rawLangs = call.getArray("preferredLanguages");
        JSArray rawMoods = call.getArray("preferredMoods");
        JSArray rawArtists = call.getArray("followedArtists");
        boolean hasStrict = call.getData() != null && call.getData().has("strictArtist");
        String strictArtist = hasStrict ? call.getString("strictArtist", "") : (clearStrictIfMissing ? "" : null);
        if (rawLangs == null && rawMoods == null && rawArtists == null && strictArtist == null)
            return;
        NativeQueueService.updateTasteProfile(
                getContext(),
                rawLangs != null ? parseStringList(rawLangs) : null,
                rawMoods != null ? parseStringList(rawMoods) : null,
                rawArtists != null ? parseStringList(rawArtists) : null,
                strictArtist);
    }

    @PluginMethod
    public void setQueue(PluginCall call) {
        JSArray rawItems = call.getArray("items");
        List<MediaItem> mediaItems = parseMediaItems(rawItems);
        if (mediaItems.isEmpty()) {
            call.reject("Empty queue items");
            return;
        }
        JSArray rawPending = call.getArray("pendingTracks");
        List<NativeQueueService.PendingTrackInfo> pendingList = parsePendingItems(rawPending);
        String apiBaseUrl = call.getString("apiBaseUrl", "https://travelmoods.sbs");
        syncTasteProfileFromCall(call, true);

        int requestedIndex = call.getInt("startIndex", 0);
        int safeIndex = Math.max(0, Math.min(requestedIndex, mediaItems.size() - 1));
        double resumeAtSec = call.getDouble("resumeAtSec", 0.0);
        long startPosMs = resumeAtSec > 0 ? (long) (resumeAtSec * 1000.0) : 0L;
        boolean autoplay = Boolean.TRUE.equals(call.getBoolean("autoplay", true));
        double volume = call.getDouble("volume", 1.0);

        if (autoplay) {
            ensureServiceStarted();
        }
        withController(mc -> {
            lastPauseReason = autoplay ? "none" : "user";
            NativeQueueService.setUserVolumeLevel((float) volume);
            if (autoplay) {
                NativeQueueService.prepareForPlaybackWithFocus();
            } else {
                NativeQueueService.setUserExplicitPause(true);
            }
            mc.setMediaItems(mediaItems, safeIndex, startPosMs);
            mc.prepare();
            if (autoplay) {
                mc.play();
            } else {
                mc.pause();
            }
            NativeQueueService.updatePendingQueue(apiBaseUrl, pendingList, true);
            call.resolve();
        });
    }

    @PluginMethod
    public void updatePendingQueue(PluginCall call) {
        JSArray rawPending = call.getArray("pendingTracks");
        List<NativeQueueService.PendingTrackInfo> pendingList = parsePendingItems(rawPending);
        String apiBaseUrl = call.getString("apiBaseUrl", "https://travelmoods.sbs");
        boolean clear = Boolean.TRUE.equals(call.getBoolean("clear", false));
        syncTasteProfileFromCall(call, false);
        NativeQueueService.updatePendingQueue(apiBaseUrl, pendingList, clear);
        call.resolve();
    }

    @PluginMethod
    public void setTasteProfile(PluginCall call) {
        boolean hasStrict = call.getData() != null && call.getData().has("strictArtist");
        String strictArtist = hasStrict ? call.getString("strictArtist", "") : null;
        NativeQueueService.updateTasteProfile(
                getContext(),
                parseStringList(call.getArray("preferredLanguages")),
                parseStringList(call.getArray("preferredMoods")),
                parseStringList(call.getArray("followedArtists")),
                strictArtist);
        call.resolve();
    }

    @PluginMethod
    public void setLikedTrackIds(PluginCall call) {
        NativeQueueService.setLikedTrackIds(parseStringList(call.getArray("trackIds")));
        call.resolve();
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
        JSArray rawPending = call.getArray("pendingTracks");
        List<NativeQueueService.PendingTrackInfo> pendingList = parsePendingItems(rawPending);
        String apiBaseUrl = call.getString("apiBaseUrl", "https://travelmoods.sbs");
        syncTasteProfileFromCall(call, false);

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
            if (!pendingList.isEmpty()) {
                NativeQueueService.updatePendingQueue(apiBaseUrl, pendingList, true);
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void play(PluginCall call) {
        ensureServiceStarted();
        withController(mc -> {
            lastPauseReason = "none";
            NativeQueueService.prepareForPlaybackWithFocus();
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
            NativeQueueService.setUserExplicitPause(true);
            mc.pause();
            call.resolve();
        });
    }

    @PluginMethod
    public void next(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "none";
            NativeQueueService.prepareForPlaybackWithFocus();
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
            NativeQueueService.prepareForPlaybackWithFocus();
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
                NativeQueueService.prepareForPlaybackWithFocus();
                mc.seekToDefaultPosition(index);
                mc.prepare();
                mc.play();
            }
            call.resolve();
        });
    }

    @PluginMethod
    public void playIfQueued(PluginCall call) {
        String trackId = call.getString("trackId", "");
        if (trackId == null || trackId.trim().isEmpty()) {
            call.resolve(new JSObject().put("jumped", false));
            return;
        }
        final String targetId = trackId.trim();
        final boolean hasVol = call.getData() != null && call.getData().has("volume");
        final double volume = call.getDouble("volume", 1.0);
        final double resumeAtSec = call.getDouble("resumeAtSec", 0.0);

        ensureServiceStarted();
        withController(mc -> {
            int count = mc.getMediaItemCount();
            int foundIdx = -1;
            for (int i = 0; i < count; i++) {
                if (targetId.equals(mc.getMediaItemAt(i).mediaId)) {
                    foundIdx = i;
                    break;
                }
            }
            if (foundIdx < 0) {
                call.resolve(new JSObject().put("jumped", false));
                return;
            }
            lastPauseReason = "none";
            if (hasVol) {
                NativeQueueService.setUserVolumeLevel((float) volume);
            }
            NativeQueueService.prepareForPlaybackWithFocus();
            if (foundIdx != mc.getCurrentMediaItemIndex()) {
                if (resumeAtSec > 0) {
                    mc.seekTo(foundIdx, (long) (resumeAtSec * 1000.0));
                } else {
                    mc.seekToDefaultPosition(foundIdx);
                }
            } else if (resumeAtSec > 0) {
                mc.seekTo((long) (resumeAtSec * 1000.0));
            }
            if (mc.getPlaybackState() == Player.STATE_IDLE || mc.getPlayerError() != null) {
                mc.prepare();
            }
            mc.play();
            call.resolve(new JSObject().put("jumped", true));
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
            if (mc.getPlaybackState() == Player.STATE_IDLE && mc.getMediaItemCount() > 0) {
                mc.prepare();
            }
            long maxMs = Math.max(0L, durMs - 500L);
            long clampedMs = Math.max(0L, Math.min((long) (timeSec * 1000.0), maxMs));
            NativeQueueService.setScrubbingModeEnabled(true);
            mc.seekTo(clampedMs);
            boolean forcePlay = Boolean.TRUE.equals(call.getBoolean("forcePlay", true));
            if (forcePlay) {
                lastPauseReason = "none";
                NativeQueueService.prepareForSeekWithFocus();
                if (!mc.getPlayWhenReady()) {
                    mc.play();
                }
            }
            NativeQueueService.setScrubbingModeEnabled(false);
            call.resolve(
                    new JSObject().put("ok", true).put("position", clampedMs / 1000.0).put("duration", durMs / 1000.0));
        });
    }

    @PluginMethod
    public void setScrubbing(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        NativeQueueService.setScrubbingModeEnabled(enabled);
        call.resolve(new JSObject().put("enabled", enabled));
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        double volume = call.getDouble("volume", 1.0);
        NativeQueueService.setUserVolumeLevel((float) volume);
        call.resolve();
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
    public void setPauseAtEndOfTrack(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        NativeQueueService.setPauseAtEndOfTrackEnabled(enabled);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        withController(mc -> {
            lastPauseReason = "user";
            NativeQueueService.setUserExplicitPause(true);
            mc.stop();
            mc.clearMediaItems();
            call.resolve();
        });
    }

    @PluginMethod
    public void getPlaybackState(PluginCall call) {
        withController(mc -> {
            long posMs = Math.max(0L, mc.getCurrentPosition());
            long bufferedMs = Math.max(posMs, mc.getBufferedPosition());
            long durMs = mc.getDuration();
            double durSec = (durMs != C.TIME_UNSET && durMs > 0) ? (durMs / 1000.0) : 0.0;
            int pState = mc.getPlaybackState();
            String stateName = pState == Player.STATE_BUFFERING ? "BUFFERING"
                    : pState == Player.STATE_READY ? "READY"
                            : pState == Player.STATE_ENDED ? "ENDED" : "IDLE";
            MediaItem cur = mc.getCurrentMediaItem();
            JSObject res = new JSObject();
            res.put("index", mc.getCurrentMediaItemIndex());
            res.put("trackId", cur != null ? cur.mediaId : "");
            res.put("title",
                    (cur != null && cur.mediaMetadata.title != null) ? cur.mediaMetadata.title.toString() : "");
            res.put("artist",
                    (cur != null && cur.mediaMetadata.artist != null) ? cur.mediaMetadata.artist.toString() : "");
            res.put("album",
                    (cur != null && cur.mediaMetadata.albumTitle != null) ? cur.mediaMetadata.albumTitle.toString()
                            : "");
            res.put("artworkUrl",
                    (cur != null && cur.mediaMetadata.artworkUri != null) ? cur.mediaMetadata.artworkUri.toString()
                            : "");
            res.put("currentTime", posMs / 1000.0);
            res.put("bufferedSec", bufferedMs / 1000.0);
            res.put("bufferAheadSec", Math.max(0.0, (bufferedMs - posMs) / 1000.0));
            res.put("duration", durSec);
            res.put("playbackState", stateName);
            res.put("diskCacheBytes", NativeQueueService.getDiskCacheBytes());
            res.put("networkConnected", NativeQueueService.isDeviceNetworkConnected());
            res.put("isPlaying", mc.isPlaying() || (mc.getPlayWhenReady() && pState == Player.STATE_BUFFERING));
            res.put("queueSize", mc.getMediaItemCount());
            res.put("pauseReason", lastPauseReason);
            res.put("audioFocusLossReason", NativeQueueService.getAudioFocusLossReason());
            call.resolve(res);
        });
    }

    @PluginMethod
    public void isBatteryOptimizationIgnored(PluginCall call) {
        boolean ignored = true;
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            ignored = pm.isIgnoringBatteryOptimizations(getContext().getPackageName());
        }
        JSObject res = new JSObject();
        res.put("ignored", ignored);
        call.resolve(res);
    }

    @SuppressLint("BatteryLife") // Direct APK distribution: 1-tap Unrestricted Battery dialog for uninterrupted
                                 // lock-screen playback
    @PluginMethod
    public void requestIgnoreBatteryOptimizations(PluginCall call) {
        PowerManager pm = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
        String pkg = getContext().getPackageName();
        if (pm != null && pm.isIgnoringBatteryOptimizations(pkg)) {
            call.resolve(new JSObject().put("opened", false).put("alreadyIgnored", true));
            return;
        }
        Activity act = getActivity();
        Context launchCtx = act != null ? act : getContext().getApplicationContext();
        try {
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + pkg));
            if (act == null)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchCtx.startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Throwable err) {
            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                if (act == null)
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                launchCtx.startActivity(fallback);
                call.resolve(new JSObject().put("opened", true).put("fallback", true));
            } catch (Throwable err2) {
                call.reject("Could not open battery settings");
            }
        }
    }

    @PluginMethod
    public void getDataSaverStatus(PluginCall call) {
        boolean enabled = false;
        int status = ConnectivityManager.RESTRICT_BACKGROUND_STATUS_DISABLED;
        ConnectivityManager cm = (ConnectivityManager) getContext().getSystemService(Context.CONNECTIVITY_SERVICE);
        if (cm != null) {
            status = cm.getRestrictBackgroundStatus();
            enabled = (status == ConnectivityManager.RESTRICT_BACKGROUND_STATUS_ENABLED);
        }
        JSObject res = new JSObject();
        res.put("enabled", enabled);
        res.put("status", status);
        call.resolve(res);
    }

    @PluginMethod
    public void openDataSaverSettings(PluginCall call) {
        Activity act = getActivity();
        Context launchCtx = act != null ? act : getContext().getApplicationContext();
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BACKGROUND_DATA_RESTRICTIONS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            if (act == null)
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchCtx.startActivity(intent);
            call.resolve(new JSObject().put("opened", true));
        } catch (Throwable err) {
            try {
                Intent fallback = new Intent(Settings.ACTION_WIRELESS_SETTINGS);
                if (act == null)
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                launchCtx.startActivity(fallback);
                call.resolve(new JSObject().put("opened", true).put("fallback", true));
            } catch (Throwable err2) {
                call.reject("Could not open Data Saver settings");
            }
        }
    }

    @PluginMethod
    public void setEqualizerPreset(PluginCall call) {
        String preset = call.getString("preset", "flat");
        NativeQueueService.setEqualizerPreset(preset);
        call.resolve(new JSObject().put("preset", preset));
    }

    @PluginMethod
    public void setCrossfade(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        Integer durObj = call.getInt("durationMs", 3000);
        long durationMs = durObj != null ? durObj.longValue() : 3000L;
        NativeQueueService.setCrossfadeConfig(enabled, durationMs);
        call.resolve(new JSObject().put("enabled", enabled).put("durationMs", durationMs));
    }

    @PluginMethod
    public void downloadTrackOffline(PluginCall call) {
        String trackId = call.getString("trackId", "");
        String url = call.getString("url", "");
        String title = call.getString("title", "Travel Moods");
        String artist = call.getString("artist", "Travel Moods");
        String album = call.getString("album", "Travel Moods");
        String artworkUrl = call.getString("artworkUrl", "");
        String duration = call.getString("duration", "0:00");
        if (trackId == null || trackId.trim().isEmpty() || url == null || url.trim().isEmpty()) {
            call.reject("Missing trackId or download URL");
            return;
        }
        OfflineAudioStore.downloadTrack(
                getContext(),
                trackId,
                url,
                title != null ? title : "Travel Moods",
                artist != null ? artist : "Travel Moods",
                album != null ? album : "Travel Moods",
                artworkUrl != null ? artworkUrl : "",
                duration != null ? duration : "0:00",
                new OfflineAudioStore.DownloadCallback() {
                    @Override
                    public void onProgress(String id, int percent, long bytesDownloaded, long totalBytes) {
                        JSObject ev = new JSObject();
                        ev.put("trackId", id);
                        ev.put("percent", percent);
                        ev.put("status", "downloading");
                        ev.put("bytesDownloaded", bytesDownloaded);
                        ev.put("totalBytes", totalBytes);
                        notifyListeners("downloadProgress", ev);
                    }

                    @Override
                    public void onComplete(JSONObject trackEntry) {
                        mainHandler.post(() -> {
                            try {
                                JSObject trackObj = JSObject.fromJSONObject(trackEntry);
                                JSObject ev = new JSObject();
                                ev.put("trackId", trackEntry.optString("trackId"));
                                ev.put("percent", 100);
                                ev.put("status", "completed");
                                ev.put("track", trackObj);
                                notifyListeners("downloadProgress", ev);
                                call.resolve(new JSObject().put("ok", true).put("track", trackObj));
                            } catch (Throwable err) {
                                call.reject("Failed to serialize offline track");
                            }
                        });
                    }

                    @Override
                    public void onError(String id, String message) {
                        mainHandler.post(() -> {
                            JSObject ev = new JSObject();
                            ev.put("trackId", id);
                            ev.put("percent", 0);
                            ev.put("status", "error");
                            ev.put("message", message);
                            notifyListeners("downloadProgress", ev);
                            call.reject(message);
                        });
                    }
                });
    }

    @PluginMethod
    public void getOfflineTracks(PluginCall call) {
        try {
            org.json.JSONArray arr = OfflineAudioStore.listOfflineTracks(getContext());
            // Use JSArray(String) constructor directly; JSArray.from(Object) invokes
            // JSONArray(Object) which rejects String
            JSArray jsArr = new JSArray(arr.toString());
            JSObject res = new JSObject();
            res.put("tracks", jsArr);
            call.resolve(res);
        } catch (Throwable err) {
            call.resolve(new JSObject().put("tracks", new JSArray()));
        }
    }

    @PluginMethod
    public void removeOfflineTrack(PluginCall call) {
        String trackId = call.getString("trackId", "");
        boolean removed = OfflineAudioStore.removeOfflineTrack(getContext(), trackId);
        call.resolve(new JSObject().put("removed", removed));
    }

    @PluginMethod
    public void startVoiceSearch(PluginCall call) {
        Activity act = getActivity();
        if (act == null) {
            call.reject("Activity unavailable");
            return;
        }
        try {
            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak song, artist, or mood");
            startActivityForResult(call, intent, "handleVoiceSearchResult");
        } catch (ActivityNotFoundException err) {
            call.reject("Voice search not available on this device");
        } catch (Throwable err) {
            call.reject("Could not launch voice search");
        }
    }

    @ActivityCallback
    private void handleVoiceSearchResult(PluginCall call, ActivityResult result) {
        if (call == null)
            return;
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String query = (matches != null && !matches.isEmpty()) ? matches.get(0) : "";
            call.resolve(new JSObject().put("transcript", query));
        } else {
            call.resolve(new JSObject().put("transcript", ""));
        }
    }

    @PluginMethod
    public void getAudioOutputDevice(PluginCall call) {
        call.resolve(buildAudioOutputInfo());
    }

    @PluginMethod
    public void openAudioOutputSettings(PluginCall call) {
        Activity act = getActivity();
        if (act == null) {
            call.resolve(new JSObject().put("opened", false));
            return;
        }
        mainHandler.post(() -> {
            try {
                Intent intent = new Intent(Settings.ACTION_BLUETOOTH_SETTINGS);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(intent);
                call.resolve(new JSObject().put("opened", true));
            } catch (Throwable err) {
                try {
                    Intent fallback = new Intent(Settings.ACTION_SOUND_SETTINGS);
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    act.startActivity(fallback);
                    call.resolve(new JSObject().put("opened", true));
                } catch (Throwable err2) {
                    call.resolve(new JSObject().put("opened", false));
                }
            }
        });
    }

    @PluginMethod
    public void triggerHaptic(PluginCall call) {
        String style = call.getString("style", "light");
        mainHandler.post(() -> {
            try {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null) {
                    int code = HapticFeedbackConstants.KEYBOARD_TAP;
                    if ("confirm".equals(style) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        code = HapticFeedbackConstants.CONFIRM;
                    } else if ("medium".equals(style) || "confirm".equals(style)) {
                        code = HapticFeedbackConstants.CONTEXT_CLICK;
                    }
                    wv.performHapticFeedback(code, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
                }
            } catch (Throwable ignored) {
            }
            call.resolve(new JSObject().put("ok", true));
        });
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) {
            activeInstance = null;
        }
        if (bluetoothAdapter != null && a2dpProxy != null) {
            try {
                bluetoothAdapter.closeProfileProxy(BluetoothProfile.A2DP, a2dpProxy);
            } catch (Throwable ignored) {
            }
            a2dpProxy = null;
        }
        if (audioManager != null && audioOutputCallback != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioOutputCallback);
            } catch (Throwable ignored) {
            }
            audioOutputCallback = null;
        }
        NativeQueueService.setEventListener(null);
        listenerRegisteredOnService = false;
        if (controllerFuture != null) {
            MediaController.releaseFuture(controllerFuture);
            controllerFuture = null;
        }
        controller = null;
        super.handleOnDestroy();
    }
}
