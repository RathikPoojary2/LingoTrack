package com.lingotrack.app;

import android.os.Bundle;
import android.view.View;
import android.webkit.WebView;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;
import java.util.Locale;

public class MainActivity extends BridgeActivity {

    private int lastTopPx = 0;
    private int lastRightPx = 0;
    private int lastBottomPx = 0;
    private int lastLeftPx = 0;
    private int lastImePx = 0;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AudioPermissionsPlugin.class);
        registerPlugin(ExternalLinkPlugin.class);
        super.onCreate(savedInstanceState);

        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        View root = findViewById(android.R.id.content);
        if (root != null) {
            ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
                captureInsets(view, windowInsets);
                pushInsetsToWebView();
                return windowInsets;
            });
            ViewCompat.requestApplyInsets(root);
        }

        if (this.bridge != null) {
            this.bridge.addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView webView) {
                    syncInsetsFromRoot();
                }
            });
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        syncInsetsFromRoot();
    }

    private void syncInsetsFromRoot() {
        View root = findViewById(android.R.id.content);
        if (root == null) return;
        WindowInsetsCompat current = ViewCompat.getRootWindowInsets(root);
        if (current != null) {
            captureInsets(root, current);
            pushInsetsToWebView();
        }
        if (lastTopPx == 0) {
            ViewCompat.requestApplyInsets(root);
        }
    }

    private void captureInsets(View view, WindowInsetsCompat windowInsets) {
        Insets bars = windowInsets.getInsets(
            WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
        );
        Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

        lastTopPx = Math.max(0, bars.top);
        lastRightPx = Math.max(0, bars.right);
        lastLeftPx = Math.max(0, bars.left);
        lastImePx = Math.max(0, ime.bottom);
        lastBottomPx = lastImePx > bars.bottom ? 0 : Math.max(0, bars.bottom);

        // Keep edge-to-edge under system bars when keyboard is hidden, but shrink the WebView cleanly above the IME.
        int contentBottomPadding = lastImePx > bars.bottom ? lastImePx : 0;
        if (view.getPaddingBottom() != contentBottomPadding) {
            view.setPadding(0, 0, 0, contentBottomPadding);
        }
    }

    private void pushInsetsToWebView() {
        if (this.bridge == null) return;
        WebView webView = this.bridge.getWebView();
        if (webView == null) return;

        float density = Math.max(1f, getResources().getDisplayMetrics().density);
        float topDp = lastTopPx / density;
        float rightDp = lastRightPx / density;
        float bottomDp = lastBottomPx / density;
        float leftDp = lastLeftPx / density;
        float imeDp = lastImePx / density;
        boolean keyboardOpen = lastImePx > 0;

        String js = String.format(
            Locale.US,
            "(function(){var r=document.documentElement;if(!r)return;"
                + "r.style.setProperty('--cap-inset-top','%.1fpx');"
                + "r.style.setProperty('--cap-inset-right','%.1fpx');"
                + "r.style.setProperty('--cap-inset-bottom','%.1fpx');"
                + "r.style.setProperty('--cap-inset-left','%.1fpx');"
                + "r.style.setProperty('--cap-keyboard-height','%.1fpx');"
                + "r.classList.toggle('is-keyboard-open',%s);})();",
            topDp,
            rightDp,
            bottomDp,
            leftDp,
            imeDp,
            keyboardOpen ? "true" : "false"
        );
        webView.post(() -> webView.evaluateJavascript(js, null));
    }
}
