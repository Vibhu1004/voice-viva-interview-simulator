import type { DimensionScore, Scorecard } from '../types';

const REC_STYLE: Record<Scorecard['recommendation'], string> = {
  'Strong Hire': 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300',
  'Lean Hire': 'border-sky-500/40 bg-sky-500/15 text-sky-300',
  'Needs Prep': 'border-amber-500/40 bg-amber-500/15 text-amber-300',
  'No Hire — Ended Early': 'border-rose-500/40 bg-rose-500/15 text-rose-300',
};

function Ring({ value, endedEarly }: { value: number; endedEarly: boolean }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const stroke = endedEarly ? '#F43F5E' : value >= 80 ? '#10B981' : value >= 60 ? '#38BDF8' : '#F59E0B';
  return (
    <svg viewBox="0 0 128 128" className="h-32 w-32 shrink-0" role="img" aria-label={`Overall score ${value} out of 100`}>
      <circle cx="64" cy="64" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="9" />
      <circle
        cx="64"
        cy="64"
        r={r}
        fill="none"
        stroke={stroke}
        strokeWidth="9"
        strokeLinecap="round"
        strokeDasharray={`${(value / 100) * c} ${c}`}
        transform="rotate(-90 64 64)"
      />
      <text x="64" y="68" textAnchor="middle" fill="#FAFAFA" fontSize="32" fontWeight="600">
        {value}
      </text>
      <text x="64" y="85" textAnchor="middle" fill="#71717A" fontSize="11">
        / 100
      </text>
    </svg>
  );
}

function Dimension({ label, dim }: { label: string; dim: DimensionScore }) {
  const barColor = dim.score >= 75 ? 'bg-emerald-400' : dim.score >= 50 ? 'bg-sky-400' : 'bg-rose-400';
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-surface p-5">
      <div className="flex items-baseline justify-between">
        <h3 className="text-sm font-medium text-zinc-200">{label}</h3>
        <span className="font-mono text-lg font-semibold text-white">{dim.score}</span>
      </div>
      <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
        <div className={`h-full rounded-full ${barColor}`} style={{ width: `${dim.score}%` }} />
      </div>
      <p className="mt-3 text-xs leading-relaxed text-zinc-400">{dim.summary}</p>
    </div>
  );
}

