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
  const { preferences, getAllWords, getDueReviewWords, recordBossReviewAnswer, flushDebouncedSync } =
    useAppStore();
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

  // Flush batched debounced boss answers once battle concludes or user leaves page
  useEffect(() => {
    if (phase === "done") {
      void flushDebouncedSync();
    }
  }, [phase, flushDebouncedSync]);

  useEffect(() => {
    return () => {
      void flushDebouncedSync();
    };
  }, [flushDebouncedSync]);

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
      <div className="space-y-6 px-5 pb-32 pt-5">
        {/* Consistent Apple Large Title Header */}
        <header>
          <h1 className="ios-large-title text-black dark:text-white">复盘</h1>
        </header>

        {/* Apple Fitness–style Hero Sprint Card */}
        <section className="lg-paper rounded-[24px] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[16px] bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
            <Zap className="h-7 w-7 stroke-[2]" />
          </div>

          <h2 className="mt-4 text-[22px] font-bold tracking-[-0.02em] text-black dark:text-white">
            60 秒同义替换冲刺
          </h2>
          <p className="mx-auto mt-2 max-w-[290px] text-[14px] leading-[1.55] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
            围绕雅思核心提分反射，自动优先调取你在剧场查过中文或标难的词汇进行快问快答。
          </p>

          {/* Clean Hairline 2-Column Metric Inset */}
          <div className="mt-6 grid grid-cols-2 divide-x divide-black/[0.08] rounded-[16px] bg-[#F5F5F9] py-4 dark:divide-white/[0.1] dark:bg-[#2C2C2E]">
            <div>
              <div className="ios-num text-[26px] font-bold leading-none text-[#007AFF] dark:text-[#0A84FF]">
                {duePool.length}
              </div>
              <div className="mt-1.5 text-[12px] text-[rgba(60,60,67,0.6)] dark:text-[rgba(235,235,245,0.56)]">
                待巩固词池
              </div>
            </div>
            <div>
              <div className="ios-num text-[26px] font-bold leading-none text-black dark:text-white">
                60s
              </div>
              <div className="mt-1.5 text-[12px] text-[rgba(60,60,67,0.6)] dark:text-[rgba(235,235,245,0.56)]">
                限时反射挑战
              </div>
            </div>
          </div>

          <button
            type="button"
            disabled={duePool.length < 4}
            onClick={startBattle}
            className="lg-btn-primary mt-6 flex h-[50px] w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold disabled:opacity-40"
          >
            <Zap className="h-4 w-4 fill-white" />
            开始 60 秒挑战
          </button>
        </section>
      </div>
    );
  }

  if (phase === "done") {
    const accuracy = totalAnswered > 0 ? Math.round((correctCount / totalAnswered) * 100) : 0;
    return (
      <div className="space-y-6 px-5 pb-32 pt-5">
        <header>
          <h1 className="ios-large-title text-black dark:text-white">复盘</h1>
        </header>

        <section className="lg-paper rounded-[24px] p-6 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#34C759]/14 text-[#28A745] dark:bg-[#30D158]/20 dark:text-[#30D158]">
            <Trophy className="h-7 w-7 stroke-[2]" />
          </div>
          <h2 className="mt-4 text-[22px] font-bold tracking-[-0.02em] text-black dark:text-white">
            本轮复盘完成
          </h2>
          <p className="mt-1.5 text-[13px] text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
            全部作答已自动更新至 FSRS 遗忘曲线
          </p>

          <div className="ios-num mt-6 grid grid-cols-3 gap-2.5">
            <div className="rounded-[16px] bg-[#F5F5F9] py-3.5 dark:bg-[#2C2C2E]">
              <div className="text-[22px] font-bold text-[#28A745] dark:text-[#30D158]">
                {correctCount}
              </div>
              <div className="mt-1 text-[12px] text-[rgba(60,60,67,0.6)] dark:text-[rgba(235,235,245,0.56)]">
                命中
              </div>
            </div>
            <div className="rounded-[16px] bg-[#F5F5F9] py-3.5 dark:bg-[#2C2C2E]">
              <div className="text-[22px] font-bold text-[#007AFF] dark:text-[#0A84FF]">
                {maxCombo}x
              </div>
              <div className="mt-1 text-[12px] text-[rgba(60,60,67,0.6)] dark:text-[rgba(235,235,245,0.56)]">
                最高连击
              </div>
            </div>
            <div className="rounded-[16px] bg-[#F5F5F9] py-3.5 dark:bg-[#2C2C2E]">
              <div className="text-[22px] font-bold text-black dark:text-white">{accuracy}%</div>
              <div className="mt-1 text-[12px] text-[rgba(60,60,67,0.6)] dark:text-[rgba(235,235,245,0.56)]">
                准确率
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={startBattle}
            className="lg-btn-primary mt-6 flex h-[50px] w-full items-center justify-center gap-2 rounded-full text-[16px] font-semibold"
          >
            <RotateCcw className="h-4 w-4" />
            再来一轮 60 秒
          </button>
        </section>
      </div>
    );
  }

  return (
    <div className="space-y-5 px-5 pb-32 pt-5">
      {/* Top HUD */}
      <div className="flex items-center justify-between">
        <div
          className={`ios-num inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[15px] font-bold ${
            secondsLeft <= 12
              ? "bg-[#FF3B30]/12 text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF453A]"
              : "bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
          }`}
        >
          <Timer className="h-4 w-4" />
          {secondsLeft}s
        </div>

        <div className="ios-num flex items-center gap-2.5">
          {combo >= 2 && (
            <motion.span
              key={combo}
              initial={{ scale: 1.2 }}
              animate={{ scale: 1 }}
              className="inline-flex h-8 items-center gap-1 rounded-full bg-[#FF9500]/14 px-3 text-[13px] font-bold text-[#D97706] dark:bg-[#FF9F0A]/20 dark:text-[#FFB340]"
            >
              <Flame className="h-3.5 w-3.5" />
              {combo}x
            </motion.span>
          )}
          <span className="text-[13px] font-medium text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
            命中 {correctCount}/{totalAnswered}
          </span>
        </div>
      </div>

      {/* Hairline Timer Progress */}
      <div className="h-[4px] w-full overflow-hidden rounded-full bg-[rgba(118,118,128,0.14)] dark:bg-[rgba(118,118,128,0.28)]">
        <div
          className={`h-full rounded-full transition-all duration-1000 ${
            secondsLeft <= 12
              ? "bg-[#FF3B30] dark:bg-[#FF453A]"
              : "bg-[#007AFF] dark:bg-[#0A84FF]"
          }`}
          style={{ width: `${(secondsLeft / 60) * 100}%` }}
        />
      </div>

      {question && (
        <motion.div
          key={question.target.id + qIndex}
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          className="space-y-4 pt-1"
        >
          {/* Synonym Cue Card */}
          <div className="lg-paper rounded-[24px] p-6 text-center">
            <span className="text-[12px] font-semibold text-[#007AFF] dark:text-[#0A84FF]">
              选出对应的雅思高频同义词
            </span>
            <p className="font-editorial mt-3 text-[26px] font-bold leading-snug tracking-[-0.015em] text-black dark:text-white">
              {question.cueText}
            </p>
            {question.target.englishCue && (
              <p className="mt-2 text-[13px] leading-relaxed text-[rgba(60,60,67,0.62)] dark:text-[rgba(235,235,245,0.58)]">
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
              className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-full bg-[rgba(118,118,128,0.1)] px-4 text-[13px] font-medium text-black transition active:scale-95 dark:bg-[rgba(118,118,128,0.24)] dark:text-white"
            >
              <Volume2 className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
              听发音提示
            </button>
          </div>

          {/* 4 Tactile Options */}
          <div className="grid grid-cols-1 gap-2.5">
            {question.options.map((opt) => {
              const isTarget = opt.id === question.target.id;
              const isPicked = pickedId === opt.id;
              let cardClass =
                "border-black/[0.048] bg-white text-black hover:border-[#007AFF]/40 dark:border-white/[0.085] dark:bg-[#1C1C1E] dark:text-white";
              if (pickedId) {
                if (isTarget) {
                  cardClass =
                    "border-[#34C759] bg-[#34C759]/12 text-black dark:border-[#30D158] dark:bg-[#30D158]/20 dark:text-white";
                } else if (isPicked) {
                  cardClass =
                    "border-[#FF3B30] bg-[#FF3B30]/10 text-[#FF3B30] dark:border-[#FF453A] dark:bg-[#FF453A]/20 dark:text-[#FF453A]";
                } else {
                  cardClass =
                    "border-black/[0.04] bg-white/60 text-[rgba(60,60,67,0.45)] dark:border-white/[0.05] dark:bg-[#1C1C1E]/50 dark:text-[rgba(235,235,245,0.4)]";
                }
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={Boolean(pickedId)}
                  onClick={() => handleAnswer(opt)}
                  className={`flex min-h-[58px] items-center justify-between gap-3 rounded-[18px] border px-4 py-3 text-left shadow-[0_1px_2px_rgba(0,0,0,0.025)] transition active:scale-[0.985] ${cardClass}`}
                >
                  <div className="min-w-0">
                    <div className="font-editorial text-[18px] font-bold leading-snug">
                      {opt.lemma}
                    </div>
                    {pickedId && (
                      <div className="mt-0.5 truncate text-[13px] opacity-85">
                        {opt.pos} {opt.coreMeaningZh}
                      </div>
                    )}
                  </div>
                  <span className="ios-num shrink-0 rounded-full bg-[rgba(118,118,128,0.1)] px-2.5 py-1 text-[12px] font-medium text-[rgba(60,60,67,0.62)] dark:bg-[rgba(118,118,128,0.22)] dark:text-[rgba(235,235,245,0.6)]">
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
