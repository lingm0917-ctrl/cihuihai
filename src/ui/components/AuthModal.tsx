import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Cloud, Loader2, Lock, Mail, Ticket, User, X } from "lucide-react";
import { GlassIconDroplet, GlassSegmentedControl } from "../glass/LiquidGlass";

interface AuthModalProps {
  open: boolean;
  registrationMode: "open" | "invite_only";
  onLogin: (identifier: string, password: string) => Promise<void>;
  onRegister: (params: {
    username: string;
    password: string;
    email?: string;
    inviteCode?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function AuthModal({
  open,
  registrationMode,
  onLogin,
  onRegister,
  onClose
}: AuthModalProps) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (mode === "login") {
        await onLogin(username.trim(), password);
      } else {
        await onRegister({
          username: username.trim(),
          password,
          email: email.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined
        });
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败，请检查输入");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-black/30 backdrop-blur-[3px] dark:bg-black/55"
          />
          <motion.div
            initial={{ opacity: 0, y: 20, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.97 }}
            transition={{ type: "spring", damping: 28, stiffness: 360 }}
            className="fixed inset-x-0 top-1/2 z-50 mx-auto w-[92%] max-w-[400px] -translate-y-1/2"
          >
            <div className="lg-sheet relative overflow-hidden rounded-[34px] p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#007AFF]/[0.1] text-[#007AFF] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]">
                    <Cloud className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="font-editorial text-[17px] font-bold text-[#1D1D1F] dark:text-white">
                      {mode === "login" ? "登录真经剧场云端" : "注册多端同步账号"}
                    </h3>
                    <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">
                      手机与电脑自动同步 FSRS 记忆曲线与 AI 副本
                    </p>
                  </div>
                </div>
                <GlassIconDroplet onClick={onClose} ariaLabel="关闭" size="sm">
                  <X className="h-4 w-4" />
                </GlassIconDroplet>
              </div>

              {/* Segmented mode switcher */}
              <div className="mt-4 flex justify-center">
                <GlassSegmentedControl
                  layoutId="auth-mode-tabs"
                  size="md"
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setError(null);
                  }}
                  options={[
                    { value: "login", label: "账号登录" },
                    { value: "register", label: "新用户注册" }
                  ]}
                />
              </div>

              <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
                <div className="relative">
                  <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={mode === "login" ? "用户名或邮箱" : "用户名（英文/数字，3位以上）"}
                    className="lg-input h-11 w-full rounded-2xl pl-10 pr-3.5 text-sm placeholder:text-[#86868B]"
                  />
                </div>

                {mode === "register" && (
                  <div className="relative">
                    <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="邮箱（选填，可用于登录）"
                      className="lg-input h-11 w-full rounded-2xl pl-10 pr-3.5 text-sm placeholder:text-[#86868B]"
                    />
                  </div>
                )}

                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#86868B]" />
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="密码（至少 6 位）"
                    className="lg-input h-11 w-full rounded-2xl pl-10 pr-3.5 text-sm placeholder:text-[#86868B]"
                  />
                </div>

                {mode === "register" && registrationMode === "invite_only" && (
                  <div className="relative">
                    <Ticket className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#007AFF]" />
                    <input
                      type="text"
                      required
                      value={inviteCode}
                      onChange={(e) => setInviteCode(e.target.value)}
                      placeholder="邀请码（当前为邀请制注册）"
                      className="lg-input h-11 w-full rounded-2xl pl-10 pr-3.5 text-sm placeholder:text-[#86868B]"
                    />
                  </div>
                )}

                {error && (
                  <p className="rounded-2xl bg-[#FF3B30]/10 px-3.5 py-2 text-xs text-[#D70015] dark:bg-[#FF453A]/18 dark:text-[#FF6961]">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="lg-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-50"
                >
                  {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                  {mode === "login" ? "登录并同步本地进度" : "注册并同步本地进度"}
                </button>

                <p className="text-center text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                  当前设备的离线背词进度与个人词本将在登录后自动合并到云端
                </p>
              </form>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
