export const MIC_RATE = 16000; // what Gemini Live expects for input
export const PLAY_RATE = 24000; // what Gemini Live returns

const WORKLET_SOURCE = `
class CaptureProcessor extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Float32Array(1024); this.n = 0; }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    for (let i = 0; i < ch.length; i++) {
      this.buf[this.n++] = ch[i];
      if (this.n === this.buf.length) { this.port.postMessage(this.buf.slice(0)); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('capture-processor', CaptureProcessor);
`;

/** Box-average downsample from the device rate to 16 kHz, returned as little-endian PCM16. */
function toPcm16(input: Float32Array, ratio: number): Int16Array {
  const outLen = Math.floor(input.length / ratio);
  const out = new Int16Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const s = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export class MicCapture {
  private ctx?: AudioContext;
  private stream?: MediaStream;
  private node?: AudioWorkletNode;
  analyser?: AnalyserNode;

  async start(onChunk: (pcm16: ArrayBuffer, rms: number) => void): Promise<void> {
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    this.ctx = new AudioContext();
    await this.ctx.resume();
    const url = URL.createObjectURL(new Blob([WORKLET_SOURCE], { type: 'application/javascript' }));
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);

    const source = this.ctx.createMediaStreamSource(this.stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.node = new AudioWorkletNode(this.ctx, 'capture-processor');
    const ratio = this.ctx.sampleRate / MIC_RATE;

    this.node.port.onmessage = (e: MessageEvent<Float32Array>) => {
      const f32 = e.data;
      let sq = 0;
      for (let i = 0; i < f32.length; i++) sq += f32[i] * f32[i];
      const rms = Math.sqrt(sq / f32.length);
      const pcm = toPcm16(f32, ratio);
      onChunk(pcm.buffer as ArrayBuffer, rms);
    };

    // The worklet must be part of a rendered graph, so route it through a silent gain node.
    const silent = this.ctx.createGain();
    silent.gain.value = 0;
    source.connect(this.analyser);
    source.connect(this.node);
    this.node.connect(silent).connect(this.ctx.destination);
  }

  stop(): void {
    this.node?.port.close();
    this.node?.disconnect();
    this.stream?.getTracks().forEach((t) => t.stop());
    void this.ctx?.close();
    this.analyser = undefined;
  }
}

const BARGE_IN_TAIL_GAP_MS = 350;
const BARGE_IN_MAX_SUPPRESS_MS = 1500;

/** Gapless streaming PCM16 player with instant cancellation (used for barge-in). */
export class PcmPlayer {
  private ctx = new AudioContext();
  private sources = new Set<AudioBufferSourceNode>();
  private nextTime = 0;
  private suppressingTail = false;
  private bargeInAt = 0;
  private lastDroppedAt = 0;
  private muted = false;
  readonly analyser: AnalyserNode;

  constructor() {
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.connect(this.ctx.destination);
    void this.ctx.resume();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stop();
  }

  enqueue(pcm16: ArrayBuffer): void {
    if (this.muted) return;
    if (this.suppressingTail) {
      const now = performance.now();
      if (now - this.lastDroppedAt > BARGE_IN_TAIL_GAP_MS || now - this.bargeInAt > BARGE_IN_MAX_SUPPRESS_MS) {
        this.suppressingTail = false;
      } else {
        this.lastDroppedAt = now;
        return;
      }
    }
    const sampleCount = Math.floor(pcm16.byteLength / 2);
    if (sampleCount === 0) return;
    if (this.ctx.state === 'suspended') void this.ctx.resume();
    const samples = new Int16Array(pcm16, 0, sampleCount);
    const f32 = new Float32Array(samples.length);
    for (let i = 0; i < samples.length; i++) f32[i] = samples[i] / 0x8000;
    const buffer = this.ctx.createBuffer(1, f32.length, PLAY_RATE);
    buffer.copyToChannel(f32, 0);
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this.analyser);
    const startAt = Math.max(this.ctx.currentTime + 0.03, this.nextTime);
    src.start(startAt);
    this.nextTime = startAt + buffer.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  isPlaying(): boolean {
    return this.sources.size > 0;
  }

  /** Local barge-in: clear queued audio now and drop leftover tail chunks from the interrupted turn. */
  bargeIn(): void {
    this.stop();
    const now = performance.now();
    this.suppressingTail = true;
    this.bargeInAt = now;
    this.lastDroppedAt = now;
  }

  /** Server confirmed interruption: stop anything queued and allow the next turn's audio. */
  clearInterrupt(): void {
    this.suppressingTail = false;
    this.stop();
  }

  /** Barge-in: drop everything that is queued or playing, right now. */
  stop(): void {
    this.sources.forEach((s) => {
      s.onended = null;
      try { s.stop(0); } catch { /* already stopped */ }
      try { s.disconnect(); } catch { /* already disconnected */ }
    });
    this.sources.clear();
    this.nextTime = 0;
  }

  close(): void {
    this.suppressingTail = false;
    this.stop();
    void this.ctx.close();
  }
}
