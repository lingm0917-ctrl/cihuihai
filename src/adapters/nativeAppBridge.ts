import { Capacitor } from "@capacitor/core";
import { App as CapApp } from "@capacitor/app";
import { StatusBar, Style } from "@capacitor/status-bar";
import { SplashScreen } from "@capacitor/splash-screen";

export interface BackNavigationCallbacks {
  hasActiveEpisode: () => boolean;
  exitStage: () => void;
  getActiveTab: () => string;
  goHomeTab: () => void;
}

/**
 * Sync native Android/iOS status bar text & background colors with Daylight Paper / Dark Mode.
 * No-op on standard web browsers.
 */
export function syncNativeStatusBar(isDark: boolean): void {
  if (!Capacitor.isNativePlatform()) return;
  void StatusBar.setOverlaysWebView({ overlay: false }).catch(() => {});
  void StatusBar.setStyle({ style: isDark ? Style.Dark : Style.Light }).catch(() => {});
  void StatusBar.setBackgroundColor({ color: isDark ? "#141416" : "#F5F5F7" }).catch(() => {});
}

/**
 * Wire Android hardware/gesture back button and splash screen dismissal cleanly.
 * Returns a cleanup callback for React useEffect.
 */
export function initNativeAppBridge(callbacks: BackNavigationCallbacks): () => void {
  if (!Capacitor.isNativePlatform()) {
    return () => {};
  }

  void SplashScreen.hide().catch(() => {});

  const listenerPromise = CapApp.addListener("backButton", () => {
    // 1. Close any open modal / lightbox / quick-gloss sheet first
    const closeBtn = document.querySelector<HTMLButtonElement>(
      'button[aria-label="关闭图解大图"], button[aria-label="关闭简明注释"], button[aria-label="关闭"]'
    );
    if (closeBtn) {
      closeBtn.click();
      return;
    }

    // 2. Exit active stage episode back to home map
    if (callbacks.hasActiveEpisode()) {
      callbacks.exitStage();
      return;
    }

    // 3. Return to primary Map tab before minimizing the app
    if (callbacks.getActiveTab() !== "map") {
      callbacks.goHomeTab();
      return;
    }

    // 4. Minimize gracefully on Home tab (standard Android UX)
    void CapApp.minimizeApp().catch(() => {
      void CapApp.exitApp().catch(() => {});
    });
  });

  return () => {
    void listenerPromise.then((handle) => handle.remove()).catch(() => {});
  };
}
