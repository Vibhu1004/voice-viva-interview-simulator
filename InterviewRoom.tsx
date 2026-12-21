import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { useInterview } from '../hooks/useInterview';
import StageTracker from './StageTracker';
import Visualizer from './Visualizer';
import type { Scorecard, UploadResult } from '../types';

interface Props {
  session: UploadResult;
  voiceMuted: boolean;
  onFinished: (card: Scorecard) => void;
  onExit: () => void;
}

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function InterviewRoom({ session, voiceMuted, onFinished, onExit }: Props) {
  const {
    status,
    state,
    transcript,
    scorecard,
    error,
    muted,
    micUnavailable,
    speaking,
    analysers,
    end,
    toggleMute,
    sendTextReply,
  } = useInterview(session.session_id, voiceMuted);

  const [seconds, setSeconds] = useState(0);
  const [draft, setDraft] = useState('');
  const transcriptRef = useRef<HTMLDivElement>(null);
  const lastScrollTop = useRef(0);
  const [following, setFollowing] = useState(true);

  // Any upward scroll stops following, however small; reaching the bottom again resumes it.
  const handleScroll = () => {
    const el = transcriptRef.current;
    if (!el) return;
    const distanceToBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const movedUp = el.scrollTop < lastScrollTop.current;
    lastScrollTop.current = el.scrollTop;
    if (distanceToBottom <= 2) setFollowing(true);
    else if (movedUp) setFollowing(false);
  };

  useEffect(() => {
    const t = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);

  // Jump instead of animating: a smooth scroll restarted by every new word fights the user's own scrolling.
  useLayoutEffect(() => {
    const el = transcriptRef.current;
    if (following && el) el.scrollTop = el.scrollHeight;
  }, [transcript, following]);

  useEffect(() => { if (scorecard) onFinished(scorecard); }, [scorecard, onFinished]);

  const submitDraft = (e?: FormEvent) => {
    e?.preventDefault();
    if (!draft.trim() || status !== 'live') return;
    sendTextReply(draft);
    setDraft('');
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      submitDraft();
    }
  };

  if (status === 'error') {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/30 bg-surface p-6">
        <h2 className="text-xl font-semibold text-white">The interview could not continue</h2>
        <p role="alert" className="mt-2 text-sm text-zinc-300">{error}</p>
        <button
          type="button"
          onClick={onExit}
          className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Back to setup
        </button>
      </div>
    );
  }

  if (status === 'evaluating') {
    return (
      <div className="mx-auto max-w-lg py-24 text-center">
        <div className="mx-auto mb-5 h-10 w-10 animate-spin rounded-full border-2 border-emerald-500/30 border-t-emerald-400" />
        <h2 className="text-2xl font-semibold text-white">Generating your scorecard</h2>
        <p className="mt-2 text-sm text-zinc-400">
          Reviewing the full transcript, resume defense, and technical trade-offs...
        </p>
      </div>
    );
  }

  const endedEarly = Boolean(state?.ended_early || state?.current_stage === 'EARLY_TERMINATION');
  const statusText =
    status === 'connecting'
      ? 'Connecting to interviewer...'
      : endedEarly
      ? 'Wrapping up interview early'
      : voiceMuted
      ? 'Text-only mode (interviewer voice muted)'
      : muted
      ? 'Microphone muted · Type or unmute to reply'
      : speaking
      ? 'Interviewer speaking · Speak or type to interrupt'
      : 'Listening for your response';

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      {/* Left / Main Control & Stage Column */}
      <div className="space-y-4">
        <div className="rounded-2xl border border-white/[0.08] bg-surface p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-white">{session.target_role}</p>
              <p className="text-xs capitalize text-zinc-400">{session.difficulty} calibration</p>
            </div>
            <span className="rounded-md border border-white/10 bg-studio px-2.5 py-1 font-mono text-xs text-zinc-300">
              {fmt(seconds)}
            </span>
          </div>
          <p className="mt-3 flex items-center gap-2 text-xs text-zinc-300">
            <span
              className={`h-2 w-2 rounded-full ${
                status === 'connecting'
                  ? 'bg-amber-400 animate-pulse'
                  : endedEarly
                  ? 'bg-rose-400'
                  : speaking
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-sky-400'
              }`}
            />
            {statusText}
          </p>
        </div>

        <Visualizer
          analysers={analysers}
          speaking={speaking}
          voiceMuted={voiceMuted}
          micMuted={muted}
          endedEarly={endedEarly}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={toggleMute}
            disabled={micUnavailable}
            aria-pressed={muted}
            className={`rounded-xl border px-3 py-2.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              muted
                ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20'
                : 'border-white/10 bg-surface text-zinc-200 hover:border-white/20 hover:bg-elevated'
            }`}
          >
            {micUnavailable ? 'Mic Unavailable' : muted ? 'Unmute Mic' : 'Mute Mic'}
          </button>
          <button
            type="button"
            onClick={end}
            disabled={status !== 'live'}
            className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            End & Evaluate
          </button>
        </div>

        <StageTracker state={state} />
      </div>

      {/* Right Column: Live Chat-Bubble Transcript + Hybrid Text Input */}
      <section className="flex h-[calc(100vh-9.5rem)] min-h-[34rem] flex-col overflow-hidden rounded-2xl border border-white/[0.08] bg-surface">
        <div className="flex items-center justify-between border-b border-white/[0.08] px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-white">Live Transcript</h2>
            <p className="text-xs text-zinc-400">
              {micUnavailable
                ? 'Microphone unavailable — respond using the text bar below.'
                : 'Speak aloud or type below at any point.'}
            </p>
          </div>
          {voiceMuted && (
            <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 font-mono text-[10px] text-amber-300">
              AUDIO MUTED
            </span>
          )}
        </div>

        <div className="relative min-h-0 flex-1">
        <div
          ref={transcriptRef}
          onScroll={handleScroll}
          className="h-full space-y-4 overflow-y-auto px-5 py-5"
          aria-live="polite"
          aria-label="Live transcript"
        >
          {transcript.length === 0 && (
            <div className="flex h-full items-center justify-center text-center">
              <p className="max-w-sm text-sm text-zinc-500">
                The interviewer will greet you shortly. Responses from both voice and typed replies appear here.
              </p>
            </div>
          )}

          {transcript.map((t) => {
            const isYou = t.role === 'candidate';
            const isPlaceholder = t.text === '...';
            return (
              <div key={t.id} className={`flex flex-col ${isYou ? 'items-end' : 'items-start'}`}>
                <div className="mb-1 flex items-center gap-2 px-1">
                  <span className={`text-[11px] font-medium ${isYou ? 'text-sky-300' : 'text-emerald-400'}`}>
                    {isYou ? 'You' : 'Alex · Interviewer'}
                  </span>
                  {isYou && t.source && !isPlaceholder && (
                    <span className="rounded border border-white/10 bg-studio px-1.5 py-0.2 font-mono text-[9px] uppercase text-zinc-400">
                      {t.source}
                    </span>
                  )}
                  {isPlaceholder && (
                    <span className="rounded border border-sky-500/30 bg-sky-500/10 px-1.5 py-0.2 font-mono text-[9px] uppercase text-sky-300 animate-pulse">
                      speaking...
                    </span>
                  )}
                </div>
                <div
                  className={`max-w-[85%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed ${
                    isYou
                      ? 'rounded-tr-sm border border-sky-500/25 bg-sky-500/10 text-zinc-100'
                      : 'rounded-tl-sm border border-white/[0.08] bg-elevated text-zinc-200'
                  } ${isPlaceholder ? 'italic text-zinc-400' : ''}`}
                >
                  {isPlaceholder ? 'You, speaking...' : t.text.trim()}
                </div>
              </div>
            );
          })}
        </div>

          {!following && (
            <div className="absolute inset-x-0 bottom-4 z-10 flex justify-center pointer-events-none">
              <button
                type="button"
                onClick={() => setFollowing(true)}
                className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-zinc-900/90 px-3.5 py-1.5 text-xs font-medium text-emerald-300 shadow-lg backdrop-blur-md transition-colors hover:bg-emerald-500/20 hover:text-emerald-200"
              >
                <span>↓ Jump to latest</span>
              </button>
            </div>
          )}
        </div>

        <form onSubmit={submitDraft} className="border-t border-white/[0.08] bg-studio/70 p-3.5">
          <div className="flex items-end gap-2.5">
            <textarea
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              disabled={status !== 'live'}
              placeholder="Type your answer (Enter to send, Shift+Enter for new line)..."
              className="max-h-28 min-h-[42px] flex-1 resize-none rounded-xl border border-white/10 bg-surface px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-emerald-500/60 focus:outline-none disabled:opacity-50"
            />
            <button
              type="submit"
              disabled={status !== 'live' || !draft.trim()}
              className="h-[42px] shrink-0 rounded-xl bg-emerald-500 px-4 text-sm font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
            >
              Send
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
