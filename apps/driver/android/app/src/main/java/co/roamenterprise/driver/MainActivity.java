package co.roamenterprise.driver;

import android.content.SharedPreferences;
import android.os.Bundle;
import android.view.View;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Locale;

/**
 * Survive WebView renderer kills on low-RAM OEMs (TECNO/HiOS).
 * Without a listener, Capacitor returns false from onRenderProcessGone and Android kills the app.
 */
public class MainActivity extends BridgeActivity {
    private static final String PREFS_GROUP = "CapacitorStorage";
    private static final String RENDER_GONE_KEY = "webview_render_process_gone";
    private static final long CRASH_WINDOW_MS = 60_000L;
    private static final int MAX_CRASHES_IN_WINDOW = 3;

    // Static so recreate() does not reset the give-up-after-3 guard.
    private static int renderCrashes = 0;
    private static long firstCrashAt = 0;

    /** Room for the status bar and the phone's own buttons, in page pixels. */
    private float safeTop = 0;
    private float safeBottom = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if (getBridge() == null) {
            return;
        }
        watchSystemBars();
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageLoaded(WebView view) {
                sendSystemBars();
            }

            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                long now = System.currentTimeMillis();
                if (now - firstCrashAt > CRASH_WINDOW_MS) {
                    firstCrashAt = now;
                    renderCrashes = 0;
                }
                renderCrashes++;

                boolean didCrash = detail != null && detail.didCrash();
                SharedPreferences prefs = getSharedPreferences(PREFS_GROUP, MODE_PRIVATE);
                prefs.edit().putString(RENDER_GONE_KEY, didCrash ? "crash" : "kill").apply();

                if (renderCrashes > MAX_CRASHES_IN_WINDOW) {
                    // Give up so Play vitals still records a hard failure.
                    return false;
                }

                recreate();
                return true;
            }
        });
    }

    /**
     * The page is drawn behind the system bars (Android 15+), and older web views tell the page the
     * bars are 0 high. Send the real sizes so the app's top bar and bottom buttons keep clear of them.
     */
    private void watchSystemBars() {
        View content = findViewById(android.R.id.content);
        if (content == null) {
            return;
        }
        ViewCompat.setOnApplyWindowInsetsListener(content, (v, windowInsets) -> {
            Insets bars = windowInsets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            float density = getResources().getDisplayMetrics().density;
            safeTop = bars.top / density;
            safeBottom = bars.bottom / density;
            sendSystemBars();
            return ViewCompat.onApplyWindowInsets(v, windowInsets);
        });
        ViewCompat.requestApplyInsets(content);
    }

    private void sendSystemBars() {
        if (getBridge() == null || getBridge().getWebView() == null) {
            return;
        }
        String js = String.format(
            Locale.US,
            "document.documentElement.style.setProperty('--android-safe-t','%.1fpx');" +
            "document.documentElement.style.setProperty('--android-safe-b','%.1fpx');",
            safeTop,
            safeBottom
        );
        getBridge().getWebView().post(() -> {
            if (getBridge() != null && getBridge().getWebView() != null) {
                getBridge().getWebView().evaluateJavascript(js, null);
            }
        });
    }
}
