import { useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  Loader2,
  LogOut,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Upload,
  Volume2
} from "lucide-react";
import { OpenAiCompatLlmProvider } from "../../adapters/openaiCompatLlm";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { AppearanceMode } from "../../domain/settings";
import { useAppStore } from "../../store/appStore";
import { GlassSegmentedControl, GlassSwitch } from "../glass/LiquidGlass";

const llmProvider = new OpenAiCompatLlmProvider();

const LLM_PRESETS = [
  {
    label: "阿里云百炼 (Qwen)",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus"
  },
  {
    label: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    model: "deepseek-chat"
  },
  {
    label: "Gemini (OpenAI 兼容)",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    model: "gemini-2.5-flash"
  }
];

/**
 * Streamlined Apple Settings screen:
 * Keeps Account + Appearance/Voice front-and-center, removes CSV importer,
 * and tucks BYOK / Backup neatly inside a default-collapsed Advanced disclosure.
 */
export function SettingsPage() {
  const {
    preferences,
    cloudOnline,
    cloudUser,
    syncing,
    lastSyncedAt,
    setAuthModalOpen,
    logoutCloud,
    syncWithCloud,
    updatePreferences,
    exportBackupJson,
    importBackupJson
  } = useAppStore();
  const audioState = useAudioState();

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [testState, setTestState] = useState<{
    status: "idle" | "loading" | "ok" | "err";
    msg?: string;
  }>({ status: "idle" });
  const [backupMsg, setBackupMsg] = useState<string | null>(null);

  const handleTestLlm = async () => {
    setTestState({ status: "loading" });
    const res = await llmProvider.testConnection(preferences.llm);
    if (res.ok) {
      setTestState({ status: "ok", msg: `连接成功 (${res.latencyMs}ms)` });
    } else {
      setTestState({ status: "err", msg: res.error });
    }
  };

  const handleExportBackup = async () => {
    const json = await exportBackupJson();
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `lexiquest-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg("已导出本地 JSON 进度备份。");
  };

  const handleImportBackupFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      await importBackupJson(text, "merge");
      setBackupMsg("备份合并导入成功！");
    } catch (err) {
      setBackupMsg(err instanceof Error ? err.message : "备份文件无效");
    }
  };

  const appearance: AppearanceMode = preferences.appearance ?? "light";

  return (
    <div className="space-y-4 px-4 pb-32 pt-6">
      <header>
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#86868B] dark:text-[#8E8E93]">
          SETTINGS
        </p>
        <h1 className="font-editorial mt-0.5 text-[26px] font-bold tracking-tight text-[#1D1D1F] dark:text-white">
          偏好设置
        </h1>
      </header>

      {/* 1. Cloud Account & Sync */}
      <section className="lg-paper rounded-[24px] p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-[#1D1D1F] dark:text-white">
            {cloudOnline ? (
              <Cloud className="h-4 w-4 text-[#34C759]" />
            ) : (
              <CloudOff className="h-4 w-4 text-[#86868B]" />
            )}
            多端云同步账号
          </h2>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
              cloudOnline
                ? "bg-[#34C759]/14 text-[#1B8A3A] dark:bg-[#30D158]/20 dark:text-[#63E686]"
                : "bg-black/[0.06] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#98989D]"
            }`}
          >
            {cloudOnline ? "云端在线" : "本地离线"}
          </span>
        </div>

        {cloudUser ? (
          <div className="mt-3 flex items-center justify-between rounded-2xl bg-black/[0.035] px-3.5 py-3 dark:bg-white/[0.06]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-sm font-semibold text-[#1D1D1F] dark:text-white">
                <span className="truncate">{cloudUser.username}</span>
                {cloudUser.role === "admin" && (
                  <span className="rounded-full bg-[#007AFF]/12 px-2 py-0.5 text-[10px] font-semibold text-[#0066CC] dark:bg-[#0A84FF]/22 dark:text-[#64B5FF]">
                    管理员
                  </span>
                )}
              </div>
              <div className="mt-0.5 text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                AI 编剧：{cloudUser.quota.unlimited ? "不限次数" : `今日 ${cloudUser.quota.dailyUsed}/${cloudUser.quota.dailyLimit}`}
                {lastSyncedAt && " · 已同步"}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                disabled={syncing}
                onClick={() => void syncWithCloud(false)}
                className="inline-flex h-8 items-center gap-1 rounded-full bg-white px-3 text-xs font-medium text-[#1D1D1F] shadow-sm transition hover:bg-black/[0.03] dark:bg-[#2C2C2E] dark:text-white"
              >
                <RefreshCw className={`h-3.5 w-3.5 text-[#007AFF] ${syncing ? "animate-spin" : ""}`} />
                同步
              </button>
              <button
                type="button"
                onClick={() => void logoutCloud()}
                aria-label="退出登录"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-black/[0.05] text-[#6E6E73] transition hover:text-[#FF3B30] dark:bg-white/[0.09] dark:text-[#AEAEB2]"
              >
                <LogOut className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <p className="text-xs leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
              登录后同步 22 章 FSRS 曲线与新词入库，并可在首页与剧场结尾一键 AI 续写新幕。
            </p>
            <button
              type="button"
              disabled={!cloudOnline}
              onClick={() => setAuthModalOpen(true)}
              className="lg-btn-primary mt-3 h-11 w-full rounded-full text-xs font-semibold disabled:opacity-40"
            >
              {cloudOnline ? "登录 / 注册云端同步账号" : "未连接后端服务"}
            </button>
          </div>
        )}
      </section>

      {/* 2. Appearance, Reading & Cloud Neural Voice */}
      <section className="lg-paper space-y-4 rounded-[24px] p-4">
        <div className="flex items-center justify-between">
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-[#1D1D1F] dark:text-white">
            <Volume2 className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
            外观、阅读与云端真人语音
          </h2>
          <span className="rounded-full bg-[#34C759]/14 px-2.5 py-0.5 text-[11px] font-medium text-[#1B8A3A] dark:bg-[#30D158]/20 dark:text-[#63E686]">
            {cloudOnline ? "神经语音在线" : "离线兜底"}
          </span>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">界面外观</span>
          <GlassSegmentedControl
            layoutId="pref-appearance"
            value={appearance}
            onChange={(val) => void updatePreferences({ appearance: val })}
            options={[
              { value: "light", label: "日间纸感" },
              { value: "dark", label: "静谧暗色" },
              { value: "system", label: "跟随系统" }
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] pt-3.5 dark:border-white/[0.07]">
          <span className="text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">默认剧本模式</span>
          <GlassSegmentedControl
            layoutId="pref-reading-mode"
            value={preferences.readingMode}
            onChange={(val) => void updatePreferences({ readingMode: val })}
            options={[
              { value: "bilingual_mixed", label: "中英混搭" },
              { value: "english_full", label: "全英文沉浸" }
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] pt-3.5 dark:border-white/[0.07]">
          <span className="text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">发音口音</span>
          <GlassSegmentedControl
            layoutId="pref-accent"
            value={preferences.accent}
            onChange={(val) => void updatePreferences({ accent: val })}
            options={[
              { value: "en-GB", label: "英音 UK" },
              { value: "en-US", label: "美音 US" }
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-black/[0.05] pt-3.5 dark:border-white/[0.07]">
          <span className="text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">神经音色</span>
          <GlassSegmentedControl
            layoutId="pref-voice-gender"
            value={preferences.voiceGender}
            onChange={(val) => void updatePreferences({ voiceGender: val })}
            options={[
              { value: "female", label: "女声" },
              { value: "male", label: "男声" }
            ]}
          />
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-black/[0.05] pt-3.5 dark:border-white/[0.07]">
          <span className="text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">
            推进剧情时自动朗读英文台词
          </span>
          <GlassSwitch
            checked={preferences.autoSpeakBeatOnAdvance}
            onChange={(v) => void updatePreferences({ autoSpeakBeatOnAdvance: v })}
            ariaLabel="推进剧情时自动朗读英文台词"
          />
        </div>

        <div className="border-t border-black/[0.05] pt-3.5 dark:border-white/[0.07]">
          <div className="flex items-center justify-between text-[13px] text-[#3A3A3C] dark:text-[#E5E5EA]">
            <span>朗读语速</span>
            <span className="font-mono text-xs font-semibold text-[#007AFF] dark:text-[#64B5FF]">
              {preferences.speechRate.toFixed(2)}x
            </span>
          </div>
          <input
            type="range"
            min={0.75}
            max={1.2}
            step={0.05}
            value={preferences.speechRate}
            onChange={(e) => void updatePreferences({ speechRate: Number(e.target.value) })}
            className="lg-slider mt-2.5 w-full"
          />
        </div>

        <button
          type="button"
          onClick={() =>
            speechSynthesizer.speakSentence(
              "Our heating fuel is rapidly depleting, and we must mitigate the risk.",
              preferences.accent,
              preferences.speechRate,
              undefined,
              preferences.voiceGender,
              "settings:audition"
            )
          }
          className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full bg-black/[0.05] text-xs font-semibold text-[#1D1D1F] transition hover:bg-black/[0.08] active:scale-[0.985] dark:bg-white/[0.09] dark:text-[#F5F5F7] dark:hover:bg-white/[0.14]"
        >
          {audioState.status === "loading" && audioState.activeKey === "settings:audition" ? (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#007AFF]" />
              正在加载云端语音...
            </>
          ) : audioState.status === "playing" && audioState.activeKey === "settings:audition" ? (
            <>
              <Volume2 className="h-3.5 w-3.5 animate-pulse text-[#007AFF] dark:text-[#64B5FF]" />
              正在播报例句（点击停止）
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-[#007AFF] text-[#007AFF] dark:fill-[#64B5FF] dark:text-[#64B5FF]" />
              试听当前真人口音（{preferences.accent === "en-GB" ? "英音" : "美音"} ·{" "}
              {preferences.voiceGender === "female" ? "女声" : "男声"}）
            </>
          )}
        </button>
      </section>

      {/* 3. Collapsed Advanced Disclosure (BYOK + Offline Backup) */}
      <section className="lg-paper rounded-[24px] p-4">
        <button
          type="button"
          onClick={() => setShowAdvanced((v) => !v)}
          className="flex w-full items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="h-4 w-4 text-[#86868B]" />
            <div>
              <div className="text-[14px] font-semibold text-[#1D1D1F] dark:text-white">
                高级选项与数据备份
              </div>
              <div className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                自定义模型 Key（选填）与离线 JSON 进度备份
              </div>
            </div>
          </div>
          <ChevronDown
            className={`h-4 w-4 text-[#86868B] transition-transform ${
              showAdvanced ? "rotate-180" : ""
            }`}
          />
        </button>

        {showAdvanced && (
          <div className="mt-4 space-y-4 border-t border-black/[0.06] pt-4 dark:border-white/[0.08]">
            {/* Optional BYOK */}
            <div>
              <div className="mb-2 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                自定义个人 API Key（留空自动使用服务器默认百炼模型）
              </div>
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {LLM_PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      void updatePreferences({
                        llm: {
                          ...preferences.llm,
                          enabled: true,
                          providerLabel: p.label,
                          baseUrl: p.baseUrl,
                          model: p.model
                        }
                      })
                    }
                    className="h-7 rounded-full bg-black/[0.05] px-2.5 text-[11px] font-medium text-[#3A3A3C] transition hover:bg-black/[0.09] dark:bg-white/[0.09] dark:text-[#D1D1D6]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="space-y-2">
                <input
                  type="text"
                  value={preferences.llm.baseUrl}
                  onChange={(e) =>
                    void updatePreferences({ llm: { ...preferences.llm, baseUrl: e.target.value } })
                  }
                  placeholder="Base URL"
                  className="lg-input h-10 w-full rounded-2xl px-3.5 text-xs placeholder:text-[#86868B]"
                />
                <input
                  type="password"
                  value={preferences.llm.apiKey}
                  onChange={(e) =>
                    void updatePreferences({
                      llm: {
                        ...preferences.llm,
                        apiKey: e.target.value,
                        enabled: Boolean(e.target.value)
                      }
                    })
                  }
                  placeholder="API Key (留空走服务器百炼)"
                  className="lg-input h-10 w-full rounded-2xl px-3.5 text-xs placeholder:text-[#86868B]"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={preferences.llm.model}
                    onChange={(e) =>
                      void updatePreferences({ llm: { ...preferences.llm, model: e.target.value } })
                    }
                    placeholder="Model (如 qwen-plus)"
                    className="lg-input h-10 flex-1 rounded-2xl px-3.5 text-xs placeholder:text-[#86868B]"
                  />
                  <button
                    type="button"
                    onClick={() => void handleTestLlm()}
                    disabled={testState.status === "loading"}
                    className="h-10 shrink-0 rounded-2xl bg-black/[0.05] px-3.5 text-xs font-semibold text-[#1D1D1F] transition hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-white"
                  >
                    {testState.status === "loading" ? "测试中..." : "测试直连"}
                  </button>
                </div>
              </div>
              {testState.status === "ok" && (
                <p className="mt-2 flex items-center gap-1 text-xs text-[#1B8A3A] dark:text-[#63E686]">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {testState.msg}
                </p>
              )}
              {testState.status === "err" && (
                <p className="mt-2 flex items-start gap-1 text-xs text-[#D70015] dark:text-[#FF6961]">
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {testState.msg}
                </p>
              )}
            </div>

            {/* Backup & Restore */}
            <div className="border-t border-black/[0.06] pt-3.5 dark:border-white/[0.08]">
              <div className="mb-2.5 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                离线进度备份
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => void handleExportBackup()}
                  className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-black/[0.05] text-xs font-semibold text-[#1D1D1F] transition hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-white"
                >
                  <Download className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
                  导出备份
                </button>
                <label className="flex h-10 cursor-pointer items-center justify-center gap-1.5 rounded-full bg-black/[0.05] text-xs font-semibold text-[#1D1D1F] transition hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-white">
                  <Upload className="h-3.5 w-3.5 text-[#34C759]" />
                  导入合并
                  <input
                    type="file"
                    accept="application/json"
                    onChange={(e) => void handleImportBackupFile(e)}
                    className="hidden"
                  />
                </label>
              </div>
              {backupMsg && (
                <p className="mt-2 text-xs text-[#0066CC] dark:text-[#64B5FF]">{backupMsg}</p>
              )}
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
