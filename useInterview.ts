import { useCallback, useEffect, useRef, useState } from 'react';
import { MicCapture, PcmPlayer } from '../lib/audio';
import type { InterviewState, Scorecard, TranscriptEntry } from '../types';

export type Status = 'connecting' | 'live' | 'evaluating' | 'done' | 'error';
export interface Analysers { mic?: AnalyserNode; ai?: AnalyserNode }

const BARGE_IN_RMS = 0.12; // local, instant playback cut-off when the user starts talking over the interviewer
const BARGE_IN_CHUNKS = 7; // ~150 ms at 1024-sample (~21 ms) audio frames
const KEEPALIVE_MS = 20000;

/** The server tags each fragment with its entry and turn, so late transcription still lands in the right bubble. */
function applyFragment(prev: TranscriptEntry[], msg: TranscriptEntry): TranscriptEntry[] {
  const { id, turn, role, text, source } = msg;
  if (prev.some((t) => t.id === id)) {
    return prev.map((t) => (t.id === id ? { ...t, text: t.text + text } : t));
  }
  const order = (t: TranscriptEntry) => t.turn * 2 + (t.role === 'interviewer' ? 1 : 0);
  return [...prev, { id, turn, role, text, source }].sort((a, b) => order(a) - order(b));
}

export function useInterview(sessionId: string, voiceMuted = false) {
  const [status, setStatus] = useState<Status>('connecting');
  const [state, setState] = useState<InterviewState | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [scorecard, setScorecard] = useState<Scorecard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [muted, setMutedState] = useState(false);
  const [micUnavailable, setMicUnavailable] = useState(false);
  const [speaking, setSpeaking] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const micRef = useRef<MicCapture | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const mutedRef = useRef(false);
  const voiceMutedRef = useRef(voiceMuted);
  const statusRef = useRef<Status>('connecting');
  const analysers = useRef<Analysers>({});

  useEffect(() => {
    voiceMutedRef.current = voiceMuted;
    playerRef.current?.setMuted(voiceMuted);
    if (voiceMuted) setSpeaking(false);
  }, [voiceMuted]);

  const updateStatus = (s: Status) => {
    statusRef.current = s;
    setStatus(s);
  };

  useEffect(() => {
    const player = new PcmPlayer();
    player.setMuted(voiceMutedRef.current);
    playerRef.current = player;
    analysers.current.ai = player.analyser;

    const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${window.location.host}/ws/interview/${sessionId}`);
    ws.binaryType = 'arraybuffer';
    wsRef.current = ws;

    let gotScorecard = false;
    const showScorecard = (card: Scorecard) => {
      // Let the interviewer finish the closing remarks before switching screens.
      const tick = () => {
        if (player.isPlaying()) {
          window.setTimeout(tick, 300);
        } else {
          setScorecard(card);
          updateStatus('done');
        }
      };
      window.setTimeout(tick, 400);
    };

    ws.onopen = async () => {
      try {
        const mic = new MicCapture();
        let loud = 0;
        await mic.start((pcm, rms) => {
          if (mutedRef.current) {
            // Send silence, so the interviewer can still tell that the last answer has ended.
            if (ws.readyState === WebSocket.OPEN) ws.send(new ArrayBuffer(pcm.byteLength));
            return;
          }
          if (ws.readyState === WebSocket.OPEN) ws.send(pcm);
          if (player.isPlaying() && rms > BARGE_IN_RMS) {
            loud += 1;
            if (loud >= BARGE_IN_CHUNKS) {
              player.bargeIn();
              loud = 0;
              setSpeaking(false);
              if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'barge_in' }));
            }
          } else {
            loud = 0;
          }
        });
        micRef.current = mic;
        analysers.current.mic = mic.analyser;
      } catch {
        // Allow text-only participation even if mic permission is blocked or unavailable.
        mutedRef.current = true;
        setMutedState(true);
        setMicUnavailable(true);
      }
    };

    ws.onmessage = (ev: MessageEvent) => {
      if (ev.data instanceof ArrayBuffer) {
        player.enqueue(ev.data);
        return;
      }
      const msg = JSON.parse(ev.data as string);
      switch (msg.type) {
        case 'status':
          if (msg.status === 'evaluating') micRef.current?.stop();
          updateStatus(msg.status === 'evaluating' ? 'evaluating' : 'live');
          break;
        case 'state':
          setState(msg as InterviewState);
          break;
        case 'transcript':
          setTranscript((prev) => applyFragment(prev, msg as TranscriptEntry));
          break;
        case 'interrupt':
          player.clearInterrupt();
          setSpeaking(false);
          break;
        case 'debrief_complete':
          micRef.current?.stop();
          break;
        case 'scorecard':
          micRef.current?.stop();
          gotScorecard = true;
          showScorecard(msg.data as Scorecard);
          break;
        case 'error':
          setError(msg.message);
          if (statusRef.current !== 'evaluating') updateStatus('error');
          break;
        case 'pong':
          break;
      }
    };

    ws.onclose = () => {
      if (!gotScorecard && statusRef.current !== 'done' && statusRef.current !== 'error') {
        setError((e) => e ?? 'The connection closed unexpectedly.');
        updateStatus('error');
      }
    };

    const speakingTimer = window.setInterval(() => setSpeaking(player.isPlaying()), 150);
    const keepaliveTimer = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
    }, KEEPALIVE_MS);

    return () => {
      window.clearInterval(speakingTimer);
      window.clearInterval(keepaliveTimer);
      micRef.current?.stop();
      player.close();
      ws.onclose = null;
      ws.close();
    };
  }, [sessionId]);

  const sendTextReply = useCallback((raw: string) => {
    const text = raw.trim();
    const ws = wsRef.current;
    if (!text || !ws || ws.readyState !== WebSocket.OPEN) return;
    if (playerRef.current?.isPlaying()) {
      playerRef.current.bargeIn();
      setSpeaking(false);
    }
    ws.send(JSON.stringify({ type: 'text', text }));
  }, []);

  const end = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    playerRef.current?.stop();
    micRef.current?.stop();
    ws.send(JSON.stringify({ type: 'end' }));
    updateStatus('evaluating');
  }, []);

  const toggleMute = useCallback(() => {
    if (micUnavailable) return;
    mutedRef.current = !mutedRef.current;
    setMutedState(mutedRef.current);
  }, [micUnavailable]);

  return { status, state, transcript, scorecard, error, muted, micUnavailable, speaking, analysers, end, toggleMute, sendTextReply };
}
