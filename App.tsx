import { Component, useState } from 'react';
import type { ReactNode } from 'react';
import UploadPanel from './components/UploadPanel';
import InterviewRoom from './components/InterviewRoom';
import ScorecardView from './components/ScorecardView';
import type { Scorecard, UploadResult } from './types';

type Phase =
  | { name: 'setup' }
  | { name: 'interview'; session: UploadResult }
  | { name: 'scorecard'; session: UploadResult; card: Scorecard };

interface ErrorBoundaryProps {
  children: ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class InterviewErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  public state: ErrorBoundaryState = {
    hasError: false,
    error: null,
  };

  public static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  public render() {
    if (this.state.hasError) {
      return (
        <div className="mx-auto max-w-lg rounded-2xl border border-rose-500/30 bg-surface p-6 text-left">
          <h2 className="text-xl font-semibold text-white">Interview Room Error</h2>
          <p role="alert" className="mt-2 text-sm text-rose-300 font-mono">
            {this.state.error?.message || 'An unexpected error occurred in the interview room.'}
          </p>
          <button
            type="button"
            onClick={() => {
              this.setState({ hasError: false, error: null });
              this.props.onReset?.();
            }}
            className="mt-5 rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
          >
            Back to setup
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}

export default function App() {
  const [phase, setPhase] = useState<Phase>({ name: 'setup' });
  const [voiceMuted, setVoiceMuted] = useState(false);

  return (
    <div className="min-h-screen bg-studio text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-white/[0.08] bg-studio/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10">
              <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 shadow-[0_0_10px_rgba(16,185,129,0.8)]" />
            </div>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-100">Voice Viva</h1>
              <p className="text-xs text-zinc-400">Adaptive Technical Interview Studio</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {phase.name === 'interview' && (
              <button
                type="button"
                onClick={() => setVoiceMuted((v) => !v)}
                aria-pressed={voiceMuted}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  voiceMuted
                    ? 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20'
                    : 'border-white/10 bg-elevated text-zinc-300 hover:border-white/20 hover:text-white'
                }`}
              >
                <span className={`h-2 w-2 rounded-full ${voiceMuted ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                {voiceMuted ? 'Text-Only Mode (Audio Muted)' : 'Mute Audio / Text-Only Mode'}
              </button>
            )}
            <span className="hidden rounded-full border border-white/10 bg-surface px-2.5 py-1 font-mono text-[11px] text-zinc-400 sm:inline-block">
              GEMINI LIVE
            </span>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-5 py-8">
        {phase.name === 'setup' && (
          <UploadPanel
            onStart={(session) => {
              setVoiceMuted(false);
              setPhase({ name: 'interview', session });
            }}
          />
        )}
        {phase.name === 'interview' && (
          <InterviewErrorBoundary onReset={() => setPhase({ name: 'setup' })}>
            <InterviewRoom
              session={phase.session}
              voiceMuted={voiceMuted}
              onFinished={(card) => setPhase({ name: 'scorecard', session: phase.session, card })}
              onExit={() => setPhase({ name: 'setup' })}
            />
          </InterviewErrorBoundary>
        )}
        {phase.name === 'scorecard' && (
          <ScorecardView card={phase.card} onRestart={() => setPhase({ name: 'setup' })} />
        )}
      </main>
    </div>
  );
}