export default function ScorecardView({ card, onRestart }: { card: Scorecard; onRestart: () => void }) {
  const recClass = REC_STYLE[card.recommendation] ?? REC_STYLE['Needs Prep'];

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-12">
      {/* Verdict Banner */}
      <section className="rounded-2xl border border-white/[0.08] bg-surface p-6 sm:p-8">
        <div className="flex flex-wrap items-center gap-6 sm:gap-8">
          <Ring value={card.overall_score} endedEarly={card.ended_early} />
          <div className="min-w-[16rem] flex-1">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${recClass}`}>
                {card.recommendation}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-1 font-mono text-[11px] ${
                  card.ended_early
                    ? 'border-rose-500/30 bg-rose-500/10 text-rose-300'
                    : 'border-white/10 bg-elevated text-zinc-300'
                }`}
              >
                {card.ended_early ? 'Ended Early' : 'Completed Full-Length'}
              </span>
            </div>

            {card.ended_early && card.early_termination_reason && (
              <p className="mt-2.5 text-xs font-medium text-rose-300">
                Early termination trigger: {card.early_termination_reason}
              </p>
            )}

            <p className="mt-3 text-sm leading-relaxed text-zinc-300 sm:text-base">{card.headline_summary}</p>
          </div>
        </div>
      </section>

      {/* Four Dimensions */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Dimension label="Technical Depth" dim={card.technical_depth} />
        <Dimension label="Resume Authenticity" dim={card.resume_authenticity} />
        <Dimension label="Communication Clarity" dim={card.communication_clarity} />
        <Dimension label="Trade-off Reasoning" dim={card.tradeoff_reasoning} />
      </section>

      {/* Where to Improve & Actionable Roadmap */}
      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border border-white/[0.08] bg-surface p-5">
          <h3 className="text-sm font-semibold text-emerald-300">Strengths Observed</h3>
          {card.strengths.length === 0 ? (
            <p className="mt-2.5 text-xs text-zinc-500">Insufficient verified strengths recorded in this session.</p>
          ) : (
            <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-zinc-300">
              {card.strengths.map((s, i) => <li key={i}>{s}</li>)}
            </ul>
          )}
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-surface p-5">
          <h3 className="text-sm font-semibold text-amber-300">Where to Improve (Technical Gaps)</h3>
          <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-zinc-300">
            {card.focus_areas.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
        </div>

        {card.unverified_resume_claims?.length > 0 && (
          <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-5">
            <h3 className="text-sm font-semibold text-rose-300">Resume Claims You Failed to Defend</h3>
            <ul className="mt-3 list-disc space-y-1.5 pl-4 text-sm text-zinc-300">
              {card.unverified_resume_claims.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
        )}

        {card.study_topics?.length > 0 && (
          <div className={`rounded-2xl border border-white/[0.08] bg-surface p-5 ${card.unverified_resume_claims?.length ? '' : 'md:col-span-2'}`}>
            <h3 className="text-sm font-semibold text-sky-300">Concrete Study Roadmap Before Your Next Interview</h3>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2">
              {card.study_topics.map((topic, i) => (
                <li key={i} className="flex items-start gap-2 rounded-lg border border-white/[0.06] bg-studio/70 px-3 py-2 text-xs text-zinc-300">
                  <span className="mt-0.5 font-mono text-sky-400">0{i + 1}</span>
                  <span>{topic}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Question-by-Question Breakdown */}
      <section className="space-y-3">
        <h2 className="text-xl font-semibold tracking-tight text-white">Question-by-Question Breakdown</h2>
        {card.question_review.length === 0 && (
          <p className="rounded-xl border border-white/[0.08] bg-surface p-4 text-sm text-zinc-400">
            No substantive questions were captured for review.
          </p>
        )}
        <div className="space-y-3">
          {card.question_review.map((q, i) => {
            const scoreBadge =
              q.score >= 7
                ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                : q.score >= 4
                ? 'border-amber-500/30 bg-amber-500/15 text-amber-300'
                : 'border-rose-500/30 bg-rose-500/15 text-rose-300';
            return (
              <details key={i} className="group rounded-2xl border border-white/[0.08] bg-surface" open={i === 0}>
                <summary className="flex cursor-pointer list-none items-start justify-between gap-4 px-5 py-4">
                  <div>
                    <p className="font-mono text-[11px] uppercase tracking-wider text-zinc-500">
                      {q.stage.replace(/_/g, ' ')}
                    </p>
                    <p className="mt-1 text-sm font-medium text-zinc-100">{q.question}</p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2.5 py-0.5 font-mono text-xs font-semibold ${scoreBadge}`}>
                    {q.score}/10
                  </span>
                </summary>
                <div className="space-y-3 border-t border-white/[0.08] px-5 py-4 text-sm">
                  <p className="text-zinc-300">
                    <span className="font-semibold text-zinc-100">Your answer: </span>
                    {q.candidate_answer_summary}
                  </p>
                  <p className="text-zinc-300">
                    <span className="font-semibold text-emerald-400">What worked: </span>
                    {q.did_well}
                  </p>
                  <p className="text-zinc-300">
                    <span className="font-semibold text-rose-400">What went wrong / missing: </span>
                    {q.what_was_missing}
                  </p>
                  <blockquote className="rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-3.5 text-zinc-300">
                    <span className="block font-mono text-[11px] uppercase tracking-wider text-emerald-400">
                      Ideal Senior-Level Answer
                    </span>
                    <p className="mt-1 leading-relaxed">{q.stronger_answer_example}</p>
                  </blockquote>
                </div>
              </details>
            );
          })}
        </div>
      </section>

      <div className="flex flex-wrap gap-3 pt-2">
        <button
          type="button"
          onClick={onRestart}
          className="rounded-xl bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Start another interview
        </button>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-xl border border-white/10 bg-surface px-4 py-2.5 text-sm font-medium text-zinc-200 hover:border-white/20 hover:bg-elevated"
        >
          Print / Save PDF
        </button>
      </div>
    </div>
  );
}
