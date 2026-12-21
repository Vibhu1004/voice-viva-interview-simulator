import { useRef, useState } from 'react';
import type { UploadResult } from '../types';

interface Props { onStart: (session: UploadResult) => void }

const DIFFICULTIES = [
  { id: 'junior', label: 'Junior', desc: 'Fundamentals & project ownership' },
  { id: 'mid', label: 'Mid-level', desc: 'Architecture & trade-offs' },
  { id: 'senior', label: 'Senior', desc: 'Scale, failure modes & depth' },
] as const;

export default function UploadPanel({ onStart }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [role, setRole] = useState('');
  const [difficulty, setDifficulty] = useState('mid');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<UploadResult | null>(null);
  const [dragging, setDragging] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const analyze = async () => {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.append('file', file);
      form.append('target_role', role);
      form.append('difficulty', difficulty);
      const res = await fetch('/api/upload-resume', { method: 'POST', body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.detail ?? `Upload failed (${res.status})`);
      setResult(body as UploadResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Upload failed.');
    } finally {
      setBusy(false);
    }
  };

  if (result) {
    const p = result.profile;
    return (
      <section className="mx-auto max-w-4xl space-y-6">
        <div className="rounded-2xl border border-white/[0.08] bg-surface p-6 sm:p-8">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 font-mono text-[11px] font-medium text-emerald-300">
                PROFILE EXTRACTED
              </span>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                {p.candidate_name ? `Ready for ${p.candidate_name}'s interview` : 'Your interview dossier is ready'}
              </h2>
              <p className="mt-1.5 text-sm text-zinc-400">{p.headline || 'Resume analyzed and calibrated.'}</p>
            </div>
            <div className="flex gap-2">
              <span className="rounded-md border border-white/10 bg-elevated px-2.5 py-1 text-xs font-medium text-zinc-300">
                {result.target_role}
              </span>
              <span className="rounded-md border border-white/10 bg-elevated px-2.5 py-1 font-mono text-xs uppercase text-emerald-300">
                {result.difficulty}
              </span>
            </div>
          </div>

          {p.warmup_highlight && (
            <div className="mt-5 rounded-xl border border-emerald-500/20 bg-emerald-500/5 px-4 py-3 text-sm text-zinc-300">
              <span className="font-mono text-xs uppercase tracking-wider text-emerald-400">Opening Focus: </span>
              {p.warmup_highlight}
            </div>
          )}

          <div className="mt-6 grid gap-5 md:grid-cols-2">
            <div className="rounded-xl border border-white/[0.08] bg-studio/70 p-4">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                Resume Claims Under Review ({p.probe_targets.length})
              </h3>
              <ul className="mt-3 space-y-3">
                {p.probe_targets.map((t) => (
                  <li key={t.topic + t.claim} className="border-l-2 border-emerald-500/50 pl-3">
                    <p className="text-sm font-medium text-zinc-100">{t.topic}</p>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{t.claim}</p>
                  </li>
                ))}
              </ul>
            </div>

            <div className="space-y-4">
              <div className="rounded-xl border border-white/[0.08] bg-studio/70 p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Detected Stack</h3>
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {p.skills.slice(0, 18).map((s) => (
                    <span key={s} className="rounded-md border border-white/[0.08] bg-elevated px-2 py-0.5 text-xs text-zinc-300">
                      {s}
                    </span>
                  ))}
                </div>
              </div>

              {(p.experience.length > 0 || p.projects.length > 0) && (
                <div className="rounded-xl border border-white/[0.08] bg-studio/70 p-4">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Experience & Projects</h3>
                  <ul className="mt-2.5 space-y-2 text-xs text-zinc-400">
                    {p.experience.slice(0, 2).map((ex, i) => (
                      <li key={i} className="flex items-baseline justify-between gap-2">
                        <span className="font-medium text-zinc-200">{ex.role} · {ex.company}</span>
                        <span className="shrink-0 font-mono text-[11px] text-zinc-500">{ex.duration}</span>
                      </li>
                    ))}
                    {p.projects.slice(0, 2).map((pr, i) => (
                      <li key={`p-${i}`}>
                        <span className="font-medium text-zinc-200">{pr.name}:</span> {pr.claimed_architecture}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-white/[0.08] pt-5">
            <p className="max-w-xl text-xs leading-relaxed text-zinc-400">
              Speak naturally or type responses anytime. Use headphones in a quiet space for optimal voice barge-in, or toggle Text-Only Mode in the header.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setResult(null)}
                className="rounded-lg border border-white/10 bg-elevated px-4 py-2.5 text-sm font-medium text-zinc-300 transition-colors hover:border-white/20 hover:text-white"
              >
                Change resume
              </button>
              <button
                type="button"
                onClick={() => onStart(result)}
                className="rounded-lg bg-emerald-500 px-5 py-2.5 text-sm font-semibold text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.25)] transition-colors hover:bg-emerald-400"
              >
                Start live interview
              </button>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="mx-auto max-w-2xl">
      <div className="mb-8 text-center">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-surface px-3 py-1 font-mono text-[11px] text-zinc-400">
          VOICE + TEXT TECHNICAL INTERVIEW
        </span>
        <h2 className="mt-4 text-3xl font-semibold tracking-tight text-white sm:text-4xl">
          Practice the interview you will actually get
        </h2>
        <p className="mt-2.5 text-sm leading-relaxed text-zinc-400 sm:text-base">
          Upload your resume. An adaptive senior interviewer probes your real claims, escalates on mastery, and generates an actionable debrief.
        </p>
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-surface p-6 shadow-2xl shadow-black/40 sm:p-7">
        <div
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) setFile(f); }}
          className={`rounded-xl border border-dashed px-6 py-9 text-center transition-colors ${
            dragging
              ? 'border-emerald-400 bg-emerald-500/10'
              : 'border-white/15 bg-studio/60 hover:border-white/25'
          }`}
        >
          <input ref={inputRef} type="file" accept=".pdf,.txt" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-elevated text-zinc-300">
            <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.8}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 16V4m0 0-4 4m4-4 4 4M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
            </svg>
          </div>
          {file ? (
            <p className="text-sm font-medium text-emerald-300">{file.name}</p>
          ) : (
            <p className="text-sm text-zinc-300">Drop your PDF or TXT resume here</p>
          )}
          <p className="mt-1 text-xs text-zinc-500">Max 5 MB · Text-based PDF or TXT</p>
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="mt-4 rounded-lg border border-white/10 bg-elevated px-3.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:bg-zinc-800"
          >
            {file ? 'Choose another file' : 'Browse files'}
          </button>
        </div>

        <div className="mt-6 space-y-5">
          <label className="block">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Target Role (optional)</span>
            <input
              value={role}
              onChange={(e) => setRole(e.target.value)}
              placeholder="e.g. Senior Backend Engineer, Distributed Systems"
              className="mt-2 w-full rounded-lg border border-white/10 bg-studio px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 focus:border-emerald-500/60 focus:outline-none"
            />
          </label>

          <div>
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Calibration Level</span>
            <div className="mt-2 grid gap-2.5 sm:grid-cols-3">
              {DIFFICULTIES.map((d) => {
                const selected = difficulty === d.id;
                return (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDifficulty(d.id)}
                    aria-pressed={selected}
                    className={`rounded-xl border p-3 text-left transition-all ${
                      selected
                        ? 'border-emerald-500/60 bg-emerald-500/10 text-white'
                        : 'border-white/[0.08] bg-studio/60 text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    }`}
                  >
                    <p className="text-sm font-medium">{d.label}</p>
                    <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">{d.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {error && (
          <p role="alert" className="mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-sm text-rose-300">
            {error}
          </p>
        )}

        <button
          type="button"
          onClick={analyze}
          disabled={!file || busy}
          className="mt-6 w-full rounded-lg bg-emerald-500 px-5 py-3 text-sm font-semibold text-zinc-950 shadow-[0_0_20px_rgba(16,185,129,0.2)] transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? 'Analyzing resume & building probe plan...' : 'Analyze resume'}
        </button>
      </div>
    </section>
  );
}
