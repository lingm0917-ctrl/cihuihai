import { Component, useEffect, type ErrorInfo, type ReactNode } from "react";
import { initNativeAppBridge, syncNativeStatusBar } from "./adapters/nativeAppBridge";
import { useAppStore } from "./store/appStore";
import { useSessionStore } from "./store/sessionStore";
import { AuthModal } from "./ui/components/AuthModal";
import { BottomNav } from "./ui/components/BottomNav";
import { BossReviewPage } from "./ui/pages/BossReviewPage";
import { LexiconPage } from "./ui/pages/LexiconPage";
import { MapPage } from "./ui/pages/MapPage";
import { SettingsPage } from "./ui/pages/SettingsPage";
import { StagePage } from "./ui/pages/StagePage";

class AppErrorBoundary extends Component<
  { children: ReactNode; onReset: () => void },
  { error: Error | null }
> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[LexiQuest ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <div className="flex min-h-dvh flex-col items-center justify-center px-6 text-center">
          <h2 className="text-base font-semibold text-[#FF3B30]">剧场渲染遇到了一点小问题</h2>
          <p className="mt-2 max-w-xs break-words font-mono text-xs text-[#6E6E73] dark:text-[#98989D]">
            {this.state.error.message}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              this.props.onReset();
            }}
            className="lg-btn-primary mt-5 rounded-full px-5 py-2.5 text-xs font-semibold"
          >
            返回副本首页
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const {
    initialized,
    activeTab,
    progressMap,
    preferences,
    authModalOpen,
    registrationMode,
    bootstrap,
    setActiveTab,
    setAuthModalOpen,
    loginCloud,
    registerCloud,
    syncWithCloud
  } = useAppStore();
  const activeEpisode = useSessionStore((s) => s.activeEpisode);
  const exitStage = useSessionStore((s) => s.exitStage);

  useEffect(() => {
    void bootstrap();
    const onOnline = () => void syncWithCloud(false);
    window.addEventListener("online", onOnline);
    const cleanupNative = initNativeAppBridge({
      hasActiveEpisode: () => Boolean(useSessionStore.getState().activeEpisode),
      exitStage: () => useSessionStore.getState().exitStage(),
      getActiveTab: () => useAppStore.getState().activeTab,
      goHomeTab: () => useAppStore.getState().setActiveTab("map")
    });
    return () => {
      window.removeEventListener("online", onOnline);
      cleanupNative();
    };
  }, [bootstrap, syncWithCloud]);

  // Apply Daylight Paper (default) or Quiet Charcoal Dark appearance cleanly
  useEffect(() => {
    const mode = preferences.appearance ?? "light";
    const mql = window.matchMedia?.("(prefers-color-scheme: dark)");

    const applyTheme = () => {
      const isDark = mode === "dark" || (mode === "system" && Boolean(mql?.matches));
      document.documentElement.classList.toggle("dark", isDark);
      const themeMeta = document.querySelector('meta[name="theme-color"]');
      if (themeMeta) {
        themeMeta.setAttribute("content", isDark ? "#141416" : "#F5F5F7");
      }
      syncNativeStatusBar(isDark);
    };

    applyTheme();
    if (mode === "system" && mql) {
      mql.addEventListener("change", applyTheme);
      return () => mql.removeEventListener("change", applyTheme);
    }
  }, [preferences.appearance]);

  const dueCount = Object.values(progressMap).filter(
    (p) =>
      p.status !== "new" &&
      (p.manualOverride === "hard" || p.status === "learning" || p.dueAt <= Date.now())
  ).length;

  return (
    <div className="min-h-dvh w-full bg-[#ECECEF] text-[#1D1D1F] transition-colors duration-200 dark:bg-[#0B0B0D] dark:text-[#F5F5F7]">
      {/* Mobile-first Apple studio shell centered gracefully on desktop screens */}
      <div className="relative mx-auto min-h-dvh w-full max-w-[460px] bg-[#F5F5F7] shadow-[0_24px_80px_rgba(0,0,0,0.08)] transition-colors duration-200 dark:bg-[#141416] dark:shadow-[0_24px_80px_rgba(0,0,0,0.6)] sm:border-x sm:border-black/[0.06] dark:sm:border-white/[0.07]">
        <AppErrorBoundary
          onReset={() => {
            exitStage();
            setActiveTab("map");
          }}
        >
          {!initialized ? (
            <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-[#6E6E73] dark:text-[#98989D]">
              <div className="h-7 w-7 animate-spin rounded-full border-2 border-[#007AFF] border-t-transparent" />
              <span className="text-xs tracking-wide">正在加载真经剧场...</span>
            </div>
          ) : activeEpisode ? (
            <StagePage />
          ) : (
            <>
              {activeTab === "map" && <MapPage />}
              {activeTab === "lexicon" && <LexiconPage />}
              {activeTab === "boss" && <BossReviewPage />}
              {activeTab === "settings" && <SettingsPage />}
              <BottomNav activeTab={activeTab} dueCount={dueCount} onSelect={setActiveTab} />
            </>
          )}
        </AppErrorBoundary>

        <AuthModal
          open={authModalOpen}
          registrationMode={registrationMode}
          onLogin={loginCloud}
          onRegister={registerCloud}
          onClose={() => setAuthModalOpen(false)}
        />
      </div>
    </div>
  );
}

export default App;
