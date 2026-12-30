import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Sparkles, AlertCircle, Clock } from 'lucide-react';
import { useGameStore } from '../../store/useGameStore';

const PIPELINE_STEPS = [
  { idx: 1, label: '精细识别桌面物品、颜色与 3D 积木造型', est: '约 15~25 秒' },
  { idx: 2, label: '盲审对比原图与 3D 桌面特写', est: '约 10~18 秒' },
  { idx: 3, label: '若偏差明显则自动精修并复测', est: '按需触发' },
];

export function GenerationProgressModal() {
  const progress = useGameStore((s) => s.generationProgress);
  const clearGenerationProgress = useGameStore((s) => s.clearGenerationProgress);
  const showToast = useGameStore((s) => s.showToast);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!progress || !progress.active) return;
    if (progress.stage === 'done') {
      const scoreText =
        typeof progress.afterScore === 'number'
          ? `（还原度 ${progress.afterScore} 分）`
          : '';
      showToast(`💻 ${progress.title}${scoreText}`);
      clearGenerationProgress();
      return;
    }
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(timer);
  }, [
    progress?.active,
    progress?.stage,
    progress?.title,
    progress?.afterScore,
    clearGenerationProgress,
    showToast,
  ]);

  if (!progress || !progress.active) return null;

  const isDone = progress.stage === 'done';
  const isError = progress.stage === 'error';
  const elapsedSec = Math.max(0, Math.floor((now - progress.startedAt) / 1000));
  const stageElapsedSec = Math.max(0, Math.floor((now - progress.stageStartedAt) / 1000));
  const remainingSec = Math.max(2, progress.etaSeconds - stageElapsedSec);

  const stageBands: Record<string, [number, number]> = {
    analyzing: [8, 46],
    evaluating: [48, 72],
    refining: [74, 92],
    re_evaluating: [92, 97],
    done: [100, 100],
    error: [progress.stageIndex * 25, progress.stageIndex * 25],
  };
  const [bandStart, bandEnd] = stageBands[progress.stage] || [10, 45];
  const stageFrac = isDone
    ? 1
    : 1 - Math.exp(-stageElapsedSec / Math.max(8, progress.etaSeconds * 0.65));
  const percent = isDone
    ? 100
    : Math.min(bandEnd, Math.round(bandStart + (bandEnd - bandStart) * stageFrac));

  const visibleSteps = PIPELINE_STEPS.slice(0, Math.max(2, progress.totalStages));

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#281C3E]/55 backdrop-blur-sm p-4">
      <div className="game-panel w-full max-w-md rounded-3xl p-5 sm:p-6 text-[#4A3560] space-y-4">
        <div className="flex items-start gap-3">
          <div
            className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
              isError
                ? 'bg-rose-100 text-rose-600'
                : isDone
                  ? 'bg-emerald-100 text-emerald-600'
                  : 'bg-[#F0E4FD] text-[#7B4EC4]'
            }`}
          >
            {isError ? (
              <AlertCircle className="w-6 h-6" />
            ) : isDone ? (
              <CheckCircle2 className="w-6 h-6" />
            ) : (
              <Loader2 className="w-6 h-6 animate-spin" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold text-[#8A6EB3]">
              {isError
                ? '生成中断'
                : isDone
                  ? '全部完成'
                  : `阶段 ${progress.stageIndex} / ${progress.totalStages}`}
            </div>
            <h3 className="text-base font-extrabold text-[#3E2759] leading-snug">
              {progress.title}
            </h3>
            <p className="text-xs text-[#6F588C] mt-0.5 leading-relaxed">
              {isError ? progress.errorMessage : progress.detail}
            </p>
          </div>
        </div>

        {!isError && (
          <div className="space-y-1.5">
            <div className="h-3 w-full rounded-full bg-[#ECE2F9] overflow-hidden p-0.5">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  isDone
                    ? 'bg-emerald-500'
                    : 'bg-gradient-to-r from-[#FF8BB3] via-[#B47AEA] to-[#7C5CE0]'
                }`}
                style={{ width: `${percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] font-bold text-[#7A6199]">
              <span className="flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                已耗时 {elapsedSec} 秒
              </span>
              <span>
                {isDone ? '100% 完成' : `${percent}% · 本阶段预计还需 ~${remainingSec} 秒`}
              </span>
            </div>
          </div>
        )}

        <div className="rounded-2xl bg-white/80 border border-[#E7DAF8] p-3 space-y-2">
          {visibleSteps.map((step) => {
            const completed =
              isDone ||
              progress.stageIndex > step.idx ||
              (step.idx === progress.totalStages && progress.stage === 'done');
            const current = !isDone && !isError && progress.stageIndex === step.idx;
            return (
              <div
                key={step.idx}
                className={`flex items-center justify-between text-xs ${
                  completed
                    ? 'text-emerald-700 font-bold'
                    : current
                      ? 'text-[#4A2E75] font-extrabold'
                      : 'text-[#9A86B5] font-semibold'
                }`}
              >
                <span className="flex items-center gap-2">
                  {completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : current ? (
                    <Loader2 className="w-4 h-4 text-[#8B5CF6] animate-spin shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded-full border-2 border-[#D4C3EC] inline-block shrink-0" />
                  )}
                  <span>{step.label}</span>
                </span>
                <span className="text-[10px] opacity-75">{step.est}</span>
              </div>
            );
          })}
        </div>

        {isDone && typeof progress.afterScore === 'number' && (
          <div className="rounded-2xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 flex items-center justify-between text-xs font-extrabold text-emerald-800">
            <span className="flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              工位盲审自检结果
            </span>
            <span className="text-sm">
              {typeof progress.beforeScore === 'number' &&
              progress.beforeScore !== progress.afterScore
                ? `${progress.beforeScore} 分 → ${progress.afterScore} 分`
                : `${progress.afterScore} 分`}
            </span>
          </div>
        )}

        {(isDone || isError) && (
          <button
            onClick={clearGenerationProgress}
            className="w-full game-btn-primary rounded-2xl py-2.5 text-sm font-extrabold cursor-pointer"
          >
            {isError ? '返回修改或重试' : '进入我的 3D 工位'}
          </button>
        )}
      </div>
    </div>
  );
}
