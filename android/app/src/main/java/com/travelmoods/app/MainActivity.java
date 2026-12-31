package com.travelmoods.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.pm.PackageManager;
import android.content.res.Resources;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import com.getcapacitor.BridgeWebChromeClient;
import androidx.activity.EdgeToEdge;
import androidx.activity.SystemBarStyle;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

public class MainActivity extends BridgeActivity {
    private String lastNativeSafeTop = "";
    private String lastNativeSafeBottom = "";
    private boolean wasStoppedInBackground = false;
    private boolean wasWebViewPaused = false;
    private long visualStateSeq = 1L;
    private PermissionRequest pendingMicRequest = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeQueuePlugin.class);
        registerPlugin(AppUpdatePlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(
                this,
                SystemBarStyle.dark(Color.TRANSPARENT),
                SystemBarStyle.dark(Color.TRANSPARENT)
        );
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        getWindow().setBackgroundDrawable(new ColorDrawable(Color.BLACK));

        // Serve static app assets locally under https://travelmoods.sbs, while letting /api/* hit live network
        if (getBridge() != null) {
            if (getBridge().getWebView() != null) {
                WebView webView = getBridge().getWebView();
                webView.setBackgroundColor(Color.BLACK);
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
                }
                webView.addOnLayoutChangeListener((v, left, top, right, bottom, oldLeft, oldTop, oldRight, oldBottom) ->
                        pushNativeSafeAreaInsets(false));
                webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                    @Override
                    public void onPermissionRequest(final PermissionRequest request) {
                        if (request == null) return;
                        boolean wantsAudio = false;
                        String[] resources = request.getResources();
                        if (resources != null) {
                            for (String res : resources) {
                                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(res)) {
                                    wantsAudio = true;
                                    break;
                                }
                            }
                        }
                        if (!wantsAudio) {
                            super.onPermissionRequest(request);
                            return;
                        }
                        runOnUiThread(() -> {
                            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                    == PackageManager.PERMISSION_GRANTED) {
                                request.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                            } else {
                                if (pendingMicRequest != null) {
                                    pendingMicRequest.deny();
                                }
                                pendingMicRequest = request;
                                ActivityCompat.requestPermissions(
                                        MainActivity.this,
                                        new String[]{Manifest.permission.RECORD_AUDIO},
                                        1002
                                );
                            }
                        });
                    }
                });
            }
            getBridge().setWebViewClient(new BridgeWebViewClient(getBridge()) {
                @Override
                public void onPageCommitVisible(WebView view, String url) {
                    super.onPageCommitVisible(view, url);
                    pushNativeSafeAreaInsets(true);
                }

                @Override
                public void onPageFinished(WebView view, String url) {
                    super.onPageFinished(view, url);
                    pushNativeSafeAreaInsets(true);
                }

                @Override
                public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                    if (request != null && request.getUrl() != null) {
                        String path = request.getUrl().getPath();
                        if (path != null && path.startsWith("/api/")) {
                            return null;
                        }
                    }
                    return super.shouldInterceptRequest(view, request);
                }

                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        boolean didCrash = detail != null && detail.didCrash();
                        Log.w("TravelMoodsWebView", "WebView renderer gone (didCrash=" + didCrash + "); recreating Activity");
                    }
                    if (!isFinishing() && !isDestroyed()) {
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                recreate();
                            }
                        });
                    }
                    // Always consume renderer termination so Android does not kill the host/audio process
                    return true;
                }
            });
        }

        List<String> needed = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_PHONE_STATE)
                != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.READ_PHONE_STATE);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                && ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT)
                != PackageManager.PERMISSION_GRANTED) {
            needed.add(Manifest.permission.BLUETOOTH_CONNECT);
        }
        if (!needed.isEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), 1001);
        }
    }

    @Override
    public void onPause() {
        super.onPause();
        // Pause WebView animations/timers cleanly on minimize/back without touching AudioManager focus (NativeQueueService owns focus)
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().onPause();
            wasWebViewPaused = true;
        }
    }

    @Override
    public void onStop() {
        super.onStop();
        wasStoppedInBackground = true;
    }

    @Override
    public void onResume() {
        super.onResume();
        NativeQueueService.refreshCallObservers();
        NativeQueuePlugin.refreshAudioOutputNow();
        final boolean isWarmResume = wasStoppedInBackground;
        wasStoppedInBackground = false;
        if (getBridge() != null && getBridge().getWebView() != null) {
            final WebView webView = getBridge().getWebView();
            if (wasWebViewPaused) {
                wasWebViewPaused = false;
                webView.onResume();
            }
            if (isWarmResume) {
                triggerWarmResumeRepaint(webView);
            }
        }
        pushNativeSafeAreaInsets(!isWarmResume);
    }

    private void triggerWarmResumeRepaint(final WebView webView) {
        if (webView == null) {
            return;
        }
        webView.postInvalidateOnAnimation();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            final long reqId = visualStateSeq++;
            webView.postVisualStateCallback(reqId, new WebView.VisualStateCallback() {
                @Override
                public void onComplete(long callbackRequestId) {
                    if (!isFinishing() && !isDestroyed()) {
                        webView.postInvalidateOnAnimation();
                    }
                }
            });
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            pushNativeSafeAreaInsets(false);
        }
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, @NonNull String[] permissions, @NonNull int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 1002 && pendingMicRequest != null) {
            final PermissionRequest req = pendingMicRequest;
            pendingMicRequest = null;
            boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            runOnUiThread(() -> {
                if (granted) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    req.deny();
                }
            });
        }
        NativeQueueService.refreshCallObservers();
        NativeQueuePlugin.refreshAudioOutputNow();
    }

    private void pushNativeSafeAreaInsets(boolean force) {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        final WebView webView = getBridge().getWebView();
        float density = getResources().getDisplayMetrics().density;
        if (density <= 0f) {
            density = 1f;
        }
        int topPx = 0;
        int bottomPx = 0;
        WindowInsetsCompat rootInsets = ViewCompat.getRootWindowInsets(webView);
        if (rootInsets == null) {
            rootInsets = ViewCompat.getRootWindowInsets(getWindow().getDecorView());
        }
        if (rootInsets != null) {
            Insets topInsets = rootInsets.getInsets(
                    WindowInsetsCompat.Type.statusBars() | WindowInsetsCompat.Type.displayCutout()
            );
            Insets bottomInsets = rootInsets.getInsets(
                    WindowInsetsCompat.Type.navigationBars() | WindowInsetsCompat.Type.displayCutout()
            );
            topPx = Math.max(0, topInsets.top);
            bottomPx = Math.max(0, bottomInsets.bottom);
        } else {
            bottomPx = readSystemDimenPx("navigation_bar_height");
        }
        if (topPx == 0) {
            topPx = readSystemDimenPx("status_bar_height");
        }
        final String topCss = String.format(Locale.US, "%.2fpx", topPx / density);
        final String bottomCss = String.format(Locale.US, "%.2fpx", bottomPx / density);
        if (!force && topCss.equals(lastNativeSafeTop) && bottomCss.equals(lastNativeSafeBottom)) {
            return;
        }
        lastNativeSafeTop = topCss;
        lastNativeSafeBottom = bottomCss;
        final String js = "document.documentElement.dataset.nativeAndroid='1';"
                + "document.documentElement.style.setProperty('--tm-native-safe-top','" + topCss + "');"
                + "document.documentElement.style.setProperty('--tm-native-safe-bottom','" + bottomCss + "');";
        webView.post(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @SuppressLint("DiscouragedApi")
    private int readSystemDimenPx(String name) {
        Resources res = getResources();
        int resId = res.getIdentifier(name, "dimen", "android");
        return resId > 0 ? res.getDimensionPixelSize(resId) : 0;
    }
}
