import { useEffect, useState } from 'react';
import type { MutableRefObject } from 'react';
import type { Analysers } from '../hooks/useInterview';

interface Props {
  analysers: MutableRefObject<Analysers>;
  speaking: boolean;
  voiceMuted: boolean;
  micMuted: boolean;
  endedEarly?: boolean;
}

function measureRms(an: AnalyserNode | undefined, buf: Uint8Array): number {
  if (!an) return 0;
  an.getByteTimeDomainData(buf);
  let sq = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = (buf[i] - 128) / 128;
    sq += v * v;
  }
  return Math.sqrt(sq / buf.length);
}

/** Circular interviewer studio avatar with reactive speaking ring and live mic meter. */
export default function Visualizer({ analysers, speaking, voiceMuted, micMuted, endedEarly }: Props) {
  const [aiLevel, setAiLevel] = useState(0);
  const [micLevel, setMicLevel] = useState(0);

  useEffect(() => {
    const buf = new Uint8Array(1024);
    let raf = 0;
    const tick = () => {
      const ai = voiceMuted ? 0 : measureRms(analysers.current.ai, buf);
      const mic = micMuted ? 0 : measureRms(analysers.current.mic, buf);
      setAiLevel((prev) => prev * 0.65 + Math.min(1, ai * 4.5) * 0.35);
      setMicLevel((prev) => prev * 0.65 + Math.min(1, mic * 5.0) * 0.35);
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [analysers, voiceMuted, micMuted]);

  const ringScale = 1 + aiLevel * 0.22;
  const outerScale = 1 + aiLevel * 0.38;

  return (
    <div className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.08] bg-surface px-6 py-7">
      <div className="relative flex h-36 w-36 items-center justify-center">
        <div
          className={`absolute inset-0 rounded-full transition-opacity duration-300 ${
            endedEarly ? 'bg-rose-500/15' : speaking ? 'bg-emerald-500/20' : 'bg-emerald-500/5'
          }`}
          style={{ transform: `scale(${outerScale})`, opacity: speaking ? 0.5 + aiLevel * 0.5 : 0.25 }}
        />
        <div
          className={`absolute inset-3 rounded-full border transition-colors ${
            endedEarly
              ? 'border-rose-400/50'
              : speaking
              ? 'border-emerald-400/70 shadow-[0_0_28px_rgba(16,185,129,0.35)]'
              : 'border-white/15'
          }`}
          style={{ transform: `scale(${ringScale})` }}
        />
        <div className="relative flex h-24 w-24 flex-col items-center justify-center rounded-full border border-white/15 bg-gradient-to-b from-zinc-800 to-zinc-950 shadow-inner">
          <span className="font-mono text-xs font-semibold tracking-widest text-emerald-400">ALEX</span>
          <span className="mt-0.5 text-[10px] text-zinc-400">
            {voiceMuted ? 'Text Mode' : speaking ? 'Speaking' : 'Listening'}
          </span>
        </div>
      </div>

      <div className="mt-5 w-full max-w-xs space-y-2">
        <div className="flex items-center justify-between text-[11px] text-zinc-400">
          <span className="font-mono uppercase tracking-wider">Mic Input</span>
          <span className="font-mono text-zinc-500">{micMuted ? 'MUTED' : 'ACTIVE'}</span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className={`h-full rounded-full transition-[width] duration-75 ${micMuted ? 'bg-zinc-600' : 'bg-sky-400'}`}
            style={{ width: `${Math.round((micMuted ? 0 : micLevel) * 100)}%` }}
          />
        </div>
      </div>
    </div>
  );
}
