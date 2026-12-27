import { useEffect, useMemo, useState } from "react";
import { motion } from "framer-motion";
import { Flame, RotateCcw, Timer, Trophy, Volume2, Zap } from "lucide-react";
import { speechSynthesizer } from "../../adapters/webSpeechTts";
import type { VocabWord } from "../../domain/vocab";
import { useAppStore } from "../../store/appStore";

interface BossQuestion {
  target: VocabWord;
  cueText: string;
  options: VocabWord[];
}

function buildQuestion(pool: VocabWord[], allWords: VocabWord[], index: number): BossQuestion {
  const target = pool[index % pool.length];
  const distractors = allWords
    .filter((w) => w.id !== target.id)
    .sort(() => Math.random() - 0.5)
    .slice(0, 3);
  const options = [target, ...distractors].sort(() => Math.random() - 0.5);
  const cueText =
    target.ieltsSynonyms.length > 0
      ? target.ieltsSynonyms.join("  ·  ")
      : target.englishCue || target.coreMeaningZh;

  return { target, cueText, options };
}

export function BossReviewPage() {
  const { preferences, getAllWords, getDueReviewWords, recordBossReviewAnswer } = useAppStore();
  const allWords = getAllWords();
  const duePool = useMemo(() => getDueReviewWords(), [getDueReviewWords]);

  const [phase, setPhase] = useState<"ready" | "fighting" | "done">("ready");
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [qIndex, setQIndex] = useState(0);
  const [question, setQuestion] = useState<BossQuestion | null>(null);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [correctCount, setCorrectCount] = useState(0);
  const [totalAnswered, setTotalAnswered] = useState(0);

  useEffect(() => {
    if (phase !== "fighting") return;
    if (secondsLeft <= 0) {
      setPhase("done");
      return;
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [phase, secondsLeft]);

  const startBattle = () => {
    if (duePool.length < 4) return;
    const shuffled = [...duePool].sort(() => Math.random() - 0.5);
    setSecondsLeft(60);
    setQIndex(0);
    setCombo(0);
    setMaxCombo(0);
    setCorrectCount(0);
    setTotalAnswered(0);
    setPickedId(null);
    setQuestion(buildQuestion(shuffled, allWords, 0));
    setPhase("fighting");
  };

  const handleAnswer = (opt: VocabWord) => {
    if (!question || pickedId) return;
    const isCorrect = opt.id === question.target.id;
    setPickedId(opt.id);
    setTotalAnswered((n) => n + 1);

    speechSynthesizer.speakWord(
      question.target.lemma,
      preferences.accent,
      preferences.speechRate,
      preferences.voiceGender,
      `boss:${question.target.id}`
    );

    if (isCorrect) {
      const nextCombo = combo + 1;
      setCombo(nextCombo);
      setMaxCombo((m) => Math.max(m, nextCombo));
      setCorrectCount((c) => c + 1);
    } else {
      setCombo(0);
    }

    void recordBossReviewAnswer(question.target.id, isCorrect);

    window.setTimeout(() => {
      setPickedId(null);
      const nextIdx = qIndex + 1;
      setQIndex(nextIdx);
      setQuestion(buildQuestion(duePool, allWords, nextIdx));
    }, 750);
  };

  if (phase === "ready") {
    return (
      <div className="flex min-h-[calc(100dvh-96px)] flex-col items-center justify-center px-6 pb-28 text-center">
        <div className="lg-paper flex h-20 w-20 items-center justify-center rounded-[26px]">
          <Zap className="h-9 w-9 text-[#007AFF] dark:text-[#0A84FF]" />
        </div>
        <p className="mt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[#86868B] dark:text-[#8E8E93]">
          SYNONYM REFLEX SPRINT
        </p>
        <h1 className="font-editorial mt-1 text-[26px] font-bold tracking-tight text-[#1D1D1F] dark:text-white">
          60 秒同义替换复盘
        </h1>
        <p className="mt-2.5 max-w-xs text-[13.5px] leading-relaxed text-[#6E6E73] dark:text-[#98989D]">
          雅思阅读与听力最核心的提分反射是
          <span className="font-semibold text-[#1D1D1F] dark:text-white">同义替换</span>。
          系统自动优先调取你在剧情里查过中文或标难的词汇进行快问快答。
        </p>

        <div className="lg-paper mt-6 grid w-full max-w-xs grid-cols-2 divide-x divide-black/[0.06] rounded-[24px] py-4 dark:divide-white/[0.08]">
          <div>
            <div className="text-2xl font-bold text-[#007AFF] dark:text-[#64B5FF]">
              {duePool.length}
            </div>
            <div className="mt-0.5 text-xs text-[#6E6E73] dark:text-[#98989D]">待巩固词池</div>
          </div>
          <div>
            <div className="text-2xl font-bold text-[#1D1D1F] dark:text-white">60s</div>
            <div className="mt-0.5 text-xs text-[#6E6E73] dark:text-[#98989D]">极速限时冲刺</div>
          </div>
        </div>

        <button
          type="button"
          onClick={startBattle}
          className="lg-btn-primary mt-6 flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full text-sm font-semibold"
        >
          <Zap className="h-4 w-4 fill-white" />
          开始 60 秒挑战
        </button>
      </div>
    );
  }

  if (phase === "done") {
    const accuracy = totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;
    return (
      <div className="flex min-h-[calc(100dvh-96px)] flex-col items-center justify-center px-6 pb-28 text-center">
        <div className="lg-paper flex h-16 w-16 items-center justify-center rounded-full">
          <Trophy className="h-8 w-8 text-[#007AFF] dark:text-[#0A84FF]" />
        </div>
        <h2 className="font-editorial mt-4 text-2xl font-bold text-[#1D1D1F] dark:text-white">
          本轮复盘完成
        </h2>
        <p className="mt-1 text-xs text-[#6E6E73] dark:text-[#98989D]">
          全部作答已自动更新至 FSRS 遗忘曲线
        </p>

        <div className="mt-6 grid w-full max-w-xs grid-cols-3 gap-2.5">
          <div className="lg-paper rounded-2xl py-3.5">
            <div className="text-xl font-bold text-[#1B8A3A] dark:text-[#63E686]">
              {correctCount}
            </div>
            <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">命中题数</div>
          </div>
          <div className="lg-paper rounded-2xl py-3.5">
            <div className="text-xl font-bold text-[#007AFF] dark:text-[#64B5FF]">
              {maxCombo}x
            </div>
            <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">最高连击</div>
          </div>
          <div className="lg-paper rounded-2xl py-3.5">
            <div className="text-xl font-bold text-[#1D1D1F] dark:text-white">{accuracy}%</div>
            <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">准确率</div>
          </div>
        </div>

        <button
          type="button"
          onClick={startBattle}
          className="lg-btn-primary mt-6 flex h-12 w-full max-w-xs items-center justify-center gap-2 rounded-full text-sm font-semibold"
        >
          <RotateCcw className="h-4 w-4" />
          再来一轮 60 秒
        </button>
      </div>
    );
  }

  return (
    <div className="px-4 pb-32 pt-6">
      {/* Top HUD */}
      <div className="flex items-center justify-between">
        <div
          className={`inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-sm font-bold ${
            secondsLeft <= 12
              ? "bg-[#FF3B30]/14 text-[#D70015] dark:bg-[#FF453A]/22 dark:text-[#FF6961]"
              : "bg-[#007AFF]/10 text-[#0066CC] dark:bg-[#0A84FF]/20 dark:text-[#64B5FF]"
          }`}
        >
          <Timer className="h-4 w-4" />
          {secondsLeft}s
        </div>

        <div className="flex items-center gap-2">
          {combo >= 2 && (
            <motion.span
              key={combo}
              initial={{ scale: 1.25 }}
              animate={{ scale: 1 }}
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[#FF9500]/14 px-2.5 text-xs font-bold text-[#B25000] dark:bg-[#FF9F0A]/22 dark:text-[#FFB340]"
            >
              <Flame className="h-3.5 w-3.5" />
              {combo}x
            </motion.span>
          )}
          <span className="text-xs font-semibold text-[#6E6E73] dark:text-[#98989D]">
            命中 {correctCount}/{totalAnswered}
          </span>
        </div>
      </div>

      {/* Timer bar */}
      <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-black/[0.06] dark:bg-white/[0.1]">
        <div
          className={`h-full rounded-full transition-all duration-1000 ${
            secondsLeft <= 12 ? "bg-[#FF3B30]" : "bg-[#007AFF] dark:bg-[#0A84FF]"
          }`}
          style={{ width: `${(secondsLeft / 60) * 100}%` }}
        />
      </div>

      {question && (
        <motion.div
          key={question.target.id + qIndex}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          className="mt-6"
        >
          {/* Synonym Cue Paper Card */}
          <div className="lg-paper rounded-[28px] p-5 text-center">
            <span className="rounded-full bg-[#007AFF]/[0.09] px-3 py-1 text-[11px] font-semibold text-[#0066CC] dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]">
              选出对应的雅思高频同义词
            </span>
            <p className="font-editorial mt-4 text-2xl font-bold leading-snug text-[#1D1D1F] dark:text-white">
              {question.cueText}
            </p>
            {question.target.englishCue && (
              <p className="mt-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                {question.target.englishCue}
              </p>
            )}
            <button
              type="button"
              onClick={() =>
                speechSynthesizer.speakWord(
                  question.target.lemma,
                  preferences.accent,
                  preferences.speechRate,
                  preferences.voiceGender,
                  `boss:${question.target.id}`
                )
              }
              className="mt-3.5 inline-flex h-8 items-center gap-1.5 rounded-full bg-black/[0.05] px-3.5 text-xs font-medium text-[#1D1D1F] transition hover:bg-black/[0.09] active:scale-95 dark:bg-white/[0.1] dark:text-[#F5F5F7]"
            >
              <Volume2 className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
              听目标词发音提示
            </button>
          </div>

          {/* 4 Options */}
          <div className="mt-4 grid grid-cols-1 gap-2.5">
            {question.options.map((opt) => {
              const isTarget = opt.id === question.target.id;
              const isPicked = pickedId === opt.id;
              let cardClass =
                "border-black/[0.07] bg-white text-[#1D1D1F] hover:border-[#007AFF]/45 dark:border-white/[0.09] dark:bg-[#1C1C1E] dark:text-[#F5F5F7]";
              if (pickedId) {
                if (isTarget) {
                  cardClass =
                    "border-[#34C759] bg-[#34C759]/[0.12] text-[#1D1D1F] dark:border-[#30D158] dark:bg-[#30D158]/[0.2] dark:text-white";
                } else if (isPicked) {
                  cardClass =
                    "border-[#FF3B30] bg-[#FF3B30]/[0.1] text-[#D70015] dark:border-[#FF453A] dark:bg-[#FF453A]/[0.2] dark:text-[#FF6961]";
                } else {
                  cardClass =
                    "border-black/[0.04] bg-white/60 text-[#86868B] dark:border-white/[0.05] dark:bg-[#1C1C1E]/50 dark:text-[#636366]";
                }
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={Boolean(pickedId)}
                  onClick={() => handleAnswer(opt)}
                  className={`flex items-center justify-between rounded-[20px] border px-4 py-3.5 text-left shadow-sm transition active:scale-[0.99] ${cardClass}`}
                >
                  <div>
                    <div className="font-editorial text-[17px] font-bold">{opt.lemma}</div>
                    {pickedId && (
                      <div className="mt-0.5 text-xs opacity-85">
                        {opt.pos} {opt.coreMeaningZh}
                      </div>
                    )}
                  </div>
                  <span className="rounded-full bg-black/[0.05] px-2.5 py-0.5 font-mono text-[11px] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#AEAEB2]">
                    Band {opt.bandLevel.toFixed(1)}
                  </span>
                </button>
              );
            })}
          </div>
        </motion.div>
      )}
    </div>
  );
}
