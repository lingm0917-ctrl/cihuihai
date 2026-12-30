package xyz.lifemuseum.cihuihai;

import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {
    private static final String PREFS_NAME = "cihuihai_native_prefs";
    private static final String KEY_LAST_VERSION_CODE = "last_version_code";

    private static void deleteRecursive(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        //noinspection ResultOfMethodCallIgnored
        target.delete();
    }

    /**
     * Purge any stale WebView Service Worker cache directory when upgrading versions,
     * preserving LocalStorage / IndexedDB user progress and auth tokens untouched.
     * Returns true ONLY when the app versionCode changed (upgrade / fresh install).
     */
    private boolean purgeStaleServiceWorkerOnUpgrade() {
        try {
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            int lastCode = prefs.getInt(KEY_LAST_VERSION_CODE, -1);
            @SuppressWarnings("deprecation")
            int currentCode = getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
            if (lastCode != currentCode) {
                File dataDir = getApplicationContext().getDataDir();
                File webViewDir = new File(dataDir, "app_webview");
                deleteRecursive(new File(webViewDir, "Default/Service Worker"));
                deleteRecursive(new File(webViewDir, "Service Worker"));
                prefs.edit().putInt(KEY_LAST_VERSION_CODE, currentCode).apply();
                return true;
            }
        } catch (Throwable ignored) {
            // Non-fatal: JS sw.js kill-switch remains as second safety net
        }
        return false;
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        boolean upgraded = purgeStaleServiceWorkerOnUpgrade();
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.setStatusBarColor(Color.parseColor("#F2F2F7"));
        window.setNavigationBarColor(Color.parseColor("#F2F2F7"));
        WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(true);
            controller.setAppearanceLightNavigationBars(true);
        }

        // Guarantee WebView never overlaps system status bar or bottom gesture bar on Android 15/16
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#F2F2F7"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars());
                Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(sys.bottom, ime.bottom);
                v.setPadding(sys.left, sys.top, sys.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            if (upgraded) {
                this.bridge.getWebView().clearCache(true);
            }
            WebSettings settings = this.bridge.getWebView().getSettings();
            settings.setMediaPlaybackRequiresUserGesture(false);
            settings.setDomStorageEnabled(true);
            settings.setDatabaseEnabled(true);
        }
    }
}
