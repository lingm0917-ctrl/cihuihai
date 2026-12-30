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
 * Authentic Apple HIG Inset Grouped Settings Screen:
 * Large Title 34px + clean section headers above 22px elevated cards + 0.5px hairline rows.
 */
export function SettingsPage() {
  const {
    preferences,
    cloudOnline,
    cloudUser,
    syncing,
    lastSyncedAt,
    bootstrap,
    setAuthModalOpen,
    logoutCloud,
    syncWithCloud,
    updatePreferences,
    exportBackupJson,
    importBackupJson
  } = useAppStore();
  const audioState = useAudioState();
  const [reconnecting, setReconnecting] = useState(false);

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
    <div className="space-y-6 px-5 pb-32 pt-5">
      {/* Apple Large Title */}
      <header>
        <h1 className="ios-large-title text-black dark:text-white">设置</h1>
      </header>

      {/* Group 1: Cloud Account & Sync (Apple ID Header Card Style) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1 text-[13px]">
          <span className="font-medium text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
            云端同步账号
          </span>
          <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
            <span
              className={`h-[7px] w-[7px] rounded-full ${
                cloudOnline ? "bg-[#34C759] dark:bg-[#30D158]" : "bg-[rgba(60,60,67,0.3)]"
              }`}
            />
            {cloudOnline ? "云端在线" : "本地离线"}
          </span>
        </div>

        <div className="lg-paper rounded-[22px] p-4">
          {cloudUser ? (
            <div className="flex items-center justify-between gap-3">
              <div className="flex min-w-0 items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#007AFF]/12 text-[17px] font-bold uppercase text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
                  {cloudUser.username.slice(0, 1)}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[16px] font-semibold text-black dark:text-white">
                    <span className="truncate">{cloudUser.username}</span>
                    {cloudUser.role === "admin" && (
                      <span className="rounded-full bg-[#007AFF]/12 px-2 py-0.5 text-[11px] font-semibold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
                        管理员
                      </span>
                    )}
                  </div>
                  <div className="ios-num mt-0.5 text-[12px] text-[rgba(60,60,67,0.58)] dark:text-[rgba(235,235,245,0.54)]">
                    AI 编剧：
                    {cloudUser.quota.unlimited
                      ? "不限次数"
                      : `今日 ${cloudUser.quota.dailyUsed}/${cloudUser.quota.dailyLimit}`}
                    {cloudUser.quota.dailyVisualLimit !== undefined &&
                      cloudUser.quota.dailyVisualLimit > 0 &&
                      ` · 配图 ${cloudUser.quota.dailyVisualUsed ?? 0}/${cloudUser.quota.dailyVisualLimit}`}
                    {lastSyncedAt && " · 已同步"}
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  disabled={syncing}
                  onClick={() => void syncWithCloud(false)}
                  className="inline-flex h-8 items-center gap-1 rounded-full bg-[rgba(118,118,128,0.1)] px-3 text-[13px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF] ${
                      syncing ? "animate-spin" : ""
                    }`}
                  />
                  同步
                </button>
                <button
                  type="button"
                  onClick={() => void logoutCloud()}
                  aria-label="退出登录"
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-[rgba(118,118,128,0.1)] text-[rgba(60,60,67,0.62)] transition hover:text-[#FF3B30] dark:bg-[rgba(118,118,128,0.24)] dark:text-[rgba(235,235,245,0.6)]"
                >
                  <LogOut className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[rgba(118,118,128,0.1)] text-[rgba(60,60,67,0.58)] dark:bg-[rgba(118,118,128,0.24)] dark:text-[rgba(235,235,245,0.58)]">
                  {cloudOnline ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
                </div>
                <p className="text-[13px] leading-[1.5] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                  登录后跨设备同步 22 章真经与 DK 词海沉淀曲线，并可在剧场一键 AI 续写新幕。
                </p>
              </div>
              <button
                type="button"
                disabled={reconnecting}
                onClick={async () => {
                  if (cloudOnline) {
                    setAuthModalOpen(true);
                    return;
                  }
                  setReconnecting(true);
                  try {
                    await bootstrap();
                  } finally {
                    setReconnecting(false);
                  }
                }}
                className="lg-btn-primary flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-[15px] font-semibold disabled:opacity-50"
              >
                {reconnecting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在连接云端服务...
                  </>
                ) : cloudOnline ? (
                  "登录 / 注册云端账号"
                ) : (
                  "重新连接云端服务"
                )}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Group 2: Appearance, Reading & Cloud Neural Voice (Apple Inset Grouped Rows) */}
      <section className="space-y-2">
        <div className="flex items-center justify-between px-1 text-[13px]">
          <span className="font-medium text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
            外观与阅读语音
          </span>
          <span className="text-[12px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
            {cloudOnline ? "神经语音在线" : "本地语音兜底"}
          </span>
        </div>

        <div className="lg-paper overflow-hidden rounded-[22px] px-4">
          <div className="ios-hairline-b flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-[15px] text-black dark:text-white">界面外观</span>
            <GlassSegmentedControl
              layoutId="pref-appearance"
              value={appearance}
              onChange={(val) => void updatePreferences({ appearance: val })}
              options={[
                { value: "light", label: "浅色" },
                { value: "dark", label: "深色" },
                { value: "system", label: "自动" }
              ]}
            />
          </div>

          <div className="ios-hairline-b flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-[15px] text-black dark:text-white">默认剧本</span>
            <GlassSegmentedControl
              layoutId="pref-reading-mode"
              value={preferences.readingMode}
              onChange={(val) => void updatePreferences({ readingMode: val })}
              options={[
                { value: "bilingual_mixed", label: "中英混搭" },
                { value: "english_full", label: "全英文" }
              ]}
            />
          </div>

          <div className="ios-hairline-b flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-[15px] text-black dark:text-white">发音口音</span>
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

          <div className="ios-hairline-b flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-[15px] text-black dark:text-white">神经音色</span>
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

          <div className="ios-hairline-b flex min-h-[54px] items-center justify-between gap-3 py-2.5">
            <span className="text-[15px] text-black dark:text-white">推进剧情自动朗读</span>
            <GlassSwitch
              checked={preferences.autoSpeakBeatOnAdvance}
              onChange={(v) => void updatePreferences({ autoSpeakBeatOnAdvance: v })}
              ariaLabel="推进剧情自动朗读"
            />
          </div>

          <div className="ios-hairline-b py-3.5">
            <div className="flex items-center justify-between text-[15px] text-black dark:text-white">
              <span>朗读语速</span>
              <span className="ios-num text-[14px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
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
              className="lg-slider mt-3 w-full"
            />
          </div>

          <div className="py-3">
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
              className="flex h-10 w-full items-center justify-center gap-2 rounded-[12px] bg-[#007AFF]/10 text-[14px] font-semibold text-[#007AFF] transition active:scale-[0.985] dark:bg-[#0A84FF]/18 dark:text-[#0A84FF]"
            >
              {audioState.status === "loading" && audioState.activeKey === "settings:audition" ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  正在加载云端语音...
                </>
              ) : audioState.status === "playing" &&
                audioState.activeKey === "settings:audition" ? (
                <>
                  <Volume2 className="h-4 w-4 animate-pulse" />
                  正在播报例句（点击停止）
                </>
              ) : (
                <>
                  <Play className="h-3.5 w-3.5 fill-current" />
                  试听当前真人语音（{preferences.accent === "en-GB" ? "英音" : "美音"} ·{" "}
                  {preferences.voiceGender === "female" ? "女声" : "男声"}）
                </>
              )}
            </button>
          </div>
        </div>
      </section>

      {/* Group 3: Collapsed Advanced Disclosure (BYOK + Offline Backup) */}
      <section className="space-y-2">
        <div className="px-1 text-[13px] font-medium text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
          高级与数据
        </div>

        <div className="lg-paper overflow-hidden rounded-[22px]">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex min-h-[56px] w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition active:bg-black/[0.02] dark:active:bg-white/[0.03]"
          >
            <div className="flex items-center gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] bg-[rgba(118,118,128,0.1)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.24)] dark:text-[rgba(235,235,245,0.68)]">
                <SlidersHorizontal className="h-4 w-4" />
              </span>
              <div>
                <div className="text-[15px] font-medium text-black dark:text-white">
                  自定义模型 Key 与离线备份
                </div>
                <div className="text-[12px] text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
                  选填个人 API Key · 导出或导入本地进度
                </div>
              </div>
            </div>
            <ChevronDown
              className={`h-4 w-4 shrink-0 text-[rgba(60,60,67,0.42)] transition-transform duration-200 dark:text-[rgba(235,235,245,0.42)] ${
                showAdvanced ? "rotate-180" : ""
              }`}
            />
          </button>

          {showAdvanced && (
            <div className="ios-hairline-t space-y-4 p-4">
              {/* Optional BYOK */}
              <div>
                <div className="mb-2.5 text-[13px] font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                  自定义个人 API Key（留空自动使用服务器默认百炼模型）
                </div>
                <div className="mb-3 flex flex-wrap gap-1.5">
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
                      className="h-8 rounded-full bg-[rgba(118,118,128,0.1)] px-3 text-[12px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
                <div className="space-y-2.5">
                  <input
                    type="text"
                    value={preferences.llm.baseUrl}
                    onChange={(e) =>
                      void updatePreferences({
                        llm: { ...preferences.llm, baseUrl: e.target.value }
                      })
                    }
                    placeholder="Base URL"
                    className="lg-input h-11 w-full rounded-[14px] px-3.5 text-[14px] placeholder:text-[rgba(60,60,67,0.45)]"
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
                    placeholder="API Key（留空走服务器百炼）"
                    className="lg-input h-11 w-full rounded-[14px] px-3.5 text-[14px] placeholder:text-[rgba(60,60,67,0.45)]"
                  />
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={preferences.llm.model}
                      onChange={(e) =>
                        void updatePreferences({
                          llm: { ...preferences.llm, model: e.target.value }
                        })
                      }
                      placeholder="Model（如 qwen-plus）"
                      className="lg-input h-11 flex-1 rounded-[14px] px-3.5 text-[14px] placeholder:text-[rgba(60,60,67,0.45)]"
                    />
                    <button
                      type="button"
                      onClick={() => void handleTestLlm()}
                      disabled={testState.status === "loading"}
                      className="h-11 shrink-0 rounded-[14px] bg-[rgba(118,118,128,0.12)] px-4 text-[13px] font-semibold text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.28)] dark:text-white"
                    >
                      {testState.status === "loading" ? "测试中..." : "测试直连"}
                    </button>
                  </div>
                </div>
                {testState.status === "ok" && (
                  <p className="mt-2.5 flex items-center gap-1.5 text-[13px] text-[#28A745] dark:text-[#30D158]">
                    <CheckCircle2 className="h-4 w-4" /> {testState.msg}
                  </p>
                )}
                {testState.status === "err" && (
                  <p className="mt-2.5 flex items-start gap-1.5 text-[13px] text-[#FF3B30] dark:text-[#FF453A]">
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /> {testState.msg}
                  </p>
                )}
              </div>

              {/* Backup & Restore */}
              <div className="ios-hairline-t pt-4">
                <div className="mb-2.5 text-[13px] font-medium text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                  离线进度备份
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleExportBackup()}
                    className="flex h-11 items-center justify-center gap-1.5 rounded-[14px] bg-[rgba(118,118,128,0.1)] text-[14px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white"
                  >
                    <Download className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
                    导出备份
                  </button>
                  <label className="flex h-11 cursor-pointer items-center justify-center gap-1.5 rounded-[14px] bg-[rgba(118,118,128,0.1)] text-[14px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white">
                    <Upload className="h-4 w-4 text-[#34C759] dark:text-[#30D158]" />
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
                  <p className="mt-2.5 text-[13px] text-[#007AFF] dark:text-[#0A84FF]">
                    {backupMsg}
                  </p>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
