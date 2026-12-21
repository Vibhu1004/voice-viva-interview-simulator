import type { InterviewState, StageId } from '../types';

const STAGES: { id: StageId; label: string; hint: string }[] = [
  { id: 'WARMUP', label: 'Warmup', hint: 'Opening highlight' },
  { id: 'RESUME_DEEP_DIVE', label: 'Resume Deep Dive', hint: 'Probing claimed work' },
  { id: 'CORE_FUNDAMENTALS', label: 'Core Fundamentals', hint: 'Stack internals' },
  { id: 'SCENARIO_TRADEOFFS', label: 'Scenario & Trade-offs', hint: 'Failure & scale design' },
  { id: 'DEBRIEF', label: 'Debrief', hint: 'Wrap-up & signal' },
];

const SCORE_LABELS: Record<string, string> = {
  technical_depth: 'Technical depth',
  resume_authenticity: 'Resume match',
  communication_clarity: 'Clarity',
  tradeoff_reasoning: 'Trade-offs',
};

export default function StageTracker({ state }: { state: InterviewState | null }) {
  const currentStage = state?.current_stage ?? 'WARMUP';
  const isEarlyTerm = currentStage === 'EARLY_TERMINATION' || Boolean(state?.ended_early);
  const rawIdx = STAGES.findIndex((s) => s.id === currentStage);
  const current = isEarlyTerm ? STAGES.length - 1 : rawIdx;

  const pace = state?.pace_mode ?? 'standard';
  const paceBadge =
    pace === 'terminated'
      ? { label: 'Ended Early', cls: 'border-rose-500/30 bg-rose-500/10 text-rose-300' }
      : pace === 'accelerated'
      ? { label: 'Accelerated Depth', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' }
      : { label: 'Standard Pace', cls: 'border-white/10 bg-elevated text-zinc-400' };

  const topicsCovered = state?.topics_covered ?? [];
  const runningScores = state?.running_scores ?? {};
  const followUpDepth = state?.follow_up_depth ?? 0;
  const maxFollowUps = state?.max_follow_ups ?? 2;

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-white/[0.08] bg-surface p-4">
        <div className="mb-3 flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Interview Stages</span>
          <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium ${paceBadge.cls}`}>
            {paceBadge.label}
          </span>
        </div>

        <ol className="space-y-1.5">
          {STAGES.map((s, i) => {
            const active = i === current;
            const done = current > -1 && i < current && !isEarlyTerm;
            const skipped = isEarlyTerm && i > 0 && i < STAGES.length - 1 && !topicsCovered.some((t) => t?.stage === s.id);
            return (
              <li
                key={s.id}
                aria-current={active ? 'step' : undefined}
                className={`rounded-xl border px-3 py-2 transition-colors ${
                  active
                    ? isEarlyTerm
                      ? 'border-rose-500/40 bg-rose-500/10'
                      : 'border-emerald-500/40 bg-emerald-500/10'
                    : 'border-transparent bg-transparent'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-mono ${
                        active
                          ? isEarlyTerm
                            ? 'bg-rose-400 text-zinc-950 font-semibold'
                            : 'bg-emerald-400 text-zinc-950 font-semibold'
                          : done
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : 'border border-white/15 text-zinc-500'
                      }`}
                    >
                      {done ? '✓' : i + 1}
                    </span>
                    <span
                      className={`text-xs font-medium ${
                        active ? 'text-white' : done ? 'text-zinc-400' : skipped ? 'text-zinc-600 line-through' : 'text-zinc-500'
                      }`}
                    >
                      {s.label}
                    </span>
                  </div>
                  {active && (
                    <span className={`text-[10px] font-mono ${isEarlyTerm ? 'text-rose-300' : 'text-emerald-300'}`}>
                      {isEarlyTerm ? 'EARLY WRAP' : 'ACTIVE'}
                    </span>
                  )}
                </div>
                {active && (
                  <p className="mt-1 pl-6 text-[11px] text-zinc-400">
                    {isEarlyTerm ? state?.early_termination_reason || 'Concluding session early' : s.hint}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-surface p-4 text-xs">
        <div className="flex items-center justify-between text-zinc-400">
          <span>Topics evaluated: <strong className="text-zinc-200">{topicsCovered.length}</strong></span>
          <span>Follow-up: <strong className="text-zinc-200">{followUpDepth}/{maxFollowUps}</strong></span>
        </div>

        {state?.credibility_flag && (
          <div className="mt-2.5 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-300">
            Resume credibility warning triggered
          </div>
        )}

        <div className="mt-3.5 space-y-2.5">
          {Object.entries(SCORE_LABELS).map(([key, label]) => {
            const v = runningScores[key] ?? 0;
            return (
              <div key={key}>
                <div className="flex justify-between text-[11px] text-zinc-400">
                  <span>{label}</span>
                  <span className="font-mono text-zinc-300">{v > 0 ? `${v.toFixed(1)}/10` : '—'}</span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      v > 0 && v <= 3 ? 'bg-rose-400' : 'bg-emerald-400'
                    }`}
                    style={{ width: `${Math.min(100, (v / 10) * 100)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
