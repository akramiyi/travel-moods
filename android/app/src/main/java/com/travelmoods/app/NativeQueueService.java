package com.travelmoods.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.audiofx.BassBoost;
import android.media.audiofx.Equalizer;
import android.media.audiofx.Virtualizer;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.mediacodec.MediaCodecSelector;
import androidx.media3.exoplayer.metadata.MetadataOutput;
import androidx.media3.exoplayer.source.DefaultMediaSourceFactory;
import androidx.media3.exoplayer.text.TextOutput;
import androidx.media3.exoplayer.upstream.DefaultLoadErrorHandlingPolicy;
import androidx.media3.exoplayer.upstream.LoadErrorHandlingPolicy;
import androidx.media3.exoplayer.video.VideoRendererEventListener;
import androidx.media3.session.CommandButton;
import androidx.media3.session.DefaultMediaNotificationProvider;
import androidx.media3.session.MediaNotification;
import androidx.media3.session.MediaSession;
import androidx.media3.session.MediaSessionService;
import com.google.common.collect.ImmutableList;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class NativeQueueService extends MediaSessionService {

    public interface ServiceEventListener {
        void onAudioFocusReasonChanged(String reason, boolean isPlaying);
        void onNativeQueueToppedUp(List<String> addedTrackIds);
        void onNativeTrackSkippedOnError(int failedIndex, String failedTrackId, String message, boolean handledNatively);
    }

    public static class PendingTrackInfo {
        public final String trackId;
        public final String title;
        public final String artist;
        public final String album;
        public final String artworkUrl;

        public PendingTrackInfo(String trackId, String title, String artist, String album, String artworkUrl) {
            this.trackId = trackId;
            this.title = title;
            this.artist = artist;
            this.album = album;
            this.artworkUrl = artworkUrl;
        }
    }

    private static final String TAG = "NativeQueueService";
    private static volatile NativeQueueService instance;
    private static volatile ServiceEventListener eventListener;

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService resolveExecutor = Executors.newSingleThreadExecutor();
    private final List<PendingTrackInfo> pendingTracks = new CopyOnWriteArrayList<>();
    private final Set<String> failedResolveIds = ConcurrentHashMap.newKeySet();

    private ExoPlayer player;
    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioDeviceCallback audioDeviceCallback;

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    private volatile boolean isOnWifi = false;
    private volatile boolean networkWasLost = false;
    private volatile long lastNetworkRebufferAtMs = 0L;
    private volatile String lastKnownActiveNetworkKey = "";

    private volatile String audioFocusLossReason = "none";
    private volatile boolean hasAudioFocus = false;
    private volatile boolean wasPlayingBeforeTransientLoss = false;
    private volatile boolean pausedDueToNoisy = false;
    private volatile long pausedDueToNoisyAtMs = 0L;
    private volatile float userVolume = 1.0f;
    private volatile float focusDuckFactor = 1.0f;
    private volatile float targetFocusDuckFactor = 1.0f;
    private boolean focusRampScheduled = false;
    private volatile boolean userExplicitPause = true;

    private Equalizer audioEqualizer;
    private BassBoost bassBoost;
    private Virtualizer virtualizer;
    private volatile String currentEqPreset = "flat";
    private volatile int attachedAudioSessionId = -1;

    private volatile boolean crossfadeEnabled = false;
    private volatile long crossfadeDurationMs = 3000L;
    private volatile float crossfadeFactor = 1.0f;
    private volatile long fadeInUntilMs = 0L;
    private volatile long fadeInDurationMs = 2000L;
    private boolean crossfadeTickerScheduled = false;

    private volatile String apiBaseUrl = "https://travel-moods.pages.dev";
    private volatile boolean topUpInFlight = false;

    public static void setEventListener(@Nullable ServiceEventListener listener) {
        eventListener = listener;
    }

    public static String getAudioFocusLossReason() {
        NativeQueueService svc = instance;
        return svc != null ? svc.audioFocusLossReason : "none";
    }

    public static boolean isUserPaused() {
        NativeQueueService svc = instance;
        return svc == null || svc.userExplicitPause;
    }

    public static void setUserVolumeLevel(float volume) {
        NativeQueueService svc = instance;
        if (svc == null) return;
        float clamped = Math.max(0.0f, Math.min(1.0f, volume));
        svc.userVolume = clamped;
        svc.mainHandler.post(svc::applyEffectiveVolume);
    }

    @OptIn(markerClass = UnstableApi.class)
    public static void setEqualizerPreset(@Nullable String preset) {
        String normalized = (preset == null || preset.trim().isEmpty())
                ? "flat"
                : preset.trim().toLowerCase(java.util.Locale.ROOT);
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.currentEqPreset = normalized;
        svc.mainHandler.post(() -> {
            if (svc.player != null) {
                int sid = svc.player.getAudioSessionId();
                svc.applyEqPresetInternal(sid);
            }
        });
    }

    public static void setCrossfadeConfig(boolean enabled, long durationMs) {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.crossfadeEnabled = enabled;
        svc.crossfadeDurationMs = Math.max(1000L, Math.min(6000L, durationMs));
        svc.mainHandler.post(() -> {
            if (!enabled) {
                svc.fadeInUntilMs = 0L;
                svc.crossfadeFactor = 1.0f;
                svc.applyEffectiveVolume();
            } else {
                svc.scheduleCrossfadeTickIfNeeded();
            }
        });
    }

    public static boolean handleWidgetAction(@NonNull String action) {
        NativeQueueService svc = instance;
        if (svc == null || svc.player == null) return false;
        svc.mainHandler.post(() -> {
            if (svc.player == null || svc.player.getMediaItemCount() == 0) return;
            if (TravelMoodsWidgetProvider.ACTION_PLAY_PAUSE.equals(action)) {
                if (svc.player.getPlayWhenReady()) {
                    svc.userExplicitPause = true;
                    svc.player.pause();
                } else {
                    svc.userExplicitPause = false;
                    svc.audioFocusLossReason = "none";
                    svc.requestAudioFocus();
                    if (svc.player.getPlaybackState() == Player.STATE_IDLE) {
                        svc.player.prepare();
                    }
                    svc.player.play();
                }
            } else if (TravelMoodsWidgetProvider.ACTION_NEXT.equals(action)) {
                svc.userExplicitPause = false;
                svc.audioFocusLossReason = "none";
                svc.requestAudioFocus();
                if (svc.player.hasNextMediaItem()) {
                    svc.player.seekToNextMediaItem();
                    svc.player.play();
                }
            }
            svc.updateWidgetState();
        });
        return true;
    }

    public static void setUserExplicitPause(boolean paused) {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.userExplicitPause = paused;
        if (paused) {
            svc.wasPlayingBeforeTransientLoss = false;
            svc.pausedDueToNoisy = false;
        }
    }

    public static void prepareForPlaybackWithFocus() {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.userExplicitPause = false;
        svc.pausedDueToNoisy = false;
        svc.audioFocusLossReason = "none";
        svc.mainHandler.post(() -> {
            svc.requestAudioFocus();
            svc.applyEffectiveVolume();
        });
    }

    public static void updatePendingQueue(
            @Nullable String baseUrl,
            @NonNull List<PendingTrackInfo> upcoming,
            boolean clearPrevious) {
        NativeQueueService svc = instance;
        if (svc == null) return;
        if (baseUrl != null && !baseUrl.trim().isEmpty()) {
            svc.apiBaseUrl = baseUrl.trim().replaceAll("/+$", "");
        }
        if (clearPrevious) {
            svc.pendingTracks.clear();
            svc.failedResolveIds.clear();
        }
        if (!upcoming.isEmpty()) {
            Set<String> existingPending = new HashSet<>();
            for (PendingTrackInfo info : svc.pendingTracks) {
                existingPending.add(info.trackId);
            }
            for (PendingTrackInfo info : upcoming) {
                if (info.trackId != null && !info.trackId.isEmpty() && !existingPending.contains(info.trackId)) {
                    existingPending.add(info.trackId);
                    svc.pendingTracks.add(info);
                }
            }
        }
        svc.triggerDeepQueueTopUpIfNeeded();
    }

    @OptIn(markerClass = UnstableApi.class)
    public static void setScrubbingModeEnabled(boolean enabled) {
        NativeQueueService svc = instance;
        if (svc == null || svc.player == null) return;
        svc.mainHandler.post(() -> {
            if (svc.player != null) {
                try {
                    svc.player.setScrubbingModeEnabled(enabled);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    @OptIn(markerClass = UnstableApi.class)
    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(30_000, 60_000, 2_500, 5_000)
                .setBackBuffer(15_000, true)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        DefaultHttpDataSource.Factory httpDataSourceFactory = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(10_000)
                .setReadTimeoutMs(15_000)
                .setUserAgent("TravelMoods/1.0 Android");
        DefaultDataSource.Factory dataSourceFactory = new DefaultDataSource.Factory(this, httpDataSourceFactory);

        LoadErrorHandlingPolicy errorHandlingPolicy = new DefaultLoadErrorHandlingPolicy(5) {
            @Override
            public long getRetryDelayMsFor(LoadErrorInfo loadErrorInfo) {
                if (loadErrorInfo.errorCount > 5) {
                    return C.TIME_UNSET;
                }
                Throwable ex = loadErrorInfo.exception;
                if (ex instanceof HttpDataSource.InvalidResponseCodeException) {
                    int code = ((HttpDataSource.InvalidResponseCodeException) ex).responseCode;
                    // Retry HTTP 403 / 429 / 5xx with exponential backoff (1s, 2s, 4s, 8s, 8s)
                    if (code != 403 && code != 429 && code < 500) {
                        return C.TIME_UNSET;
                    }
                }
                // Exponential backoff: 1s, 2s, 4s, 8s, 8s
                return 1000L * (1L << Math.min(3, Math.max(0, loadErrorInfo.errorCount - 1)));
            }

            @Override
            public int getMinimumLoadableRetryCount(int dataType) {
                return 5;
            }
        };

        androidx.media3.common.AudioAttributes media3AudioAttrs = new androidx.media3.common.AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MUSIC)
                .build();

        // Strictly audio-only RenderersFactory: prevents ExoPlayer from attaching any video decoder/surface
        DefaultRenderersFactory audioOnlyRenderers = new DefaultRenderersFactory(this) {
            @Override
            protected void buildVideoRenderers(
                    Context context,
                    int extensionRendererMode,
                    MediaCodecSelector mediaCodecSelector,
                    boolean enableDecoderFallback,
                    Handler eventHandler,
                    VideoRendererEventListener eventListener,
                    long allowedVideoJoiningTimeMs,
                    ArrayList<Renderer> out) {
                // Intentionally no video renderers; Canvas <video> runs muted inside WebView
            }

            @Override
            protected void buildTextRenderers(
                    Context context,
                    TextOutput output,
                    Looper outputLooper,
                    int extensionRendererMode,
                    ArrayList<Renderer> out) {
            }

            @Override
            protected void buildMetadataRenderers(
                    Context context,
                    MetadataOutput output,
                    Looper outputLooper,
                    int extensionRendererMode,
                    ArrayList<Renderer> out) {
            }

            @Override
            protected void buildCameraMotionRenderers(
                    Context context,
                    int extensionRendererMode,
                    ArrayList<Renderer> out) {
            }

            @Override
            protected void buildImageRenderers(
                    Context context,
                    ArrayList<Renderer> out) {
            }
        }.setEnableDecoderFallback(true);

        player = new ExoPlayer.Builder(this, audioOnlyRenderers)
                .setLoadControl(loadControl)
                .setMediaSourceFactory(
                        new DefaultMediaSourceFactory(dataSourceFactory).setLoadErrorHandlingPolicy(errorHandlingPolicy)
                )
                // Custom AudioFocusRequest owns all 4 focus states (prevents double-focus conflict with ExoPlayer's internal AudioFocusManager)
                .setAudioAttributes(media3AudioAttrs, false)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .setHandleAudioBecomingNoisy(true)
                .build();
        TrackSelectionParameters audioOnlySelection = player.getTrackSelectionParameters()
                .buildUpon()
                .setTrackTypeDisabled(C.TRACK_TYPE_VIDEO, true)
                .setTrackTypeDisabled(C.TRACK_TYPE_TEXT, true)
                .build();
        player.setTrackSelectionParameters(audioOnlySelection);
        player.clearVideoSurface();
        player.setPauseAtEndOfMediaItems(false);
        player.setScrubbingModeEnabled(false);
        Log.i(TAG, "ExoPlayer initialized audio-only with WAKE_MODE_NETWORK and USAGE_MEDIA/CONTENT_TYPE_MUSIC");

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TravelMoods:NativeQueueWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            @SuppressWarnings("deprecation")
            int wifiMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q
                    ? WifiManager.WIFI_MODE_FULL_LOW_LATENCY
                    : WifiManager.WIFI_MODE_FULL_HIGH_PERF;
            wifiLock = wm.createWifiLock(wifiMode, "TravelMoods:WifiLock");
            wifiLock.setReferenceCounted(false);
        }

        setupAudioFocusAndDevices();
        setupNetworkCallback();
        setupPlayerListeners();

        Intent openAppIntent = new Intent(this, MainActivity.class);
        openAppIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent sessionActivityPendingIntent = PendingIntent.getActivity(
                this,
                0,
                openAppIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        mediaSession = new MediaSession.Builder(this, player)
                .setSessionActivity(sessionActivityPendingIntent)
                .build();

        // Pre-create Media3 notification channel cleanly on Android 8+ (minSdk 26)
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null && nm.getNotificationChannel(DefaultMediaNotificationProvider.DEFAULT_CHANNEL_ID) == null) {
            NotificationChannel ch = new NotificationChannel(
                    DefaultMediaNotificationProvider.DEFAULT_CHANNEL_ID,
                    "Travel Moods Playback",
                    NotificationManager.IMPORTANCE_LOW
            );
            ch.setShowBadge(false);
            ch.setDescription("Lock-screen & notification media playback controls");
            nm.createNotificationChannel(ch);
        }

        final DefaultMediaNotificationProvider defaultProvider = new DefaultMediaNotificationProvider(this);
        setMediaNotificationProvider(new MediaNotification.Provider() {
            @Override
            public MediaNotification createNotification(
                    MediaSession session,
                    ImmutableList<CommandButton> mediaButtons,
                    MediaNotification.ActionFactory actionFactory,
                    MediaNotification.Provider.Callback onNotificationChangedCallback) {
                MediaNotification mn = defaultProvider.createNotification(
                        session, mediaButtons, actionFactory, onNotificationChangedCallback);
                Player p = session.getPlayer();
                boolean keepOngoing = p.getMediaItemCount() > 0
                        && p.getPlaybackState() != Player.STATE_ENDED
                        && p.getPlaybackState() != Player.STATE_IDLE;
                Notification notification = mn.notification;
                if (keepOngoing) {
                    notification.flags |= Notification.FLAG_ONGOING_EVENT | Notification.FLAG_NO_CLEAR;
                } else {
                    notification.flags &= ~(Notification.FLAG_ONGOING_EVENT | Notification.FLAG_NO_CLEAR);
                }
                return new MediaNotification(mn.notificationId, notification);
            }

            @Override
            public boolean handleCustomCommand(MediaSession session, String action, Bundle extras) {
                return defaultProvider.handleCustomCommand(session, action, extras);
            }

            @Override
            public MediaNotification.Provider.NotificationChannelInfo getNotificationChannelInfo() {
                return defaultProvider.getNotificationChannelInfo();
            }
        });
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        super.onStartCommand(intent, flags, startId);
        return START_STICKY;
    }

    private void setupAudioFocusAndDevices() {
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager == null) return;

        AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> mainHandler.post(() -> {
            if (player == null) return;
            switch (focusChange) {
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT:
                    hasAudioFocus = false;
                    wasPlayingBeforeTransientLoss = player.getPlayWhenReady();
                    audioFocusLossReason = "transient";
                    Log.i(TAG, "audio focus changed: AUDIOFOCUS_LOSS_TRANSIENT -> pausing (wasPlaying="
                            + wasPlayingBeforeTransientLoss + ")");
                    if (player.getPlayWhenReady()) {
                        player.pause();
                    }
                    notifyFocusChanged("transient", false);
                    break;

                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                    // Duck smoothly to 30% without pausing ExoPlayer (prevents lock-sound / chime cut)
                    audioFocusLossReason = "duck";
                    Log.i(TAG, "audio focus changed: AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> ducking to 30% (no pause)");
                    animateFocusVolumeTo(0.3f);
                    notifyFocusChanged("duck", player.getPlayWhenReady());
                    break;

                case AudioManager.AUDIOFOCUS_LOSS:
                    hasAudioFocus = false;
                    wasPlayingBeforeTransientLoss = false;
                    userExplicitPause = true;
                    audioFocusLossReason = "permanent";
                    Log.i(TAG, "audio focus changed: AUDIOFOCUS_LOSS -> permanent pause");
                    player.pause();
                    abandonAudioFocus();
                    notifyFocusChanged("permanent", false);
                    break;

                case AudioManager.AUDIOFOCUS_GAIN:
                    hasAudioFocus = true;
                    String prevReason = audioFocusLossReason;
                    audioFocusLossReason = "none";
                    Log.i(TAG, "audio focus changed: AUDIOFOCUS_GAIN (prev=" + prevReason
                            + ") -> smoothly restoring 100% volume");
                    animateFocusVolumeTo(1.0f);
                    if ("transient".equals(prevReason) && wasPlayingBeforeTransientLoss && !userExplicitPause) {
                        wasPlayingBeforeTransientLoss = false;
                        if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
                            player.prepare();
                        }
                        player.play();
                    }
                    notifyFocusChanged("none", player.getPlayWhenReady());
                    break;
            }
        });

        AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
        audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setAcceptsDelayedFocusGain(true)
                .setWillPauseWhenDucked(false)
                .setOnAudioFocusChangeListener(focusListener, mainHandler)
                .build();

        // Auto-resume cleanly when Bluetooth earbuds / wired headset reconnects after noisy disconnect
        audioDeviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                if (player == null || !pausedDueToNoisy || userExplicitPause) return;
                if (!"none".equals(audioFocusLossReason)) return;
                if (System.currentTimeMillis() - pausedDueToNoisyAtMs > 5 * 60 * 1000L) {
                    pausedDueToNoisy = false;
                    return;
                }
                for (AudioDeviceInfo dev : addedDevices) {
                    int type = dev.getType();
                    if (dev.isSink() && (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                            || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                            || type == AudioDeviceInfo.TYPE_BLE_SPEAKER
                            || type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                            || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                            || type == AudioDeviceInfo.TYPE_USB_HEADSET)) {
                        pausedDueToNoisy = false;
                        requestAudioFocus();
                        if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
                            player.prepare();
                        }
                        player.play();
                        break;
                    }
                }
            }
        };
        audioManager.registerAudioDeviceCallback(audioDeviceCallback, mainHandler);
    }

    private void requestAudioFocus() {
        if (audioManager == null || hasAudioFocus) return;
        try {
            if (audioFocusRequest != null) {
                int res = audioManager.requestAudioFocus(audioFocusRequest);
                if (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
                    hasAudioFocus = true;
                }
            }
        } catch (Throwable ignored) {
        }
    }

    private void abandonAudioFocus() {
        hasAudioFocus = false;
        if (audioManager == null) return;
        try {
            if (audioFocusRequest != null) {
                audioManager.abandonAudioFocusRequest(audioFocusRequest);
            }
        } catch (Throwable ignored) {
        }
    }

    private void setupNetworkCallback() {
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;

        // Initialize initial WiFi status
        try {
            Network activeNet = connectivityManager.getActiveNetwork();
            if (activeNet != null) {
                lastKnownActiveNetworkKey = activeNet.toString();
                NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(activeNet);
                isOnWifi = caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
            }
        } catch (Throwable ignored) {
        }

        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(@NonNull Network network) {
                handleNetworkUpdate(network, true);
            }

            @Override
            public void onCapabilitiesChanged(@NonNull Network network, @NonNull NetworkCapabilities caps) {
                boolean wifi = caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                boolean transportChanged = (wifi != isOnWifi);
                isOnWifi = wifi;
                mainHandler.post(() -> updateLocks(player != null && player.getPlayWhenReady()));
                if (transportChanged || networkWasLost) {
                    handleNetworkUpdate(network, false);
                }
            }

            @Override
            public void onLost(@NonNull Network network) {
                mainHandler.post(() -> {
                    Network activeNet = connectivityManager != null ? connectivityManager.getActiveNetwork() : null;
                    if (activeNet == null) {
                        networkWasLost = true;
                        isOnWifi = false;
                        updateLocks(false);
                    }
                });
            }
        };

        try {
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Throwable ignored) {
        }
    }

    private void handleNetworkUpdate(@NonNull Network network, boolean fromOnAvailable) {
        mainHandler.post(() -> {
            if (fromOnAvailable) {
                failedResolveIds.clear();
            }
            if (connectivityManager != null) {
                try {
                    NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(network);
                    isOnWifi = caps != null && caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI);
                } catch (Throwable ignored) {
                }
            }
            updateLocks(player != null && player.getPlayWhenReady());

            String netKey = network.toString();
            boolean networkSwitched = !lastKnownActiveNetworkKey.isEmpty() && !netKey.equals(lastKnownActiveNetworkKey);
            lastKnownActiveNetworkKey = netKey;

            if (player == null || player.getMediaItemCount() == 0) {
                networkWasLost = false;
                return;
            }
            // NEVER reset/rebuffer an already healthy playing or buffered stream on capability/power transitions
            boolean playerStoppedOrErrored =
                    player.getPlaybackState() == Player.STATE_IDLE || player.getPlayerError() != null;
            if ((networkWasLost || (fromOnAvailable && networkSwitched))
                    && playerStoppedOrErrored
                    && player.getPlayWhenReady()
                    && !userExplicitPause
                    && "none".equals(audioFocusLossReason)) {
                long now = System.currentTimeMillis();
                if (now - lastNetworkRebufferAtMs < 1500L) return;
                lastNetworkRebufferAtMs = now;
                networkWasLost = false;

                int count = player.getMediaItemCount();
                int curIdx = Math.max(0, Math.min(player.getCurrentMediaItemIndex(), count - 1));
                long curPos = Math.max(0L, player.getCurrentPosition());
                List<MediaItem> currentQueue = new ArrayList<>(count);
                for (int i = 0; i < count; i++) {
                    currentQueue.add(player.getMediaItemAt(i));
                }
                Log.i(TAG, "network recovered while player idle/errored -> rebuffering index=" + curIdx);
                player.setMediaItems(currentQueue, curIdx, curPos);
                player.prepare();
                player.play();
            } else {
                networkWasLost = false;
            }
        });
    }

    @OptIn(markerClass = UnstableApi.class)
    private void setupPlayerListeners() {
        player.addListener(new Player.Listener() {
            @OptIn(markerClass = UnstableApi.class)
            @Override
            public void onAudioSessionIdChanged(int audioSessionId) {
                applyEqPresetInternal(audioSessionId);
            }

            @Override
            public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) {
                if (crossfadeEnabled
                        && (reason == Player.MEDIA_ITEM_TRANSITION_REASON_AUTO
                        || reason == Player.MEDIA_ITEM_TRANSITION_REASON_SEEK)) {
                    fadeInUntilMs = System.currentTimeMillis() + fadeInDurationMs;
                    crossfadeFactor = 0.25f;
                    applyEffectiveVolume();
                    scheduleCrossfadeTickIfNeeded();
                } else {
                    crossfadeFactor = 1.0f;
                    applyEffectiveVolume();
                }
                triggerDeepQueueTopUpIfNeeded();
                updateWidgetState();
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY) {
                    pausedDueToNoisy = true;
                    pausedDueToNoisyAtMs = System.currentTimeMillis();
                } else if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                    userExplicitPause = true;
                } else if (playWhenReady) {
                    pausedDueToNoisy = false;
                    userExplicitPause = false;
                    requestAudioFocus();
                }
                updateLocks(playWhenReady);
                updateWidgetState();
                scheduleCrossfadeTickIfNeeded();
            }

            @Override
            public void onIsPlayingChanged(boolean isPlaying) {
                updateLocks(isPlaying || (player != null && player.getPlayWhenReady()));
                updateWidgetState();
                scheduleCrossfadeTickIfNeeded();
            }

            @Override
            public void onPlaybackStateChanged(int playbackState) {
                if (playbackState == Player.STATE_ENDED || playbackState == Player.STATE_IDLE) {
                    if (player != null && !player.getPlayWhenReady()) {
                        updateLocks(false);
                    }
                }
            }

            @Override
            public void onPlayerError(@NonNull PlaybackException error) {
                if (player == null) return;
                final int count = player.getMediaItemCount();
                final int curIdx = player.getCurrentMediaItemIndex();
                final MediaItem curItem = player.getCurrentMediaItem();
                final String failedId = curItem != null ? curItem.mediaId : "";
                final String msg = error.getMessage() != null ? error.getMessage() : error.getErrorCodeName();

                // Recover from seek out-of-range locally instead of skipping to next song
                if (error.errorCode == PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE
                        && curIdx >= 0 && curIdx < count && !userExplicitPause) {
                    player.seekToDefaultPosition(curIdx);
                    player.prepare();
                    player.play();
                    return;
                }

                // Try native fresh resolve once (handles expired signed CDN URL without JS wake-up)
                if (!failedId.isEmpty() && !failedResolveIds.contains(failedId)
                        && !userExplicitPause && "none".equals(audioFocusLossReason)) {
                    failedResolveIds.add(failedId);
                    final String titleStr = curItem != null && curItem.mediaMetadata.title != null
                            ? curItem.mediaMetadata.title.toString() : "";
                    final String artistStr = curItem != null && curItem.mediaMetadata.artist != null
                            ? curItem.mediaMetadata.artist.toString() : "";
                    final String albumStr = curItem != null && curItem.mediaMetadata.albumTitle != null
                            ? curItem.mediaMetadata.albumTitle.toString() : "";
                    final String artStr = curItem != null && curItem.mediaMetadata.artworkUri != null
                            ? curItem.mediaMetadata.artworkUri.toString() : "";

                    resolveExecutor.execute(() -> {
                        MediaItem fresh = resolveTrackDirect(
                                new PendingTrackInfo(failedId, titleStr, artistStr, albumStr, artStr));
                        mainHandler.post(() -> {
                            if (player == null || userExplicitPause) return;
                            if (fresh != null && curIdx >= 0 && curIdx < player.getMediaItemCount()) {
                                MediaItem atIdx = player.getMediaItemAt(curIdx);
                                if (failedId.equals(atIdx.mediaId)) {
                                    player.replaceMediaItem(curIdx, fresh);
                                    player.seekToDefaultPosition(curIdx);
                                    player.prepare();
                                    player.play();
                                    return;
                                }
                            }
                            advanceOrNotifyError(curIdx, failedId, msg);
                        });
                    });
                    return;
                }

                advanceOrNotifyError(curIdx, failedId, msg);
            }

            private void advanceOrNotifyError(int curIdx, String failedId, String msg) {
                if (player == null) return;
                int count = player.getMediaItemCount();
                boolean skippedNatively = false;
                if (!userExplicitPause && "none".equals(audioFocusLossReason) && curIdx >= 0 && curIdx + 1 < count) {
                    player.seekToDefaultPosition(curIdx + 1);
                    player.prepare();
                    player.play();
                    skippedNatively = true;
                }
                ServiceEventListener listener = eventListener;
                if (listener != null) {
                    listener.onNativeTrackSkippedOnError(curIdx, failedId, msg, skippedNatively);
                }
            }
        });
    }

    private void triggerDeepQueueTopUpIfNeeded() {
        if (topUpInFlight || player == null) return;
        mainHandler.post(() -> {
            if (topUpInFlight || player == null) return;
            int count = player.getMediaItemCount();
            int curIdx = Math.max(0, player.getCurrentMediaItemIndex());
            int remainingAhead = (count - 1) - curIdx;
            if (count == 0 || remainingAhead >= 10) return;

            int needed = Math.min(4, 11 - remainingAhead);
            List<PendingTrackInfo> batch = new ArrayList<>();
            Set<String> alreadyInQueue = new HashSet<>();
            for (int i = 0; i < count; i++) {
                alreadyInQueue.add(player.getMediaItemAt(i).mediaId);
            }

            for (PendingTrackInfo info : pendingTracks) {
                if (batch.size() >= needed) break;
                if (!alreadyInQueue.contains(info.trackId) && !failedResolveIds.contains(info.trackId)) {
                    alreadyInQueue.add(info.trackId);
                    batch.add(info);
                }
            }

            final String seedTrackId;
            if (batch.isEmpty() && remainingAhead < 3) {
                MediaItem last = player.getMediaItemAt(count - 1);
                seedTrackId = last.mediaId;
            } else {
                seedTrackId = null;
            }

            if (batch.isEmpty() && (seedTrackId == null || seedTrackId.isEmpty())) return;

            topUpInFlight = true;
            resolveExecutor.execute(() -> {
                List<MediaItem> resolvedItems = new ArrayList<>();
                List<String> resolvedIds = new ArrayList<>();
                try {
                    if (!batch.isEmpty()) {
                        for (PendingTrackInfo info : batch) {
                            MediaItem mi = resolveTrackDirect(info);
                            if (mi != null) {
                                resolvedItems.add(mi);
                                resolvedIds.add(info.trackId);
                            } else {
                                failedResolveIds.add(info.trackId);
                            }
                        }
                    } else if (seedTrackId != null) {
                        List<PendingTrackInfo> suggestions = fetchSuggestionsDirect(seedTrackId, 6);
                        for (PendingTrackInfo s : suggestions) {
                            if (!alreadyInQueue.contains(s.trackId)) {
                                alreadyInQueue.add(s.trackId);
                                pendingTracks.add(s);
                            }
                        }
                        int countToResolve = Math.min(3, suggestions.size());
                        for (int i = 0; i < countToResolve; i++) {
                            PendingTrackInfo info = suggestions.get(i);
                            MediaItem mi = resolveTrackDirect(info);
                            if (mi != null) {
                                resolvedItems.add(mi);
                                resolvedIds.add(info.trackId);
                            }
                        }
                    }
                } finally {
                    mainHandler.post(() -> {
                        topUpInFlight = false;
                        if (player != null && !resolvedItems.isEmpty()) {
                            Set<String> curIds = new HashSet<>();
                            int curCount = player.getMediaItemCount();
                            for (int i = 0; i < curCount; i++) {
                                curIds.add(player.getMediaItemAt(i).mediaId);
                            }
                            List<MediaItem> toAdd = new ArrayList<>();
                            for (MediaItem item : resolvedItems) {
                                if (!curIds.contains(item.mediaId)) {
                                    curIds.add(item.mediaId);
                                    toAdd.add(item);
                                }
                            }
                            if (!toAdd.isEmpty()) {
                                player.addMediaItems(toAdd);
                                ServiceEventListener listener = eventListener;
                                if (listener != null) {
                                    listener.onNativeQueueToppedUp(resolvedIds);
                                }
                            }
                            // Continue topping up until >= 10 ahead if pending items remain
                            int newRemaining = (player.getMediaItemCount() - 1) - Math.max(0, player.getCurrentMediaItemIndex());
                            if (newRemaining < 10 && !pendingTracks.isEmpty()) {
                                triggerDeepQueueTopUpIfNeeded();
                            }
                        }
                    });
                }
            });
        });
    }

    @Nullable
    private MediaItem resolveTrackDirect(PendingTrackInfo info) {
        try {
            String offlineUri = OfflineAudioStore.getOfflineUriString(this, info.trackId);
            if (offlineUri != null && !offlineUri.isEmpty()) {
                return buildEnrichedMediaItem(
                        info.trackId,
                        offlineUri,
                        info.title,
                        info.artist,
                        info.album,
                        info.artworkUrl
                );
            }

            String endpoint = apiBaseUrl + "/api/music/resolve?id=" + URLEncoder.encode(info.trackId, "UTF-8");
            String body = httpGet(endpoint);
            if (body == null || body.isEmpty()) return null;
            JSONObject root = new JSONObject(body);
            JSONObject tr = root.optJSONObject("track");
            if (tr == null) return null;
            String audioUrl = tr.optString("rawAudioUrl", "");
            if (audioUrl.isEmpty()) audioUrl = tr.optString("audioUrl", "");
            if (audioUrl.isEmpty()) return null;

            String title = info.title != null && !info.title.isEmpty() ? info.title : tr.optString("title", "Travel Moods");
            String artist = info.artist != null && !info.artist.isEmpty() ? info.artist : tr.optString("artist", "Travel Moods");
            String album = info.album != null && !info.album.isEmpty() ? info.album : "Travel Moods";
            String artwork = tr.optString("coverUrl", "");
            if (artwork.isEmpty() && info.artworkUrl != null) artwork = info.artworkUrl;

            return buildEnrichedMediaItem(info.trackId, audioUrl, title, artist, album, artwork);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static MediaItem buildEnrichedMediaItem(
            String trackId,
            String uri,
            String title,
            String artist,
            String album,
            String artwork) {
        String safeTitle = (title != null && !title.isEmpty()) ? title : "Travel Moods";
        String safeArtist = (artist != null && !artist.isEmpty()) ? artist : "Travel Moods";
        String safeAlbum = (album != null && !album.isEmpty()) ? album : "Travel Moods";

        MediaMetadata.Builder meta = new MediaMetadata.Builder()
                .setTitle(safeTitle)
                .setDisplayTitle(safeTitle)
                .setArtist(safeArtist)
                .setSubtitle(safeArtist)
                .setAlbumTitle(safeAlbum)
                .setAlbumArtist(safeArtist)
                .setIsPlayable(true)
                .setIsBrowsable(false)
                .setMediaType(MediaMetadata.MEDIA_TYPE_MUSIC);
        if (artwork != null && !artwork.isEmpty()) {
            meta.setArtworkUri(Uri.parse(artwork));
        }
        return new MediaItem.Builder()
                .setMediaId(trackId)
                .setUri(uri)
                .setMediaMetadata(meta.build())
                .build();
    }

    private List<PendingTrackInfo> fetchSuggestionsDirect(String seedTrackId, int limit) {
        List<PendingTrackInfo> out = new ArrayList<>();
        try {
            String endpoint = apiBaseUrl + "/api/music/catalog?type=suggestions&id="
                    + URLEncoder.encode(seedTrackId, "UTF-8") + "&limit=" + limit;
            String body = httpGet(endpoint);
            if (body == null || body.isEmpty()) return out;
            JSONObject root = new JSONObject(body);
            JSONArray tracks = root.optJSONArray("tracks");
            if (tracks == null) return out;
            for (int i = 0; i < tracks.length(); i++) {
                JSONObject o = tracks.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("track_id", o.optString("id", ""));
                if (id.isEmpty()) continue;
                out.add(new PendingTrackInfo(
                        id,
                        o.optString("title", "Travel Moods"),
                        o.optString("artist", "Travel Moods"),
                        o.optString("album", "Travel Moods"),
                        o.optString("coverUrl", "")
                ));
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    @Nullable
    private String httpGet(String urlStr) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(8000);
            conn.setRequestProperty("Accept", "application/json");
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
            br.close();
            return sb.toString();
        } catch (Throwable ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void notifyFocusChanged(String reason, boolean playing) {
        ServiceEventListener listener = eventListener;
        if (listener != null) {
            listener.onAudioFocusReasonChanged(reason, playing);
        }
    }

    private void updateLocks(boolean active) {
        if (wakeLock != null) {
            try {
                if (active && !wakeLock.isHeld()) {
                    wakeLock.acquire(8 * 60 * 60 * 1000L);
                    Log.i(TAG, "wake lock acquired (PARTIAL_WAKE_LOCK, WAKE_MODE_NETWORK)");
                } else if (!active && wakeLock.isHeld()) {
                    wakeLock.release();
                    Log.i(TAG, "wake lock released");
                }
            } catch (Throwable ignored) {
            }
        }
        if (wifiLock != null) {
            try {
                boolean wantWifiLock = active && isOnWifi;
                if (wantWifiLock && !wifiLock.isHeld()) {
                    wifiLock.acquire();
                    Log.i(TAG, "wifi lock acquired");
                } else if (!wantWifiLock && wifiLock.isHeld()) {
                    wifiLock.release();
                    Log.i(TAG, "wifi lock released");
                }
            } catch (Throwable ignored) {
            }
        }
    }

    @Nullable
    @Override
    public MediaSession onGetSession(MediaSession.ControllerInfo controllerInfo) {
        return mediaSession;
    }

    @Override
    public void onTaskRemoved(@Nullable Intent rootIntent) {
        Player p = mediaSession != null ? mediaSession.getPlayer() : player;
        // Keep playing uninterrupted if audio is actively playing; stop cleanly if paused/empty
        if (p == null || !p.getPlayWhenReady() || p.getMediaItemCount() == 0) {
            stopSelf();
        }
    }

    private final Runnable focusRampRunnable = new Runnable() {
        @Override
        public void run() {
            focusRampScheduled = false;
            float diff = targetFocusDuckFactor - focusDuckFactor;
            if (Math.abs(diff) <= 0.08f) {
                focusDuckFactor = targetFocusDuckFactor;
                applyEffectiveVolume();
                return;
            }
            focusDuckFactor += Math.signum(diff) * 0.14f;
            focusDuckFactor = Math.max(0.3f, Math.min(1.0f, focusDuckFactor));
            applyEffectiveVolume();
            focusRampScheduled = true;
            mainHandler.postDelayed(this, 45L);
        }
    };

    private void animateFocusVolumeTo(float target) {
        targetFocusDuckFactor = Math.max(0.3f, Math.min(1.0f, target));
        if (!focusRampScheduled) {
            focusRampScheduled = true;
            mainHandler.post(focusRampRunnable);
        }
    }

    private void applyEffectiveVolume() {
        if (player == null) return;
        float effective = Math.max(0.0f, Math.min(1.0f, userVolume * focusDuckFactor * crossfadeFactor));
        player.setVolume(effective);
    }

    private final Runnable crossfadeTickRunnable = new Runnable() {
        @Override
        public void run() {
            crossfadeTickerScheduled = false;
            if (player == null || !crossfadeEnabled || !player.isPlaying()) {
                if (crossfadeFactor != 1.0f) {
                    crossfadeFactor = 1.0f;
                    applyEffectiveVolume();
                }
                return;
            }
            long now = System.currentTimeMillis();
            long pos = player.getCurrentPosition();
            long dur = player.getDuration();
            float targetFactor = 1.0f;

            if (now < fadeInUntilMs && fadeInDurationMs > 0) {
                long elapsedIn = fadeInDurationMs - (fadeInUntilMs - now);
                targetFactor = Math.max(0.25f, Math.min(1.0f, (float) elapsedIn / fadeInDurationMs));
            } else if (player.hasNextMediaItem()
                    && dur != C.TIME_UNSET
                    && dur > 15_000L
                    && pos >= 0L) {
                long remaining = dur - pos;
                if (remaining > 0L && remaining <= crossfadeDurationMs) {
                    targetFactor = Math.max(0.15f, Math.min(1.0f, (float) remaining / crossfadeDurationMs));
                }
            }

            if (Math.abs(targetFactor - crossfadeFactor) > 0.02f || targetFactor == 1.0f) {
                crossfadeFactor = targetFactor;
                applyEffectiveVolume();
            }

            crossfadeTickerScheduled = true;
            mainHandler.postDelayed(this, 150L);
        }
    };

    private void scheduleCrossfadeTickIfNeeded() {
        if (crossfadeEnabled && player != null && player.isPlaying() && !crossfadeTickerScheduled) {
            crossfadeTickerScheduled = true;
            mainHandler.post(crossfadeTickRunnable);
        } else if ((!crossfadeEnabled || player == null || !player.getPlayWhenReady()) && crossfadeFactor != 1.0f) {
            fadeInUntilMs = 0L;
            crossfadeFactor = 1.0f;
            applyEffectiveVolume();
        }
    }

    @OptIn(markerClass = UnstableApi.class)
    private void applyEqPresetInternal(int sessionId) {
        if (sessionId == C.AUDIO_SESSION_ID_UNSET || sessionId <= 0) return;

        // Avoid attaching OEM AudioEffects during Flat preset so native PCM plays glitch-free
        if ("flat".equals(currentEqPreset)) {
            releaseAudioEffects();
            return;
        }

        if (attachedAudioSessionId != sessionId) {
            releaseAudioEffects();
            attachedAudioSessionId = sessionId;
            try {
                audioEqualizer = new Equalizer(0, sessionId);
            } catch (Throwable ignored) {
                audioEqualizer = null;
            }
            try {
                bassBoost = new BassBoost(0, sessionId);
            } catch (Throwable ignored) {
                bassBoost = null;
            }
            try {
                virtualizer = new Virtualizer(0, sessionId);
            } catch (Throwable ignored) {
                virtualizer = null;
            }
        }

        float[] presetGains;
        short bassStrength = 0;
        short virtStrength = 0;
        switch (currentEqPreset) {
            case "bass":
                presetGains = new float[]{6f, 1f, 2f};
                bassStrength = 700;
                virtStrength = 150;
                break;
            case "vocal":
                presetGains = new float[]{-2f, 5f, 3f};
                bassStrength = 100;
                virtStrength = 250;
                break;
            case "chill":
                presetGains = new float[]{3f, -2f, -3f};
                bassStrength = 350;
                virtStrength = 450;
                break;
            default:
                presetGains = new float[]{0f, 0f, 0f};
                break;
        }

        if (audioEqualizer != null) {
            try {
                short bands = audioEqualizer.getNumberOfBands();
                short[] range = audioEqualizer.getBandLevelRange();
                short minLvl = range[0];
                short maxLvl = range[1];
                for (short b = 0; b < bands; b++) {
                    int centerFreqMHz = audioEqualizer.getCenterFreq(b);
                    float gainDb;
                    if (centerFreqMHz < 300_000) {
                        gainDb = presetGains[0];
                    } else if (centerFreqMHz < 2_500_000) {
                        gainDb = presetGains[1];
                    } else {
                        gainDb = presetGains[2];
                    }
                    int mb = Math.round((gainDb / 12.0f) * maxLvl);
                    short clamped = (short) Math.max(minLvl, Math.min(maxLvl, mb));
                    audioEqualizer.setBandLevel(b, clamped);
                }
                audioEqualizer.setEnabled(true);
            } catch (Throwable ignored) {
            }
        }
        if (bassBoost != null) {
            try {
                if (bassStrength > 0 && bassBoost.getStrengthSupported()) {
                    bassBoost.setStrength(bassStrength);
                    bassBoost.setEnabled(true);
                } else {
                    bassBoost.setEnabled(false);
                }
            } catch (Throwable ignored) {
            }
        }
        if (virtualizer != null) {
            try {
                if (virtStrength > 0 && virtualizer.getStrengthSupported()) {
                    virtualizer.setStrength(virtStrength);
                    virtualizer.setEnabled(true);
                } else {
                    virtualizer.setEnabled(false);
                }
            } catch (Throwable ignored) {
            }
        }
    }

    private void setAudioEffectsEnabled(boolean enabled) {
        try {
            if (audioEqualizer != null) audioEqualizer.setEnabled(enabled);
        } catch (Throwable ignored) {
        }
        try {
            if (bassBoost != null) bassBoost.setEnabled(enabled);
        } catch (Throwable ignored) {
        }
        try {
            if (virtualizer != null) virtualizer.setEnabled(enabled);
        } catch (Throwable ignored) {
        }
    }

    private void releaseAudioEffects() {
        attachedAudioSessionId = -1;
        try {
            if (audioEqualizer != null) {
                audioEqualizer.release();
                audioEqualizer = null;
            }
        } catch (Throwable ignored) {
        }
        try {
            if (bassBoost != null) {
                bassBoost.release();
                bassBoost = null;
            }
        } catch (Throwable ignored) {
        }
        try {
            if (virtualizer != null) {
                virtualizer.release();
                virtualizer = null;
            }
        } catch (Throwable ignored) {
        }
    }

    private void updateWidgetState() {
        try {
            MediaItem item = player != null ? player.getCurrentMediaItem() : null;
            String title = (item != null && item.mediaMetadata.title != null)
                    ? item.mediaMetadata.title.toString()
                    : "Travel Moods";
            String artist = (item != null && item.mediaMetadata.artist != null)
                    ? item.mediaMetadata.artist.toString()
                    : "Tap to listen";
            boolean playing = player != null && player.getPlayWhenReady() && item != null;
            TravelMoodsWidgetProvider.updateWidgets(getApplicationContext(), title, artist, playing);
        } catch (Throwable ignored) {
        }
    }

    @Override
    public void onDestroy() {
        instance = null;
        eventListener = null;
        mainHandler.removeCallbacks(crossfadeTickRunnable);
        mainHandler.removeCallbacks(focusRampRunnable);
        crossfadeTickerScheduled = false;
        focusRampScheduled = false;
        releaseAudioEffects();
        updateLocks(false);
        abandonAudioFocus();
        if (audioManager != null && audioDeviceCallback != null) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            } catch (Throwable ignored) {
            }
        }
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Throwable ignored) {
            }
        }
        resolveExecutor.shutdownNow();
        if (mediaSession != null) {
            mediaSession.getPlayer().release();
            mediaSession.release();
            mediaSession = null;
        } else if (player != null) {
            player.release();
        }
        player = null;
        super.onDestroy();
    }
}
