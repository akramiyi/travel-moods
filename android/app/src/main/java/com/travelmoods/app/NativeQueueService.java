package com.travelmoods.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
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
import android.os.HandlerThread;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.telephony.PhoneStateListener;
import android.telephony.TelephonyCallback;
import android.telephony.TelephonyManager;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.OptIn;
import androidx.core.content.ContextCompat;
import androidx.media3.common.C;
import androidx.media3.common.ForwardingPlayer;
import androidx.media3.common.MediaItem;
import androidx.media3.common.MediaMetadata;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Player;
import androidx.media3.common.TrackSelectionParameters;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.database.StandaloneDatabaseProvider;
import androidx.media3.datasource.DataSource;
import androidx.media3.datasource.DefaultDataSource;
import androidx.media3.datasource.DefaultHttpDataSource;
import androidx.media3.datasource.HttpDataSource;
import androidx.media3.datasource.cache.CacheDataSink;
import androidx.media3.datasource.cache.CacheDataSource;
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor;
import androidx.media3.datasource.cache.SimpleCache;
import androidx.media3.exoplayer.DefaultLoadControl;
import androidx.media3.exoplayer.DefaultRenderersFactory;
import androidx.media3.exoplayer.ExoPlayer;
import androidx.media3.exoplayer.Renderer;
import androidx.media3.exoplayer.SeekParameters;
import androidx.media3.exoplayer.audio.AudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioSink;
import androidx.media3.exoplayer.audio.DefaultAudioTrackBufferSizeProvider;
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
import androidx.media3.session.SessionCommand;
import androidx.media3.session.SessionCommands;
import androidx.media3.session.SessionResult;
import com.google.common.collect.ImmutableList;
import com.google.common.util.concurrent.Futures;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.OutputStream;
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
        void onNativeToggleLike(String trackId, boolean liked);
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
    private static final long SEEK_STEP_MS = 10_000L;
    private static final long URL_REFRESH_AGE_MS = 90L * 60L * 1000L;
    private static final long WAKE_LOCK_TIMEOUT_MS = 10L * 60L * 60L * 1000L;
    private static final long EXO_DISK_CACHE_BYTES = 64L * 1024L * 1024L;
    private static final long EXO_CACHE_FRAGMENT_BYTES = 5L * 1024L * 1024L;
    private static final int DEEP_QUEUE_MIN_AHEAD = 10;
    private static final int DEEP_QUEUE_TARGET_AHEAD = 12;

    private static final String CUSTOM_CMD_PLAY = "play";
    private static final String CUSTOM_CMD_PAUSE = "pause";
    private static final String CUSTOM_CMD_SEEK_BACKWARD = "seekbackward";
    private static final String CUSTOM_CMD_SEEK_FORWARD = "seekforward";
    private static final String CUSTOM_CMD_SEEK_TO = "seekto";
    private static final String CUSTOM_CMD_TOGGLE_LIKE = "toggle_like";

    private static volatile NativeQueueService instance;
    private static volatile ServiceEventListener eventListener;
    private static final Set<String> cachedLikedTrackIds = ConcurrentHashMap.newKeySet();
    private volatile boolean lastSessionLikedState = false;
    private volatile String lastSessionLikedTrackId = "";

    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService resolveExecutor = Executors.newSingleThreadExecutor();
    private final List<PendingTrackInfo> pendingTracks = new CopyOnWriteArrayList<>();
    private final Set<String> failedResolveIds = ConcurrentHashMap.newKeySet();
    private final Set<String> playedOrQueuedHistoryIds = ConcurrentHashMap.newKeySet();
    private final ConcurrentHashMap<String, Long> itemResolvedAtMs = new ConcurrentHashMap<>();
    private final ConcurrentHashMap<String, Boolean> refreshInFlightIds = new ConcurrentHashMap<>();

    private ExoPlayer player;
    private HandlerThread exoPlaybackThread;
    @OptIn(markerClass = UnstableApi.class)
    private SimpleCache mediaCache;
    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;
    private AudioDeviceCallback audioDeviceCallback;
    private BroadcastReceiver becomingNoisyReceiver;
    private TelephonyManager telephonyManager;
    private Object telephonyCallbackObj;
    private Object audioModeChangedListenerObj;

    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;

    private volatile boolean isOnWifi = false;
    private volatile boolean networkWasLost = false;
    private volatile long lastNetworkRebufferAtMs = 0L;
    private volatile String lastKnownActiveNetworkKey = "";
    private volatile int pendingNetworkRecoveryIndex = -1;
    private volatile long pendingNetworkRecoveryPosMs = 0L;
    private volatile String networkRecoveryTrackId = "";
    private volatile int networkRecoveryAttempts = 0;

    private volatile String audioFocusLossReason = "none";
    private volatile boolean hasAudioFocus = false;
    private volatile boolean wasPlayingBeforeTransientLoss = false;
    private volatile boolean shouldResumeAfterCall = false;
    private volatile boolean wasInPhoneCall = false;
    private volatile boolean lastPermanentLossWasPlaying = false;
    private volatile long lastPermanentLossAtMs = 0L;
    private volatile boolean internalFocusPauseInProgress = false;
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
    private volatile boolean pauseAtEndOfTrack = false;

    private volatile String apiBaseUrl = "https://travelmoods.sbs";
    private volatile String strictArtistScope = "";
    private final List<String> preferredLanguages = new CopyOnWriteArrayList<>(java.util.Arrays.asList("hindi", "english"));
    private final List<String> preferredMoods = new CopyOnWriteArrayList<>();
    private final List<String> followedArtists = new CopyOnWriteArrayList<>();
    private static final String PREFS_TASTE_NAME = "tm_native_taste";
    private static final String KEY_TASTE_LANGS = "preferred_languages";
    private static final String KEY_TASTE_MOODS = "preferred_moods";
    private static final String KEY_TASTE_ARTISTS = "followed_artists";
    private volatile boolean topUpInFlight = false;
    private final Runnable topUpRetryRunnable = this::triggerDeepQueueTopUpIfNeeded;
    private final Runnable deferredNetworkRetryRunnable = this::attemptPendingNetworkRecoveryNow;
    private final Runnable clearScrubModeRunnable = this::clearScrubbingModeInternal;
    private final Runnable resumeAfterGainRunnable = () -> executeDelayedCallResume("AUDIOFOCUS_GAIN (500ms)");
    private final Runnable resumeAfterCallIdleRunnable = () -> executeDelayedCallResume("CALL_STATE_IDLE (800ms)");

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

    public static boolean isCallResumePending() {
        NativeQueueService svc = instance;
        return svc != null && svc.shouldResumeAfterCall;
    }

    @OptIn(markerClass = UnstableApi.class)
    public static long getDiskCacheBytes() {
        NativeQueueService svc = instance;
        if (svc == null || svc.mediaCache == null) return 0L;
        try {
            return svc.mediaCache.getCacheSpace();
        } catch (Throwable ignored) {
            return 0L;
        }
    }

    public static boolean isDeviceNetworkConnected() {
        NativeQueueService svc = instance;
        return svc == null || svc.isNetworkConnected();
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

    @OptIn(markerClass = UnstableApi.class)
    public static void setPauseAtEndOfTrackEnabled(boolean enabled) {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.pauseAtEndOfTrack = enabled;
        svc.mainHandler.post(() -> {
            if (svc.player != null) {
                svc.player.setPauseAtEndOfMediaItems(enabled);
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
            svc.shouldResumeAfterCall = false;
            svc.lastPermanentLossWasPlaying = false;
            svc.pausedDueToNoisy = false;
            svc.pendingNetworkRecoveryIndex = -1;
            svc.networkRecoveryAttempts = 0;
            svc.mainHandler.removeCallbacks(svc.deferredNetworkRetryRunnable);
            svc.mainHandler.removeCallbacks(svc.resumeAfterGainRunnable);
            svc.mainHandler.removeCallbacks(svc.resumeAfterCallIdleRunnable);
        }
    }

    public static void prepareForPlaybackWithFocus() {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.userExplicitPause = false;
        svc.shouldResumeAfterCall = false;
        svc.wasPlayingBeforeTransientLoss = false;
        svc.lastPermanentLossWasPlaying = false;
        svc.pausedDueToNoisy = false;
        svc.audioFocusLossReason = "none";
        svc.mainHandler.post(() -> {
            svc.mainHandler.removeCallbacks(svc.resumeAfterGainRunnable);
            svc.mainHandler.removeCallbacks(svc.resumeAfterCallIdleRunnable);
            svc.registerTelephonyAndModeObservers();
            svc.forceRequestAudioFocus();
            svc.applyEffectiveVolume();
        });
    }

    public static void setLikedTrackIds(@Nullable List<String> trackIds) {
        cachedLikedTrackIds.clear();
        if (trackIds != null) {
            for (String tid : trackIds) {
                if (tid != null && !tid.trim().isEmpty()) {
                    cachedLikedTrackIds.add(tid.trim());
                }
            }
        }
        NativeQueueService svc = instance;
        if (svc != null) {
            svc.mainHandler.post(svc::updateMediaSessionLikeState);
        }
    }

    public static void refreshCallObservers() {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.mainHandler.post(svc::registerTelephonyAndModeObservers);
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

    public static void updateTasteProfile(
            @Nullable Context ctx,
            @Nullable List<String> languages,
            @Nullable List<String> moods,
            @Nullable List<String> artists,
            @Nullable String strictArtist) {
        if (ctx != null) {
            try {
                android.content.SharedPreferences prefs = ctx.getApplicationContext()
                        .getSharedPreferences(PREFS_TASTE_NAME, Context.MODE_PRIVATE);
                android.content.SharedPreferences.Editor ed = prefs.edit();
                if (languages != null) {
                    ed.putString(KEY_TASTE_LANGS, new JSONArray(languages).toString());
                }
                if (moods != null) {
                    ed.putString(KEY_TASTE_MOODS, new JSONArray(moods).toString());
                }
                if (artists != null) {
                    ed.putString(KEY_TASTE_ARTISTS, new JSONArray(artists).toString());
                }
                ed.apply();
            } catch (Throwable ignored) {
            }
        }
        NativeQueueService svc = instance;
        if (svc == null) return;
        if (strictArtist != null) {
            svc.strictArtistScope = strictArtist.trim();
        }
        if (languages != null && !languages.isEmpty()) {
            svc.preferredLanguages.clear();
            svc.preferredLanguages.addAll(languages);
        }
        if (moods != null) {
            svc.preferredMoods.clear();
            svc.preferredMoods.addAll(moods);
        }
        if (artists != null) {
            svc.followedArtists.clear();
            svc.followedArtists.addAll(artists);
        }
    }

    private void loadPersistedTasteProfile() {
        try {
            android.content.SharedPreferences prefs = getApplicationContext()
                    .getSharedPreferences(PREFS_TASTE_NAME, Context.MODE_PRIVATE);
            String langsRaw = prefs.getString(KEY_TASTE_LANGS, null);
            if (langsRaw != null && !langsRaw.isEmpty()) {
                JSONArray arr = new JSONArray(langsRaw);
                List<String> loaded = new ArrayList<>();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "").trim().toLowerCase(java.util.Locale.ROOT);
                    if (!s.isEmpty()) loaded.add(s);
                }
                if (!loaded.isEmpty()) {
                    preferredLanguages.clear();
                    preferredLanguages.addAll(loaded);
                }
            }
            String moodsRaw = prefs.getString(KEY_TASTE_MOODS, null);
            if (moodsRaw != null && !moodsRaw.isEmpty()) {
                JSONArray arr = new JSONArray(moodsRaw);
                preferredMoods.clear();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "").trim().toLowerCase(java.util.Locale.ROOT);
                    if (!s.isEmpty()) preferredMoods.add(s);
                }
            }
            String artsRaw = prefs.getString(KEY_TASTE_ARTISTS, null);
            if (artsRaw != null && !artsRaw.isEmpty()) {
                JSONArray arr = new JSONArray(artsRaw);
                followedArtists.clear();
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "").trim();
                    if (!s.isEmpty()) followedArtists.add(s);
                }
            }
        } catch (Throwable ignored) {
        }
    }

    public static void prepareForSeekWithFocus() {
        NativeQueueService svc = instance;
        if (svc == null) return;
        svc.userExplicitPause = false;
        svc.shouldResumeAfterCall = false;
        svc.wasPlayingBeforeTransientLoss = false;
        svc.lastPermanentLossWasPlaying = false;
        svc.pausedDueToNoisy = false;
        svc.audioFocusLossReason = "none";
        svc.mainHandler.post(() -> {
            svc.requestAudioFocus();
            svc.applyEffectiveVolume();
        });
    }

    @OptIn(markerClass = UnstableApi.class)
    public static void setScrubbingModeEnabled(boolean enabled) {
        NativeQueueService svc = instance;
        if (svc == null || svc.player == null) return;
        svc.mainHandler.post(() -> {
            if (svc.player == null) return;
            svc.mainHandler.removeCallbacks(svc.clearScrubModeRunnable);
            try {
                if (enabled) {
                    svc.player.setScrubbingModeEnabled(true);
                } else {
                    svc.mainHandler.postDelayed(svc.clearScrubModeRunnable, 240L);
                }
            } catch (Throwable ignored) {
            }
        });
    }

    @OptIn(markerClass = UnstableApi.class)
    private void clearScrubbingModeInternal() {
        if (player == null) return;
        try {
            player.setScrubbingModeEnabled(false);
        } catch (Throwable ignored) {
        }
    }

    @OptIn(markerClass = UnstableApi.class)
    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        loadPersistedTasteProfile();

        // Dedicated high-priority playback looper keeps ExoPlayer feeding AudioTrack uninterrupted during Back / UI spikes
        exoPlaybackThread = new HandlerThread("TravelMoods-ExoPlayback", Process.THREAD_PRIORITY_URGENT_AUDIO);
        exoPlaybackThread.start();

        DefaultLoadControl loadControl = new DefaultLoadControl.Builder()
                .setBufferDurationsMs(45_000, 120_000, 350, 2_500)
                .setBackBuffer(30_000, true)
                .setPrioritizeTimeOverSizeThresholds(true)
                .build();

        DefaultHttpDataSource.Factory httpDataSourceFactory = new DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(10_000)
                .setReadTimeoutMs(15_000)
                .setUserAgent("TravelMoods/1.0 Android");
        DefaultDataSource.Factory upstreamDataSourceFactory = new DefaultDataSource.Factory(this, httpDataSourceFactory);
        DataSource.Factory mediaDataSourceFactory = upstreamDataSourceFactory;
        try {
            File cacheDir = new File(getCacheDir(), "exo_audio_cache");
            mediaCache = new SimpleCache(
                    cacheDir,
                    new LeastRecentlyUsedCacheEvictor(EXO_DISK_CACHE_BYTES),
                    new StandaloneDatabaseProvider(this)
            );
            CacheDataSink.Factory cacheSinkFactory = new CacheDataSink.Factory()
                    .setCache(mediaCache)
                    .setFragmentSize(EXO_CACHE_FRAGMENT_BYTES)
                    .setBufferSize(64 * 1024);
            mediaDataSourceFactory = new CacheDataSource.Factory()
                    .setCache(mediaCache)
                    .setUpstreamDataSourceFactory(upstreamDataSourceFactory)
                    .setCacheWriteDataSinkFactory(cacheSinkFactory)
                    .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR);
            Log.i(TAG, "Initialized ExoPlayer 64MB SimpleCache (5MB fragments) at " + cacheDir.getAbsolutePath());
        } catch (Throwable cacheErr) {
            mediaCache = null;
            Log.w(TAG, "SimpleCache unavailable, using direct HTTP DataSource: " + cacheErr.getMessage());
        }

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

        final DefaultAudioTrackBufferSizeProvider baseBufferProvider =
                new DefaultAudioTrackBufferSizeProvider.Builder()
                        .setMinPcmBufferDurationUs(250_000)
                        .setMaxPcmBufferDurationUs(1_500_000)
                        .setPcmBufferMultiplicationFactor(3)
                        .build();

        // Strictly audio-only RenderersFactory: prevents ExoPlayer from attaching any video decoder/surface
        // and uses enlarged AudioTrack buffer (min 3x) for zero underrun crackle + fast play start.
        DefaultRenderersFactory audioOnlyRenderers = new DefaultRenderersFactory(this) {
            @Override
            protected AudioSink buildAudioSink(
                    Context context,
                    boolean enableFloatOutput,
                    boolean enableAudioTrackPlaybackParams) {
                return new DefaultAudioSink.Builder(context)
                        .setEnableFloatOutput(enableFloatOutput)
                        .setEnableAudioTrackPlaybackParams(enableAudioTrackPlaybackParams)
                        .setAudioTrackBufferSizeProvider((minBufferSizeInBytes, encoding, outputMode, pcmFrameSize, sampleRate, bitrate, maxAudioPlaybackSpeed) -> {
                            int computed = baseBufferProvider.getBufferSizeInBytes(
                                    minBufferSizeInBytes, encoding, outputMode, pcmFrameSize, sampleRate, bitrate, maxAudioPlaybackSpeed);
                            int floor3x = minBufferSizeInBytes * 3;
                            if (pcmFrameSize > 0) {
                                floor3x = ((floor3x + pcmFrameSize - 1) / pcmFrameSize) * pcmFrameSize;
                            }
                            return Math.max(computed, floor3x);
                        })
                        .build();
            }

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
                .setPlaybackLooper(exoPlaybackThread.getLooper())
                .setLoadControl(loadControl)
                .setMediaSourceFactory(
                        new DefaultMediaSourceFactory(mediaDataSourceFactory).setLoadErrorHandlingPolicy(errorHandlingPolicy)
                )
                .setSeekParameters(SeekParameters.CLOSEST_SYNC)
                // Custom AudioFocusRequest owns all 4 focus states (prevents double-focus conflict with ExoPlayer's internal AudioFocusManager)
                .setAudioAttributes(media3AudioAttrs, false)
                .setWakeMode(C.WAKE_MODE_NETWORK)
                .setSeekBackIncrementMs(SEEK_STEP_MS)
                .setSeekForwardIncrementMs(SEEK_STEP_MS)
                // Handle headphone / Bluetooth disconnect manually (pause cleanly, no auto-resume)
                .setHandleAudioBecomingNoisy(false)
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
        Log.i(TAG, "ExoPlayer initialized audio-only (URGENT_AUDIO looper, 4x AudioTrack buffer, CLOSEST_SYNC seek, 60s backBuffer)");

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "TravelMoods:NativeQueueWakeLock");
            wakeLock.setReferenceCounted(false);
        }

        WifiManager wm = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        if (wm != null) {
            @SuppressWarnings("deprecation")
            int wifiMode = WifiManager.WIFI_MODE_FULL_HIGH_PERF;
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

        ForwardingPlayer mediaSessionPlayer = new ForwardingPlayer(player) {
            @Override
            public void play() {
                // Separate explicit play handler (never toggles)
                onSessionPlay();
            }

            @Override
            public void pause() {
                // Separate explicit pause handler (never toggles)
                onSessionPause();
            }

            @Override
            public void setPlayWhenReady(boolean playWhenReady) {
                if (playWhenReady) {
                    onSessionPlay();
                } else {
                    onSessionPause();
                }
            }

            @Override
            public void seekTo(long positionMs) {
                long clampedMs = clampSeekMs(getDuration(), positionMs);
                preparePlaybackForSeek();
                super.seekTo(clampedMs);
                super.play();
            }

            @Override
            public void seekTo(int mediaItemIndex, long positionMs) {
                long targetDur = (mediaItemIndex == getCurrentMediaItemIndex()) ? getDuration() : C.TIME_UNSET;
                long clampedMs = clampSeekMs(targetDur, positionMs);
                preparePlaybackForSeek();
                super.seekTo(mediaItemIndex, clampedMs);
                super.play();
            }

            @Override
            public void seekBack() {
                long targetMs = clampSeekMs(getDuration(), Math.max(0L, getCurrentPosition()) - SEEK_STEP_MS);
                preparePlaybackForSeek();
                super.seekTo(targetMs);
                super.play();
            }

            @Override
            public void seekForward() {
                long targetMs = clampSeekMs(getDuration(), Math.max(0L, getCurrentPosition()) + SEEK_STEP_MS);
                preparePlaybackForSeek();
                super.seekTo(targetMs);
                super.play();
            }

            @Override
            public Commands getAvailableCommands() {
                return super.getAvailableCommands()
                        .buildUpon()
                        .addAll(
                                COMMAND_PLAY_PAUSE,
                                COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
                                COMMAND_SEEK_TO_DEFAULT_POSITION,
                                COMMAND_SEEK_BACK,
                                COMMAND_SEEK_FORWARD,
                                COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                                COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                        )
                        .build();
            }
        };

        MediaSession.Callback sessionCallback = new MediaSession.Callback() {
            @NonNull
            @Override
            public MediaSession.ConnectionResult onConnect(
                    @NonNull MediaSession session,
                    @NonNull MediaSession.ControllerInfo controller) {
                SessionCommands sessionCommands = MediaSession.ConnectionResult.DEFAULT_SESSION_COMMANDS
                        .buildUpon()
                        .add(new SessionCommand(CUSTOM_CMD_PLAY, Bundle.EMPTY))
                        .add(new SessionCommand(CUSTOM_CMD_PAUSE, Bundle.EMPTY))
                        .add(new SessionCommand(CUSTOM_CMD_SEEK_BACKWARD, Bundle.EMPTY))
                        .add(new SessionCommand(CUSTOM_CMD_SEEK_FORWARD, Bundle.EMPTY))
                        .add(new SessionCommand(CUSTOM_CMD_SEEK_TO, Bundle.EMPTY))
                        .add(new SessionCommand(CUSTOM_CMD_TOGGLE_LIKE, Bundle.EMPTY))
                        .build();
                Player.Commands playerCommands = MediaSession.ConnectionResult.DEFAULT_PLAYER_COMMANDS
                        .buildUpon()
                        .addAll(
                                Player.COMMAND_PLAY_PAUSE,
                                Player.COMMAND_SEEK_IN_CURRENT_MEDIA_ITEM,
                                Player.COMMAND_SEEK_TO_DEFAULT_POSITION,
                                Player.COMMAND_SEEK_BACK,
                                Player.COMMAND_SEEK_FORWARD,
                                Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM,
                                Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM
                        )
                        .build();
                return new MediaSession.ConnectionResult.AcceptedResultBuilder(session)
                        .setAvailableSessionCommands(sessionCommands)
                        .setAvailablePlayerCommands(playerCommands)
                        .build();
            }

            @NonNull
            @Override
            public ListenableFuture<SessionResult> onCustomCommand(
                    @NonNull MediaSession session,
                    @NonNull MediaSession.ControllerInfo controller,
                    @NonNull SessionCommand customCommand,
                    @NonNull Bundle args) {
                String action = customCommand.customAction;
                if (CUSTOM_CMD_PLAY.equals(action)) {
                    onSessionPlay();
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (CUSTOM_CMD_PAUSE.equals(action)) {
                    onSessionPause();
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (CUSTOM_CMD_SEEK_BACKWARD.equals(action)) {
                    long offsetMs = args.containsKey("seekOffset")
                            ? (long) (args.getDouble("seekOffset", 10.0) * 1000.0)
                            : SEEK_STEP_MS;
                    onSessionSeekTo(Math.max(0L, player.getCurrentPosition()) - Math.max(1000L, offsetMs));
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (CUSTOM_CMD_SEEK_FORWARD.equals(action)) {
                    long offsetMs = args.containsKey("seekOffset")
                            ? (long) (args.getDouble("seekOffset", 10.0) * 1000.0)
                            : SEEK_STEP_MS;
                    onSessionSeekTo(Math.max(0L, player.getCurrentPosition()) + Math.max(1000L, offsetMs));
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (CUSTOM_CMD_SEEK_TO.equals(action)) {
                    double sec = args.getDouble("seekTime", 0.0);
                    onSessionSeekTo((long) (sec * 1000.0));
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                if (CUSTOM_CMD_TOGGLE_LIKE.equals(action)) {
                    toggleLikeOnCurrentTrack();
                    return Futures.immediateFuture(new SessionResult(SessionResult.RESULT_SUCCESS));
                }
                return MediaSession.Callback.super.onCustomCommand(session, controller, customCommand, args);
            }
        };

        mediaSession = new MediaSession.Builder(this, mediaSessionPlayer)
                .setSessionActivity(sessionActivityPendingIntent)
                .setCallback(sessionCallback)
                .build();
        updateMediaSessionLikeState();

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

        final DefaultMediaNotificationProvider defaultProvider = new DefaultMediaNotificationProvider(this) {
            @Override
            protected ImmutableList<CommandButton> getMediaButtons(
                    MediaSession session,
                    Player.Commands playerCommands,
                    ImmutableList<CommandButton> mediaButtonPreferences,
                    boolean showPauseButton) {
                ImmutableList<CommandButton> base = super.getMediaButtons(
                        session, playerCommands, mediaButtonPreferences, showPauseButton);
                CommandButton likeBtn = null;
                for (CommandButton btn : base) {
                    if (btn.sessionCommand != null
                            && CUSTOM_CMD_TOGGLE_LIKE.equals(btn.sessionCommand.customAction)) {
                        likeBtn = btn;
                        break;
                    }
                }
                if (likeBtn == null) {
                    likeBtn = buildLikeCommandButton(isCurrentTrackLiked());
                }
                // Place Like button first [0] on far left, followed by styled Prev [1], Play/Pause [2], Next [3]
                ImmutableList.Builder<CommandButton> ordered = ImmutableList.builder();
                ordered.add(likeBtn);
                for (CommandButton btn : base) {
                    if (btn.sessionCommand != null
                            && CUSTOM_CMD_TOGGLE_LIKE.equals(btn.sessionCommand.customAction)) {
                        continue;
                    }
                    ordered.add(applySpotifyMediaButtonIcon(btn, showPauseButton));
                }
                return ordered.build();
            }

            @Override
            protected int[] addNotificationActions(
                    MediaSession session,
                    ImmutableList<CommandButton> mediaButtons,
                    androidx.core.app.NotificationCompat.Builder builder,
                    MediaNotification.ActionFactory actionFactory) {
                int[] defaults = super.addNotificationActions(session, mediaButtons, builder, actionFactory);
                if (mediaButtons.size() >= 4
                        && mediaButtons.get(0).sessionCommand != null
                        && CUSTOM_CMD_TOGGLE_LIKE.equals(mediaButtons.get(0).sessionCommand.customAction)) {
                    // Compact notification keeps [1] Prev, [2] Play/Pause, [3] Next (exact Spotify parity)
                    return new int[] { 1, 2, 3 };
                }
                return defaults;
            }
        };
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
                if (CUSTOM_CMD_TOGGLE_LIKE.equals(action)) {
                    toggleLikeOnCurrentTrack();
                    return true;
                }
                return defaultProvider.handleCustomCommand(session, action, extras);
            }

            @Override
            public MediaNotification.Provider.NotificationChannelInfo getNotificationChannelInfo() {
                return defaultProvider.getNotificationChannelInfo();
            }
        });
    }

    @OptIn(markerClass = UnstableApi.class)
    private CommandButton buildLikeCommandButton(boolean liked) {
        return new CommandButton.Builder(
                liked ? CommandButton.ICON_CHECK_CIRCLE_FILLED : CommandButton.ICON_PLUS_CIRCLE_UNFILLED
        )
                .setCustomIconResId(liked ? R.drawable.ic_media_like_added : R.drawable.ic_media_like_add)
                .setDisplayName(liked ? "Remove from Liked Songs" : "Add to collection")
                .setSessionCommand(new SessionCommand(CUSTOM_CMD_TOGGLE_LIKE, Bundle.EMPTY))
                .setSlots(CommandButton.SLOT_BACK_SECONDARY)
                .build();
    }

    @OptIn(markerClass = UnstableApi.class)
    private CommandButton applySpotifyMediaButtonIcon(CommandButton src, boolean showPauseButton) {
        int customResId = 0;
        int defaultIcon = src.icon;
        if (src.playerCommand == Player.COMMAND_SEEK_TO_PREVIOUS
                || src.playerCommand == Player.COMMAND_SEEK_TO_PREVIOUS_MEDIA_ITEM) {
            customResId = R.drawable.ic_media_previous;
            defaultIcon = CommandButton.ICON_PREVIOUS;
        } else if (src.playerCommand == Player.COMMAND_PLAY_PAUSE) {
            customResId = showPauseButton ? R.drawable.ic_media_pause : R.drawable.ic_media_play;
            defaultIcon = showPauseButton ? CommandButton.ICON_PAUSE : CommandButton.ICON_PLAY;
        } else if (src.playerCommand == Player.COMMAND_SEEK_TO_NEXT
                || src.playerCommand == Player.COMMAND_SEEK_TO_NEXT_MEDIA_ITEM) {
            customResId = R.drawable.ic_media_next;
            defaultIcon = CommandButton.ICON_NEXT;
        }
        if (customResId == 0 || src.playerCommand == Player.COMMAND_INVALID) {
            return src;
        }
        CommandButton.Builder b = new CommandButton.Builder(defaultIcon)
                .setCustomIconResId(customResId)
                .setPlayerCommand(src.playerCommand)
                .setDisplayName(src.displayName)
                .setEnabled(src.isEnabled);
        if (src.extras != null && !src.extras.isEmpty()) {
            b.setExtras(src.extras);
        }
        return b.build();
    }

    private boolean isCurrentTrackLiked() {
        if (player == null) return false;
        MediaItem cur = player.getCurrentMediaItem();
        if (cur == null || cur.mediaId == null || cur.mediaId.isEmpty()) return false;
        return cachedLikedTrackIds.contains(cur.mediaId);
    }

    @OptIn(markerClass = UnstableApi.class)
    private void updateMediaSessionLikeState() {
        if (mediaSession == null) return;
        String curId = "";
        if (player != null) {
            MediaItem cur = player.getCurrentMediaItem();
            if (cur != null && cur.mediaId != null) curId = cur.mediaId;
        }
        boolean liked = !curId.isEmpty() && cachedLikedTrackIds.contains(curId);
        if (curId.equals(lastSessionLikedTrackId) && liked == lastSessionLikedState && !mediaSession.getCustomLayout().isEmpty()) {
            return;
        }
        lastSessionLikedTrackId = curId;
        lastSessionLikedState = liked;
        ImmutableList<CommandButton> custom = ImmutableList.of(buildLikeCommandButton(liked));
        mediaSession.setCustomLayout(custom);
        mediaSession.setMediaButtonPreferences(custom);
    }

    private void toggleLikeOnCurrentTrack() {
        if (player == null) return;
        MediaItem cur = player.getCurrentMediaItem();
        if (cur == null || cur.mediaId == null || cur.mediaId.isEmpty()) return;
        String trackId = cur.mediaId;
        boolean nextLiked = !cachedLikedTrackIds.contains(trackId);
        if (nextLiked) {
            cachedLikedTrackIds.add(trackId);
        } else {
            cachedLikedTrackIds.remove(trackId);
        }
        lastSessionLikedTrackId = "";
        updateMediaSessionLikeState();
        ServiceEventListener listener = eventListener;
        if (listener != null) {
            listener.onNativeToggleLike(trackId, nextLiked);
        }
    }

    @Override
    public int onStartCommand(@Nullable Intent intent, int flags, int startId) {
        super.onStartCommand(intent, flags, startId);
        return START_STICKY;
    }

    private void setupAudioFocusAndDevices() {
        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        telephonyManager = (TelephonyManager) getSystemService(Context.TELEPHONY_SERVICE);
        if (audioManager == null) return;

        AudioManager.OnAudioFocusChangeListener focusListener = focusChange -> mainHandler.post(() -> {
            if (player == null) return;
            switch (focusChange) {
                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT: {
                    hasAudioFocus = false;
                    boolean wasPlaying = player.getPlayWhenReady() || (shouldResumeAfterCall && !userExplicitPause);
                    wasPlayingBeforeTransientLoss = wasPlaying;
                    shouldResumeAfterCall = wasPlaying;
                    userExplicitPause = false;
                    audioFocusLossReason = "transient";
                    mainHandler.removeCallbacks(resumeAfterGainRunnable);
                    mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
                    Log.i(TAG, "AUDIOFOCUS_LOSS_TRANSIENT received, pausing, shouldResume=" + shouldResumeAfterCall);
                    if (player.getPlayWhenReady()) {
                        pauseInternalForFocusOrCall();
                    }
                    notifyFocusChanged("transient", false);
                    break;
                }

                case AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK:
                    // Duck smoothly to 30% without pausing ExoPlayer (prevents lock-sound / notification cut)
                    audioFocusLossReason = "duck";
                    Log.i(TAG, "AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> ducking to 30% (no pause)");
                    animateFocusVolumeTo(0.3f);
                    notifyFocusChanged("duck", player.getPlayWhenReady());
                    break;

                case AudioManager.AUDIOFOCUS_LOSS: {
                    hasAudioFocus = false;
                    mainHandler.removeCallbacks(resumeAfterGainRunnable);
                    mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
                    boolean wasPlayingNow = player.getPlayWhenReady()
                            || wasPlayingBeforeTransientLoss
                            || shouldResumeAfterCall;
                    lastPermanentLossWasPlaying = wasPlayingNow && !userExplicitPause;
                    lastPermanentLossAtMs = System.currentTimeMillis();

                    if (isCallActive() || wasInPhoneCall) {
                        wasInPhoneCall = true;
                        shouldResumeAfterCall = wasPlayingNow && !userExplicitPause;
                        wasPlayingBeforeTransientLoss = shouldResumeAfterCall;
                        userExplicitPause = false;
                        audioFocusLossReason = "transient";
                        Log.i(TAG, "AUDIOFOCUS_LOSS (call active), pausing, shouldResume=" + shouldResumeAfterCall);
                        if (player.getPlayWhenReady()) {
                            pauseInternalForFocusOrCall();
                        }
                        notifyFocusChanged("transient", false);
                    } else {
                        shouldResumeAfterCall = false;
                        wasPlayingBeforeTransientLoss = false;
                        userExplicitPause = true;
                        audioFocusLossReason = "permanent";
                        Log.i(TAG, "AUDIOFOCUS_LOSS (not call), no auto-resume");
                        player.pause();
                        abandonAudioFocus();
                        notifyFocusChanged("permanent", false);
                    }
                    break;
                }

                case AudioManager.AUDIOFOCUS_GAIN:
                    hasAudioFocus = true;
                    animateFocusVolumeTo(1.0f);
                    if (shouldResumeAfterCall && !userExplicitPause) {
                        if (isCallActive()) {
                            Log.i(TAG, "AUDIOFOCUS_GAIN received while call still active -> waiting for CALL_STATE_IDLE");
                            return;
                        }
                        Log.i(TAG, "Call idle detected / AUDIOFOCUS_GAIN, re-requesting focus, resuming playback");
                        mainHandler.removeCallbacks(resumeAfterGainRunnable);
                        mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
                        forceRequestAudioFocus();
                        mainHandler.postDelayed(resumeAfterGainRunnable, 500L);
                    } else {
                        if ("duck".equals(audioFocusLossReason)) {
                            audioFocusLossReason = "none";
                        }
                        Log.i(TAG, "AUDIOFOCUS_GAIN received (shouldResumeAfterCall=" + shouldResumeAfterCall + ")");
                        notifyFocusChanged("permanent".equals(audioFocusLossReason) ? "permanent" : "none", player.getPlayWhenReady());
                    }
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

        // Manual headphone / Bluetooth disconnect handler: pause cleanly, NEVER auto-resume on reconnect
        becomingNoisyReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (intent == null || !AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                    return;
                }
                mainHandler.post(() -> handleAudioBecomingNoisyPause("ACTION_AUDIO_BECOMING_NOISY"));
            }
        };
        try {
            ContextCompat.registerReceiver(
                    this,
                    becomingNoisyReceiver,
                    new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                    ContextCompat.RECEIVER_EXPORTED
            );
        } catch (Throwable ignored) {
        }

        // Secondary BT/wired disconnect safety net (strictly no auto-resume on onAudioDevicesAdded)
        audioDeviceCallback = new AudioDeviceCallback() {
            @Override
            public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                if (player == null || !player.getPlayWhenReady()) return;
                for (AudioDeviceInfo dev : removedDevices) {
                    int type = dev.getType();
                    if (dev.isSink() && (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                            || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                            || type == AudioDeviceInfo.TYPE_BLE_SPEAKER
                            || type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                            || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                            || type == AudioDeviceInfo.TYPE_USB_HEADSET)) {
                        if (!hasExternalAudioOutputConnected()) {
                            handleAudioBecomingNoisyPause("AudioDeviceRemoved(" + type + ")");
                        }
                        break;
                    }
                }
            }
        };
        audioManager.registerAudioDeviceCallback(audioDeviceCallback, mainHandler);

        registerTelephonyAndModeObservers();
    }

    private void handleAudioBecomingNoisyPause(String source) {
        if (player == null) return;
        mainHandler.removeCallbacks(resumeAfterGainRunnable);
        mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
        shouldResumeAfterCall = false;
        wasPlayingBeforeTransientLoss = false;
        lastPermanentLossWasPlaying = false;
        pausedDueToNoisy = true;
        pausedDueToNoisyAtMs = System.currentTimeMillis();
        userExplicitPause = true;
        if (player.getPlayWhenReady()) {
            Log.i(TAG, source + " -> pausing playback (manual resume required)");
            player.pause();
            notifyFocusChanged("becomingNoisy", false);
        }
    }

    private boolean hasExternalAudioOutputConnected() {
        if (audioManager == null) return false;
        try {
            AudioDeviceInfo[] outputs = audioManager.getDevices(AudioManager.GET_DEVICES_OUTPUTS);
            for (AudioDeviceInfo dev : outputs) {
                int type = dev.getType();
                if (type == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP
                        || type == AudioDeviceInfo.TYPE_BLE_HEADSET
                        || type == AudioDeviceInfo.TYPE_BLE_SPEAKER
                        || type == AudioDeviceInfo.TYPE_WIRED_HEADSET
                        || type == AudioDeviceInfo.TYPE_WIRED_HEADPHONES
                        || type == AudioDeviceInfo.TYPE_USB_HEADSET) {
                    return true;
                }
            }
        } catch (Throwable ignored) {
        }
        return false;
    }

    private void pauseInternalForFocusOrCall() {
        if (player == null) return;
        internalFocusPauseInProgress = true;
        try {
            player.pause();
        } finally {
            internalFocusPauseInProgress = false;
        }
    }

    private boolean isCallActive() {
        if (telephonyManager != null) {
            try {
                boolean hasPerm = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE)
                        == PackageManager.PERMISSION_GRANTED;
                if (hasPerm) {
                    @SuppressWarnings("deprecation")
                    int callState = telephonyManager.getCallState();
                    if (callState == TelephonyManager.CALL_STATE_RINGING
                            || callState == TelephonyManager.CALL_STATE_OFFHOOK) {
                        return true;
                    }
                }
            } catch (SecurityException ignored) {
            } catch (Throwable ignored) {
            }
        }
        if (audioManager != null) {
            try {
                int mode = audioManager.getMode();
                if (mode == AudioManager.MODE_RINGTONE
                        || mode == AudioManager.MODE_IN_CALL
                        || mode == AudioManager.MODE_IN_COMMUNICATION) {
                    return true;
                }
            } catch (Throwable ignored) {
            }
        }
        return false;
    }

    private void registerTelephonyAndModeObservers() {
        if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && audioModeChangedListenerObj == null) {
            try {
                AudioManager.OnModeChangedListener modeListener = mode -> mainHandler.post(() -> {
                    boolean active = (mode == AudioManager.MODE_RINGTONE
                            || mode == AudioManager.MODE_IN_CALL
                            || mode == AudioManager.MODE_IN_COMMUNICATION);
                    handleCallStateTransition(active, "AudioMode(" + mode + ")");
                });
                audioModeChangedListenerObj = modeListener;
                audioManager.addOnModeChangedListener(ContextCompat.getMainExecutor(this), modeListener);
            } catch (Throwable ignored) {
                audioModeChangedListenerObj = null;
            }
        }

        if (telephonyManager == null || telephonyCallbackObj != null) return;
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE)
                != PackageManager.PERMISSION_GRANTED) {
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            try {
                class ServiceCallStateCallback extends TelephonyCallback implements TelephonyCallback.CallStateListener {
                    @Override
                    public void onCallStateChanged(int state) {
                        mainHandler.post(() -> handleCallStateTransition(
                                state == TelephonyManager.CALL_STATE_RINGING
                                        || state == TelephonyManager.CALL_STATE_OFFHOOK,
                                "TelephonyCallback(" + state + ")"
                        ));
                    }
                }
                ServiceCallStateCallback cb = new ServiceCallStateCallback();
                telephonyManager.registerTelephonyCallback(ContextCompat.getMainExecutor(this), cb);
                telephonyCallbackObj = cb;
            } catch (SecurityException ignored) {
                telephonyCallbackObj = null;
            } catch (Throwable ignored) {
                telephonyCallbackObj = null;
            }
        } else {
            try {
                @SuppressWarnings("deprecation")
                PhoneStateListener listener = new PhoneStateListener() {
                    @Override
                    public void onCallStateChanged(int state, String phoneNumber) {
                        mainHandler.post(() -> handleCallStateTransition(
                                state == TelephonyManager.CALL_STATE_RINGING
                                        || state == TelephonyManager.CALL_STATE_OFFHOOK,
                                "PhoneStateListener(" + state + ")"
                        ));
                    }
                };
                @SuppressWarnings("deprecation")
                int listenFlag = PhoneStateListener.LISTEN_CALL_STATE;
                telephonyManager.listen(listener, listenFlag);
                telephonyCallbackObj = listener;
            } catch (SecurityException ignored) {
                telephonyCallbackObj = null;
            } catch (Throwable ignored) {
                telephonyCallbackObj = null;
            }
        }
    }

    private void handleCallStateTransition(boolean callActiveNow, String source) {
        if (player == null) return;
        if (callActiveNow) {
            wasInPhoneCall = true;
            mainHandler.removeCallbacks(resumeAfterGainRunnable);
            mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);

            if (player.getPlayWhenReady()) {
                shouldResumeAfterCall = true;
                wasPlayingBeforeTransientLoss = true;
                userExplicitPause = false;
                audioFocusLossReason = "transient";
                Log.i(TAG, "AUDIOFOCUS_LOSS_TRANSIENT / " + source + " received, pausing, shouldResume=true");
                pauseInternalForFocusOrCall();
                notifyFocusChanged("transient", false);
            } else if (!shouldResumeAfterCall
                    && lastPermanentLossWasPlaying
                    && (System.currentTimeMillis() - lastPermanentLossAtMs) < 3500L) {
                // OEM (e.g. ColorOS) fired AUDIOFOCUS_LOSS slightly before dialer entered RINGING/IN_CALL
                shouldResumeAfterCall = true;
                wasPlayingBeforeTransientLoss = true;
                userExplicitPause = false;
                audioFocusLossReason = "transient";
                Log.i(TAG, source + " confirmed active call after AUDIOFOCUS_LOSS -> shouldResume=true");
                notifyFocusChanged("transient", false);
            }
        } else {
            // Confirm both telephony and VoIP/AudioMode are idle before scheduling resume
            if (isCallActive()) return;
            if (wasInPhoneCall) {
                wasInPhoneCall = false;
                if (shouldResumeAfterCall && !userExplicitPause) {
                    Log.i(TAG, "Call idle detected (" + source + "), scheduling focus re-request & resume in 800ms");
                    mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
                    mainHandler.postDelayed(resumeAfterCallIdleRunnable, 800L);
                }
            }
        }
    }

    private void executeDelayedCallResume(String trigger) {
        if (player == null || !shouldResumeAfterCall || userExplicitPause || isCallActive()) {
            return;
        }
        Log.i(TAG, "Call idle detected / AUDIOFOCUS_GAIN, re-requesting focus, resuming playback [" + trigger + "]");
        shouldResumeAfterCall = false;
        wasPlayingBeforeTransientLoss = false;
        lastPermanentLossWasPlaying = false;
        audioFocusLossReason = "none";
        animateFocusVolumeTo(1.0f);
        forceRequestAudioFocus();
        if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
            player.prepare();
        }
        player.setPlayWhenReady(true);
        player.play();
        notifyFocusChanged("none", true);
    }

    private int forceRequestAudioFocus() {
        if (audioManager == null || audioFocusRequest == null) return AudioManager.AUDIOFOCUS_REQUEST_FAILED;
        try {
            int res = audioManager.requestAudioFocus(audioFocusRequest);
            hasAudioFocus = (res == AudioManager.AUDIOFOCUS_REQUEST_GRANTED);
            return res;
        } catch (Throwable ignored) {
            return AudioManager.AUDIOFOCUS_REQUEST_FAILED;
        }
    }

    private void requestAudioFocus() {
        if (audioManager == null || hasAudioFocus) return;
        forceRequestAudioFocus();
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

    private boolean isNetworkConnected() {
        if (connectivityManager == null) return true;
        try {
            Network active = connectivityManager.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Throwable ignored) {
            return true;
        }
    }

    private boolean isLikelyNetworkPlaybackError(@NonNull PlaybackException error) {
        int code = error.errorCode;
        if (code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_FAILED
                || code == PlaybackException.ERROR_CODE_IO_NETWORK_CONNECTION_TIMEOUT
                || code == PlaybackException.ERROR_CODE_IO_UNSPECIFIED
                || code == PlaybackException.ERROR_CODE_IO_BAD_HTTP_STATUS
                || code == PlaybackException.ERROR_CODE_TIMEOUT) {
            return true;
        }
        Throwable cause = error.getCause();
        while (cause != null) {
            if (cause instanceof HttpDataSource.HttpDataSourceException || cause instanceof IOException) {
                return true;
            }
            cause = cause.getCause();
        }
        return false;
    }

    private void attemptPendingNetworkRecoveryNow() {
        if (player == null || userExplicitPause || !"none".equals(audioFocusLossReason)) {
            return;
        }
        if (!isNetworkConnected()) {
            return;
        }
        int count = player.getMediaItemCount();
        if (count == 0) {
            pendingNetworkRecoveryIndex = -1;
            return;
        }
        int curIdx = pendingNetworkRecoveryIndex >= 0 && pendingNetworkRecoveryIndex < count
                ? pendingNetworkRecoveryIndex
                : Math.max(0, Math.min(player.getCurrentMediaItemIndex(), count - 1));
        long resumePos = Math.max(0L, pendingNetworkRecoveryIndex >= 0 ? pendingNetworkRecoveryPosMs : player.getCurrentPosition());
        MediaItem curItem = player.getMediaItemAt(curIdx);
        String trackId = curItem.mediaId;
        pendingNetworkRecoveryIndex = -1;
        mainHandler.removeCallbacks(deferredNetworkRetryRunnable);

        if (trackId != null && !trackId.isEmpty()) {
            final String titleStr = curItem.mediaMetadata.title != null ? curItem.mediaMetadata.title.toString() : "";
            final String artistStr = curItem.mediaMetadata.artist != null ? curItem.mediaMetadata.artist.toString() : "";
            final String albumStr = curItem.mediaMetadata.albumTitle != null ? curItem.mediaMetadata.albumTitle.toString() : "";
            final String artStr = curItem.mediaMetadata.artworkUri != null ? curItem.mediaMetadata.artworkUri.toString() : "";
            resolveExecutor.execute(() -> {
                MediaItem fresh = resolveTrackDirect(new PendingTrackInfo(trackId, titleStr, artistStr, albumStr, artStr), true);
                mainHandler.post(() -> {
                    if (player == null || userExplicitPause) return;
                    int latestCount = player.getMediaItemCount();
                    if (fresh != null && curIdx >= 0 && curIdx < latestCount && trackId.equals(player.getMediaItemAt(curIdx).mediaId)) {
                        player.replaceMediaItem(curIdx, fresh);
                    }
                    if (curIdx >= 0 && curIdx < player.getMediaItemCount()) {
                        Log.i(TAG, "network recovered -> resuming trackId=" + trackId + " at posMs=" + resumePos);
                        player.seekTo(curIdx, resumePos);
                        player.prepare();
                        player.setPlayWhenReady(true);
                        player.play();
                    }
                });
            });
        } else {
            player.seekTo(curIdx, resumePos);
            player.prepare();
            player.setPlayWhenReady(true);
            player.play();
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
                pendingNetworkRecoveryIndex = -1;
                return;
            }
            long bufferedAheadMs = Math.max(0L, player.getBufferedPosition() - player.getCurrentPosition());
            boolean stuckBufferingOnNetChange =
                    player.getPlaybackState() == Player.STATE_BUFFERING && bufferedAheadMs < 3000L;
            boolean playerNeedsRecovery =
                    player.getPlaybackState() == Player.STATE_IDLE
                            || player.getPlayerError() != null
                            || pendingNetworkRecoveryIndex >= 0
                            || stuckBufferingOnNetChange;

            if ((networkWasLost || (fromOnAvailable && networkSwitched) || pendingNetworkRecoveryIndex >= 0)
                    && playerNeedsRecovery
                    && (player.getPlayWhenReady() || pendingNetworkRecoveryIndex >= 0)
                    && !userExplicitPause
                    && "none".equals(audioFocusLossReason)) {
                long now = System.currentTimeMillis();
                if (now - lastNetworkRebufferAtMs < 1500L) return;
                lastNetworkRebufferAtMs = now;
                networkWasLost = false;

                if (pendingNetworkRecoveryIndex >= 0) {
                    attemptPendingNetworkRecoveryNow();
                } else {
                    int count = player.getMediaItemCount();
                    int curIdx = Math.max(0, Math.min(player.getCurrentMediaItemIndex(), count - 1));
                    long curPos = Math.max(0L, player.getCurrentPosition());
                    List<MediaItem> currentQueue = new ArrayList<>(count);
                    for (int i = 0; i < count; i++) {
                        currentQueue.add(player.getMediaItemAt(i));
                    }
                    Log.i(TAG, "network recovered while player idle/buffering-stalled -> rebuffering index=" + curIdx + " posMs=" + curPos);
                    player.setMediaItems(currentQueue, curIdx, curPos);
                    player.prepare();
                    player.play();
                }
            } else {
                networkWasLost = false;
            }
            if (!userExplicitPause && player.getPlayWhenReady()) {
                triggerDeepQueueTopUpIfNeeded();
            }
        });
    }

    private long clampSeekMs(long durationMs, long positionMs) {
        if (positionMs < 0L) positionMs = 0L;
        if (durationMs != C.TIME_UNSET && durationMs > 0L) {
            long maxMs = Math.max(0L, durationMs - 500L);
            return Math.min(positionMs, maxMs);
        }
        return positionMs;
    }

    @OptIn(markerClass = UnstableApi.class)
    private void preparePlaybackForSeek() {
        userExplicitPause = false;
        pausedDueToNoisy = false;
        audioFocusLossReason = "none";
        requestAudioFocus();
        applyEffectiveVolume();
        if (player != null) {
            player.setSeekParameters(SeekParameters.CLOSEST_SYNC);
            if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
                player.prepare();
            }
        }
        updateLocks(true);
    }

    private void onSessionPlay() {
        if (player == null) return;
        userExplicitPause = false;
        pausedDueToNoisy = false;
        audioFocusLossReason = "none";
        requestAudioFocus();
        applyEffectiveVolume();
        if (player.getPlaybackState() == Player.STATE_IDLE && player.getMediaItemCount() > 0) {
            player.prepare();
        }
        player.play();
        updateLocks(true);
        updateWidgetState();
    }

    private void onSessionPause() {
        if (player == null) return;
        userExplicitPause = true;
        shouldResumeAfterCall = false;
        wasPlayingBeforeTransientLoss = false;
        lastPermanentLossWasPlaying = false;
        pausedDueToNoisy = false;
        mainHandler.removeCallbacks(resumeAfterGainRunnable);
        mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
        player.pause();
        updateLocks(false);
        updateWidgetState();
    }

    @OptIn(markerClass = UnstableApi.class)
    private void onSessionSeekTo(long rawPosMs) {
        if (player == null) return;
        long clampedMs = clampSeekMs(player.getDuration(), rawPosMs);
        preparePlaybackForSeek();
        mainHandler.removeCallbacks(clearScrubModeRunnable);
        try {
            player.setScrubbingModeEnabled(true);
        } catch (Throwable ignored) {
        }
        player.seekTo(clampedMs);
        player.play();
        mainHandler.postDelayed(clearScrubModeRunnable, 300L);
        updateWidgetState();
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
                if (mediaItem != null && !mediaItem.mediaId.isEmpty()) {
                    playedOrQueuedHistoryIds.add(mediaItem.mediaId);
                }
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
                // Renew long-duration wake/wifi locks per track transition so 4-5h+ sessions never expire
                if (player != null && player.getPlayWhenReady()) {
                    updateLocks(true);
                }
                pruneOldPlayedQueueItems();
                refreshUpcomingExpiringUrlsIfNeeded();
                triggerDeepQueueTopUpIfNeeded();
                updateMediaSessionLikeState();
                updateWidgetState();
            }

            @Override
            public void onPlayWhenReadyChanged(boolean playWhenReady, int reason) {
                if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_END_OF_MEDIA_ITEM) {
                    pauseAtEndOfTrack = false;
                    if (player != null) {
                        player.setPauseAtEndOfMediaItems(false);
                    }
                    userExplicitPause = true;
                    shouldResumeAfterCall = false;
                } else if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_AUDIO_BECOMING_NOISY) {
                    pausedDueToNoisy = true;
                    pausedDueToNoisyAtMs = System.currentTimeMillis();
                    userExplicitPause = true;
                    shouldResumeAfterCall = false;
                } else if (!playWhenReady && reason == Player.PLAY_WHEN_READY_CHANGE_REASON_USER_REQUEST) {
                    if (!internalFocusPauseInProgress && !"transient".equals(audioFocusLossReason) && !shouldResumeAfterCall) {
                        userExplicitPause = true;
                        shouldResumeAfterCall = false;
                    }
                } else if (playWhenReady) {
                    pausedDueToNoisy = false;
                    userExplicitPause = false;
                    shouldResumeAfterCall = false;
                    lastPermanentLossWasPlaying = false;
                    mainHandler.removeCallbacks(resumeAfterGainRunnable);
                    mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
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
                if (playbackState == Player.STATE_READY) {
                    networkRecoveryAttempts = 0;
                    pendingNetworkRecoveryIndex = -1;
                    mainHandler.removeCallbacks(deferredNetworkRetryRunnable);
                    if (player != null && player.getPlayWhenReady()) {
                        triggerDeepQueueTopUpIfNeeded();
                    }
                }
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

                // Graceful network blip / socket loss recovery: preserve track & exact position instead of skipping/stopping
                if (!userExplicitPause && "none".equals(audioFocusLossReason) && isLikelyNetworkPlaybackError(error)) {
                    if (!failedId.equals(networkRecoveryTrackId)) {
                        networkRecoveryTrackId = failedId;
                        networkRecoveryAttempts = 0;
                    }
                    if (networkRecoveryAttempts < 3) {
                        networkRecoveryAttempts += 1;
                        pendingNetworkRecoveryIndex = curIdx;
                        pendingNetworkRecoveryPosMs = Math.max(0L, player.getCurrentPosition());
                        if (!isNetworkConnected()) {
                            networkWasLost = true;
                            Log.w(TAG, "Network offline during playback -> holding track=" + failedId
                                    + " posMs=" + pendingNetworkRecoveryPosMs + " until ConnectivityManager restores");
                            notifyFocusChanged("none", true);
                            return;
                        }
                        Log.w(TAG, "Transient network IO error on track=" + failedId + " (attempt "
                                + networkRecoveryAttempts + "/3) -> retrying at posMs=" + pendingNetworkRecoveryPosMs);
                        notifyFocusChanged("none", true);
                        mainHandler.removeCallbacks(deferredNetworkRetryRunnable);
                        mainHandler.postDelayed(deferredNetworkRetryRunnable, 2200L);
                        return;
                    }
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
                                new PendingTrackInfo(failedId, titleStr, artistStr, albumStr, artStr), true);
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

    private void pruneOldPlayedQueueItems() {
        if (player == null) return;
        int curIdx = player.getCurrentMediaItemIndex();
        if (curIdx > 45) {
            int removeCount = curIdx - 25;
            for (int i = 0; i < removeCount; i++) {
                String id = player.getMediaItemAt(i).mediaId;
                if (!id.isEmpty()) playedOrQueuedHistoryIds.add(id);
            }
            player.removeMediaItems(0, removeCount);
        }
    }

    private void refreshUpcomingExpiringUrlsIfNeeded() {
        if (player == null || userExplicitPause) return;
        int count = player.getMediaItemCount();
        int curIdx = Math.max(0, player.getCurrentMediaItemIndex());
        long now = System.currentTimeMillis();
        int limit = Math.min(count - 1, curIdx + 3);
        for (int i = curIdx + 1; i <= limit; i++) {
            final int targetIdx = i;
            MediaItem mi = player.getMediaItemAt(i);
            String tid = mi.mediaId;
            if (tid.isEmpty()) continue;
            MediaItem.LocalConfiguration cfg = mi.localConfiguration;
            String uriStr = (cfg != null && cfg.uri != null) ? cfg.uri.toString() : "";
            if (!uriStr.startsWith("http")) continue;
            Long resolvedAt = itemResolvedAtMs.get(tid);
            long uriExpiresAtMs = -1L;
            if (mi.localConfiguration != null && mi.localConfiguration.uri != null) {
                try {
                    String expParam = mi.localConfiguration.uri.getQueryParameter("Expires");
                    if (expParam != null && !expParam.isEmpty()) {
                        uriExpiresAtMs = Long.parseLong(expParam) * 1000L;
                    }
                } catch (Exception ignored) {
                }
            }
            if (resolvedAt == null) {
                itemResolvedAtMs.put(tid, now);
                resolvedAt = now;
            }
            boolean nearParamExpiry = uriExpiresAtMs > 0L && now >= (uriExpiresAtMs - 120_000L);
            boolean ageExpired = (now - resolvedAt) >= URL_REFRESH_AGE_MS;
            if (!nearParamExpiry && !ageExpired) continue;
            if (refreshInFlightIds.putIfAbsent(tid, Boolean.TRUE) != null) continue;

            final String titleStr = mi.mediaMetadata.title != null ? mi.mediaMetadata.title.toString() : "";
            final String artistStr = mi.mediaMetadata.artist != null ? mi.mediaMetadata.artist.toString() : "";
            final String albumStr = mi.mediaMetadata.albumTitle != null ? mi.mediaMetadata.albumTitle.toString() : "";
            final String artStr = mi.mediaMetadata.artworkUri != null ? mi.mediaMetadata.artworkUri.toString() : "";

            resolveExecutor.execute(() -> {
                try {
                    MediaItem fresh = resolveTrackDirect(new PendingTrackInfo(tid, titleStr, artistStr, albumStr, artStr));
                    if (fresh == null) return;
                    mainHandler.post(() -> {
                        if (player == null) return;
                        int curCount = player.getMediaItemCount();
                        int nowCurIdx = player.getCurrentMediaItemIndex();
                        int checkIdx = Math.min(targetIdx, curCount - 1);
                        if (checkIdx > nowCurIdx && checkIdx < curCount && tid.equals(player.getMediaItemAt(checkIdx).mediaId)) {
                            player.replaceMediaItem(checkIdx, fresh);
                        } else {
                            for (int k = nowCurIdx + 1; k < curCount; k++) {
                                if (tid.equals(player.getMediaItemAt(k).mediaId)) {
                                    player.replaceMediaItem(k, fresh);
                                    break;
                                }
                            }
                        }
                    });
                } finally {
                    refreshInFlightIds.remove(tid);
                }
            });
        }
    }

    private void triggerDeepQueueTopUpIfNeeded() {
        mainHandler.removeCallbacks(topUpRetryRunnable);
        if (topUpInFlight || player == null) return;
        mainHandler.post(() -> {
            if (topUpInFlight || player == null) return;
            int count = player.getMediaItemCount();
            int curIdx = Math.max(0, player.getCurrentMediaItemIndex());
            int remainingAhead = (count - 1) - curIdx;
            if (count == 0 || remainingAhead >= DEEP_QUEUE_MIN_AHEAD) return;

            int needed = Math.min(5, DEEP_QUEUE_TARGET_AHEAD - remainingAhead);
            List<PendingTrackInfo> batch = new ArrayList<>();
            Set<String> alreadyInQueue = new HashSet<>();
            for (int i = 0; i < count; i++) {
                String id = player.getMediaItemAt(i).mediaId;
                if (!id.isEmpty()) {
                    alreadyInQueue.add(id);
                    playedOrQueuedHistoryIds.add(id);
                }
            }

            for (PendingTrackInfo info : pendingTracks) {
                if (batch.size() >= needed) break;
                if (!alreadyInQueue.contains(info.trackId) && !failedResolveIds.contains(info.trackId)) {
                    alreadyInQueue.add(info.trackId);
                    batch.add(info);
                }
            }

            final MediaItem seedItem = player.getMediaItemAt(count - 1);
            final String seedTrackId = seedItem.mediaId;
            final String seedTitle = seedItem.mediaMetadata.title != null ? seedItem.mediaMetadata.title.toString() : "";
            final String seedArtist = seedItem.mediaMetadata.artist != null ? seedItem.mediaMetadata.artist.toString() : "";
            final String seedAlbum = seedItem.mediaMetadata.albumTitle != null ? seedItem.mediaMetadata.albumTitle.toString() : "";

            if (batch.isEmpty() && (seedTrackId == null || seedTrackId.isEmpty())) return;

            topUpInFlight = true;
            resolveExecutor.execute(() -> {
                List<MediaItem> resolvedItems = new ArrayList<>();
                List<String> resolvedIds = new ArrayList<>();
                boolean hadResolveAttempt = false;
                try {
                    if (!batch.isEmpty()) {
                        hadResolveAttempt = true;
                        for (PendingTrackInfo info : batch) {
                            MediaItem mi = resolveTrackDirect(info);
                            if (mi != null) {
                                resolvedItems.add(mi);
                                resolvedIds.add(info.trackId);
                            } else {
                                failedResolveIds.add(info.trackId);
                            }
                        }
                    }

                    // Whenever queued tracks + resolved items still leave us shallow, replenish natively via Recommendations -> Suggestions -> Popular
                    if (resolvedItems.size() < needed && seedTrackId != null && !seedTrackId.isEmpty()) {
                        hadResolveAttempt = true;
                        List<MediaItem> directRecs = fetchRecommendationsDirect(seedTrackId, seedTitle, seedArtist, seedAlbum, alreadyInQueue);
                        for (MediaItem recItem : directRecs) {
                            if (resolvedItems.size() >= needed + 3) break;
                            if (!alreadyInQueue.contains(recItem.mediaId)) {
                                alreadyInQueue.add(recItem.mediaId);
                                resolvedItems.add(recItem);
                                resolvedIds.add(recItem.mediaId);
                            }
                        }

                        if (resolvedItems.isEmpty() && (strictArtistScope == null || strictArtistScope.isEmpty())) {
                            List<PendingTrackInfo> suggestions = fetchSuggestionsDirect(seedTrackId, 12);
                            for (PendingTrackInfo s : suggestions) {
                                if (!alreadyInQueue.contains(s.trackId) && !playedOrQueuedHistoryIds.contains(s.trackId)) {
                                    alreadyInQueue.add(s.trackId);
                                    pendingTracks.add(s);
                                }
                            }
                            if (pendingTracks.isEmpty()) {
                                List<PendingTrackInfo> popular = fetchPopularFallbackDirect(15);
                                for (PendingTrackInfo p : popular) {
                                    if (!alreadyInQueue.contains(p.trackId) && !playedOrQueuedHistoryIds.contains(p.trackId)) {
                                        alreadyInQueue.add(p.trackId);
                                        pendingTracks.add(p);
                                    }
                                }
                            }
                            int resolvedFallbacks = 0;
                            for (int i = 0; i < pendingTracks.size() && resolvedFallbacks < needed; i++) {
                                PendingTrackInfo info = pendingTracks.get(i);
                                if (alreadyInQueue.contains(info.trackId) || failedResolveIds.contains(info.trackId)) {
                                    continue;
                                }
                                alreadyInQueue.add(info.trackId);
                                MediaItem mi = resolveTrackDirect(info);
                                if (mi != null) {
                                    resolvedItems.add(mi);
                                    resolvedIds.add(info.trackId);
                                    resolvedFallbacks++;
                                } else {
                                    failedResolveIds.add(info.trackId);
                                }
                            }
                        }
                    }
                } finally {
                    final boolean retryIfEmpty = hadResolveAttempt && resolvedItems.isEmpty();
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
                                    playedOrQueuedHistoryIds.add(item.mediaId);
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
                            // Continue topping up cleanly until >= 10 ahead
                            int newRemaining = (player.getMediaItemCount() - 1) - Math.max(0, player.getCurrentMediaItemIndex());
                            if (newRemaining < DEEP_QUEUE_MIN_AHEAD) {
                                triggerDeepQueueTopUpIfNeeded();
                            }
                        } else if (retryIfEmpty && player != null && !userExplicitPause) {
                            mainHandler.postDelayed(topUpRetryRunnable, 8_000L);
                        }
                    });
                }
            });
        });
    }

    @Nullable
    private MediaItem resolveTrackDirect(PendingTrackInfo info) {
        return resolveTrackDirect(info, false);
    }

    @Nullable
    private MediaItem resolveTrackDirect(PendingTrackInfo info, boolean forceFresh) {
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

            String endpoint = apiBaseUrl + "/api/music/resolve?id=" + URLEncoder.encode(info.trackId, "UTF-8")
                    + (forceFresh ? "&force=1" : "");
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

            itemResolvedAtMs.put(info.trackId, System.currentTimeMillis());
            return buildEnrichedMediaItem(info.trackId, audioUrl, title, artist, album, artwork);
        } catch (Throwable ignored) {
            return null;
        }
    }

    private List<MediaItem> fetchRecommendationsDirect(
            String seedTrackId,
            String seedTitle,
            String seedArtist,
            String seedAlbum,
            Set<String> alreadyInQueue) {
        List<MediaItem> out = new ArrayList<>();
        try {
            JSONObject req = new JSONObject();
            req.put("trackId", seedTrackId);
            req.put("title", seedTitle);
            req.put("artist", seedArtist);
            req.put("album", seedAlbum);
            req.put("localHour", java.util.Calendar.getInstance().get(java.util.Calendar.HOUR_OF_DAY));
            req.put("limit", 14);
            JSONArray recentArr = new JSONArray();
            int count = 0;
            for (String histId : playedOrQueuedHistoryIds) {
                recentArr.put(histId);
                if (++count >= 40) break;
            }
            req.put("recentIds", recentArr);
            if (!preferredLanguages.isEmpty()) {
                req.put("preferredLanguages", new JSONArray(preferredLanguages));
            }
            if (!preferredMoods.isEmpty()) {
                req.put("preferredMoods", new JSONArray(preferredMoods));
            }
            if (!followedArtists.isEmpty()) {
                req.put("followedArtists", new JSONArray(followedArtists));
            }
            String activeStrictArtist = strictArtistScope;
            if (activeStrictArtist != null && !activeStrictArtist.isEmpty()) {
                req.put("strictArtist", activeStrictArtist);
            }

            String endpoint = apiBaseUrl + "/api/music/recommendations";
            String body = httpPostJson(endpoint, req.toString());
            if (body == null || body.isEmpty()) return out;
            JSONObject root = new JSONObject(body);
            JSONArray tracks = root.optJSONArray("tracks");
            if (tracks == null) return out;
            for (int i = 0; i < tracks.length(); i++) {
                JSONObject o = tracks.optJSONObject(i);
                if (o == null) continue;
                String id = o.optString("track_id", o.optString("id", ""));
                if (id.isEmpty() || alreadyInQueue.contains(id) || failedResolveIds.contains(id)) continue;
                String title = o.optString("title", "Travel Moods");
                String artist = o.optString("artist", "Travel Moods");
                String album = o.optString("album", "Travel Moods");
                String artwork = o.optString("coverUrl", "");
                String directUrl = o.optString("rawAudioUrl", "");
                if (directUrl.isEmpty()) directUrl = o.optString("audioUrl", "");
                if (directUrl.startsWith("http")) {
                    itemResolvedAtMs.put(id, System.currentTimeMillis());
                    out.add(buildEnrichedMediaItem(id, directUrl, title, artist, album, artwork));
                } else {
                    MediaItem resolved = resolveTrackDirect(new PendingTrackInfo(id, title, artist, album, artwork));
                    if (resolved != null) out.add(resolved);
                }
            }
        } catch (Throwable ignored) {
        }
        return out;
    }

    private List<PendingTrackInfo> fetchPopularFallbackDirect(int limit) {
        List<PendingTrackInfo> out = new ArrayList<>();
        try {
            String primaryLang = preferredLanguages.isEmpty() ? "hindi" : preferredLanguages.get(0);
            String endpoint = apiBaseUrl + "/api/music/tracks?tag=trending&limit=" + limit
                    + "&language=" + URLEncoder.encode(primaryLang, "UTF-8");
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

    private static final String CUSTOM_API_PREFIX = "https://travelmoods.sbs/api/";
    private static final String PAGES_API_FALLBACK_PREFIX = "https://travel-moods.pages.dev/api/";

    @Nullable
    private String httpGet(String urlStr) {
        return executeJsonHttp("GET", urlStr, null);
    }

    @Nullable
    private String httpPostJson(String urlStr, String jsonBody) {
        return executeJsonHttp("POST", urlStr, jsonBody);
    }

    @Nullable
    private String executeJsonHttp(String method, String urlStr, @Nullable String jsonBody) {
        String primary = executeJsonHttpOnce(method, urlStr, jsonBody);
        if (isValidJsonPayload(primary)) {
            return primary;
        }
        if (urlStr != null && urlStr.startsWith(CUSTOM_API_PREFIX)) {
            String fallbackUrl = PAGES_API_FALLBACK_PREFIX + urlStr.substring(CUSTOM_API_PREFIX.length());
            String fallback = executeJsonHttpOnce(method, fallbackUrl, jsonBody);
            if (isValidJsonPayload(fallback)) {
                return fallback;
            }
        }
        return null;
    }

    private static boolean isValidJsonPayload(@Nullable String body) {
        if (body == null) return false;
        String trimmed = body.trim();
        return trimmed.startsWith("{") || trimmed.startsWith("[");
    }

    @Nullable
    private String executeJsonHttpOnce(String method, String urlStr, @Nullable String jsonBody) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod(method);
            boolean isPost = "POST".equals(method) && jsonBody != null;
            conn.setConnectTimeout(isPost ? 7000 : 6000);
            conn.setReadTimeout(isPost ? 10000 : 8000);
            conn.setRequestProperty("Accept", "application/json");
            if (isPost) {
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                byte[] payload = jsonBody.getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payload);
                    os.flush();
                }
            }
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
                if (active) {
                    // Always renew timeout window while actively playing so 4-5h+ sessions never lapse
                    wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
                } else if (wakeLock.isHeld()) {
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
                    Log.i(TAG, "wifi lock acquired (WIFI_MODE_FULL_HIGH_PERF)");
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
        boolean hasActivePlayback = p != null
                && p.getMediaItemCount() > 0
                && (p.getPlayWhenReady() || !userExplicitPause);
        if (!hasActivePlayback) {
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

    @OptIn(markerClass = UnstableApi.class)
    @Override
    public void onDestroy() {
        instance = null;
        eventListener = null;
        mainHandler.removeCallbacks(topUpRetryRunnable);
        mainHandler.removeCallbacks(deferredNetworkRetryRunnable);
        mainHandler.removeCallbacks(clearScrubModeRunnable);
        mainHandler.removeCallbacks(crossfadeTickRunnable);
        mainHandler.removeCallbacks(focusRampRunnable);
        mainHandler.removeCallbacks(resumeAfterGainRunnable);
        mainHandler.removeCallbacks(resumeAfterCallIdleRunnable);
        crossfadeTickerScheduled = false;
        focusRampScheduled = false;
        releaseAudioEffects();
        updateLocks(false);
        abandonAudioFocus();
        if (becomingNoisyReceiver != null) {
            try {
                unregisterReceiver(becomingNoisyReceiver);
            } catch (Throwable ignored) {
            }
            becomingNoisyReceiver = null;
        }
        if (audioManager != null && audioDeviceCallback != null) {
            try {
                audioManager.unregisterAudioDeviceCallback(audioDeviceCallback);
            } catch (Throwable ignored) {
            }
        }
        if (audioManager != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S && audioModeChangedListenerObj != null) {
            try {
                audioManager.removeOnModeChangedListener((AudioManager.OnModeChangedListener) audioModeChangedListenerObj);
            } catch (Throwable ignored) {
            }
            audioModeChangedListenerObj = null;
        }
        if (telephonyManager != null && telephonyCallbackObj != null) {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    telephonyManager.unregisterTelephonyCallback((TelephonyCallback) telephonyCallbackObj);
                } else {
                    @SuppressWarnings("deprecation")
                    PhoneStateListener legacy = (PhoneStateListener) telephonyCallbackObj;
                    @SuppressWarnings("deprecation")
                    int none = PhoneStateListener.LISTEN_NONE;
                    telephonyManager.listen(legacy, none);
                }
            } catch (Throwable ignored) {
            }
            telephonyCallbackObj = null;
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
        if (exoPlaybackThread != null) {
            try {
                exoPlaybackThread.quitSafely();
            } catch (Throwable ignored) {
            }
            exoPlaybackThread = null;
        }
        if (mediaCache != null) {
            try {
                mediaCache.release();
            } catch (Throwable ignored) {
            }
            mediaCache = null;
        }
        super.onDestroy();
    }
}
