// 효과음. gamemaker 의 '버블 슈터' 에셋 묶음으로 만든 WAV 샘플을 재생하고,
// 샘플이 없거나 읽지 못한 소리는 OscillatorNode + GainNode 엔벨로프 합성음으로 대신한다.
// 브라우저 자동재생 정책 때문에 AudioContext 는 첫 사용자 제스처(unlock) 안에서만 만들거나 resume 한다.

export type SfxName =
  | 'fire' | 'bounce' | 'stick' | 'pop' | 'popBig' | 'drop' | 'ceiling' | 'warn' | 'clear' | 'gameover' | 'click' | 'help';

export interface Tone {
  /** 시작 주파수 (Hz) */
  freq: number;
  /** 끝 주파수 — 지정하면 지수 램프로 미끄러진다 */
  to?: number;
  /** 길이 (초) */
  dur: number;
  /** 최대 음량 (0..0.5, 여러 음이 겹쳐도 클리핑되지 않도록 낮게 유지) */
  gain: number;
  type: OscillatorType;
  /** 효과음 시작 기준 지연 (초) */
  delay?: number;
}

/** 샘플을 쓸 수 없을 때의 대체 합성음 */
export const SFX: Record<SfxName, Tone[]> = {
  fire: [{ freq: 520, to: 880, dur: 0.09, gain: 0.12, type: 'square' }],
  bounce: [{ freq: 300, to: 220, dur: 0.05, gain: 0.1, type: 'triangle' }],
  stick: [{ freq: 180, to: 120, dur: 0.07, gain: 0.16, type: 'sine' }],
  pop: [
    { freq: 660, to: 990, dur: 0.08, gain: 0.14, type: 'triangle' },
    { freq: 990, to: 1320, dur: 0.08, gain: 0.1, type: 'triangle', delay: 0.05 },
  ],
  popBig: [
    { freq: 660, to: 990, dur: 0.08, gain: 0.14, type: 'triangle' },
    { freq: 880, to: 1320, dur: 0.08, gain: 0.12, type: 'triangle', delay: 0.06 },
    { freq: 1175, to: 1760, dur: 0.12, gain: 0.1, type: 'triangle', delay: 0.12 },
  ],
  drop: [{ freq: 700, to: 140, dur: 0.35, gain: 0.12, type: 'sawtooth' }],
  ceiling: [
    { freq: 110, to: 70, dur: 0.25, gain: 0.25, type: 'square' },
    { freq: 90, to: 55, dur: 0.25, gain: 0.2, type: 'sine', delay: 0.04 },
  ],
  warn: [
    { freq: 880, dur: 0.07, gain: 0.08, type: 'square' },
    { freq: 880, dur: 0.09, gain: 0.08, type: 'square', delay: 0.11 },
  ],
  clear: [
    { freq: 523.25, dur: 0.12, gain: 0.14, type: 'square' },
    { freq: 659.25, dur: 0.12, gain: 0.14, type: 'square', delay: 0.12 },
    { freq: 783.99, dur: 0.12, gain: 0.14, type: 'square', delay: 0.24 },
    { freq: 1046.5, dur: 0.3, gain: 0.14, type: 'square', delay: 0.36 },
  ],
  gameover: [
    { freq: 392, to: 370, dur: 0.22, gain: 0.14, type: 'triangle' },
    { freq: 330, to: 311, dur: 0.22, gain: 0.14, type: 'triangle', delay: 0.24 },
    { freq: 262, to: 131, dur: 0.6, gain: 0.14, type: 'triangle', delay: 0.48 },
  ],
  click: [{ freq: 700, to: 1050, dur: 0.05, gain: 0.1, type: 'sine' }],
  help: [
    { freq: 1318.5, dur: 0.12, gain: 0.12, type: 'sine' },
    { freq: 1975.5, dur: 0.2, gain: 0.1, type: 'sine', delay: 0.08 },
  ],
};

export const SFX_NAMES = Object.keys(SFX) as SfxName[];

/** 디코딩한 PCM. samples 는 -1..1 로 정규화한 첫 채널이다. */
export interface Pcm {
  sampleRate: number;
  samples: Float32Array;
}

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/**
 * 비압축 16비트 PCM WAV 를 읽는다. 지원하지 않는 형식이거나 잘린 파일이면 null.
 * decodeAudioData 는 비동기라 재생 준비 시점을 다루기 번거로우므로, 형식이 정해진 샘플을 직접 읽어 동기로 버퍼를 만든다.
 */
export function parseWav(bytes: Uint8Array): Pcm | null {
  if (bytes.length < 12 || ascii(bytes, 0) !== 'RIFF' || ascii(bytes, 8) !== 'WAVE') return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let sampleRate = 0;
  let channels = 0;
  let pos = 12;
  while (pos + 8 <= bytes.length) {
    const id = ascii(bytes, pos);
    const size = view.getUint32(pos + 4, true);
    const body = pos + 8;
    if (id === 'fmt ') {
      if (size < 16 || body + 16 > bytes.length) return null;
      // PCM(1), 16비트만 지원한다
      if (view.getUint16(body, true) !== 1 || view.getUint16(body + 14, true) !== 16) return null;
      channels = view.getUint16(body + 2, true);
      sampleRate = view.getUint32(body + 4, true);
      // 브라우저 AudioBuffer 가 보장하는 표본화 주파수 범위
      if (channels < 1 || sampleRate < 8000 || sampleRate > 96000) return null;
    } else if (id === 'data') {
      if (channels === 0) return null;
      const frames = Math.floor(Math.min(size, bytes.length - body) / (2 * channels));
      if (frames === 0) return null;
      const samples = new Float32Array(frames);
      for (let i = 0; i < frames; i++) samples[i] = view.getInt16(body + i * 2 * channels, true) / 32768;
      return { sampleRate, samples };
    }
    // 청크는 짝수 바이트로 정렬된다
    pos = body + size + (size & 1);
  }
  return null;
}

/** base64 data URI 의 본문 바이트. data URI 가 아니거나 base64 가 깨졌으면 null. */
export function dataUriBytes(uri: string): Uint8Array | null {
  const m = /^data:[^,]*;base64,(.*)$/s.exec(uri);
  if (!m) return null;
  try {
    const bin = atob(m[1]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** AudioContext 중 실제로 쓰는 부분 — 테스트에서 가짜를 주입하기 위함 */
export interface AudioContextLike {
  state: AudioContextState;
  currentTime: number;
  destination: AudioNode;
  resume(): Promise<void>;
  createOscillator(): OscillatorNode;
  createGain(): GainNode;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
}

/** 지수 램프는 0 을 목표로 할 수 없으므로 사실상 무음인 작은 값까지 내린다 */
const SILENT = 0.0001;
const ATTACK = 0.005;
/** 샘플 재생 음량. 샘플은 최댓값 0.45~0.8 로 정규화돼 있어, 여러 소리가 겹쳐도 깨지지 않게 낮춘다. */
export const SAMPLE_GAIN = 0.45;

export class Sfx {
  muted = false;
  private ctx: AudioContextLike | null = null;
  private failed = false;
  private readonly factory: () => AudioContextLike | null;
  private readonly samples: Partial<Record<SfxName, string>>;
  private buffers: Partial<Record<SfxName, AudioBuffer>> = {};

  /** @param samples 효과음 이름 → WAV data URI. 빠졌거나 읽지 못한 소리는 합성음(SFX)으로 낸다. */
  constructor(factory: () => AudioContextLike | null, samples: Partial<Record<SfxName, string>> = {}) {
    this.factory = factory;
    this.samples = samples;
  }

  /** 샘플 버퍼가 준비된 효과음 수 (디버그·테스트용) */
  get sampleCount(): number {
    return Object.keys(this.buffers).length;
  }

  /** 사용자 제스처 핸들러 안에서 호출한다. 최초 1회 컨텍스트를 만들고, 일시정지 상태면 resume 한다. */
  unlock(): void {
    if (this.failed) return;
    try {
      if (!this.ctx) {
        this.ctx = this.factory();
        if (!this.ctx) {
          this.failed = true;
          return;
        }
        this.decodeSamples(this.ctx);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => undefined);
    } catch {
      // 오디오를 지원하지 않거나 정책상 막힌 환경 — 소리 없이 게임은 계속된다
      this.failed = true;
      this.ctx = null;
    }
  }

  /** 샘플마다 따로 시도해, 하나가 깨져도 나머지는 샘플로 재생한다. O(전체 표본 수), 최초 1회. */
  private decodeSamples(ctx: AudioContextLike): void {
    for (const name of SFX_NAMES) {
      const uri = this.samples[name];
      if (uri === undefined) continue;
      try {
        const bytes = dataUriBytes(uri);
        const pcm = bytes && parseWav(bytes);
        if (!pcm) continue;
        const buf = ctx.createBuffer(1, pcm.samples.length, pcm.sampleRate);
        buf.getChannelData(0).set(pcm.samples);
        this.buffers[name] = buf;
      } catch {
        // 이 소리만 합성음으로 대체한다
      }
    }
  }

  play(name: SfxName): void {
    const ctx = this.ctx;
    if (this.muted || !ctx || ctx.state !== 'running') return;
    try {
      const buffer = this.buffers[name];
      if (buffer) this.playSample(ctx, buffer);
      else this.playTones(ctx, SFX[name]);
    } catch {
      // 재생 실패는 게임 진행에 영향을 주지 않도록 무시한다
    }
  }

  private playSample(ctx: AudioContextLike, buffer: AudioBuffer): void {
    const src = ctx.createBufferSource();
    const gain = ctx.createGain();
    src.buffer = buffer;
    gain.gain.setValueAtTime(SAMPLE_GAIN, ctx.currentTime);
    src.connect(gain).connect(ctx.destination);
    src.start(ctx.currentTime);
  }

  private playTones(ctx: AudioContextLike, tones: Tone[]): void {
    const now = ctx.currentTime;
    for (const t of tones) {
      const start = now + (t.delay ?? 0);
      const end = start + t.dur;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = t.type;
      osc.frequency.setValueAtTime(t.freq, start);
      if (t.to !== undefined) osc.frequency.exponentialRampToValueAtTime(t.to, end);
      // 짧은 어택 후 지수 감쇠 — 시작/끝에서 딸깍 소리가 나지 않게 한다
      gain.gain.setValueAtTime(SILENT, start);
      gain.gain.linearRampToValueAtTime(t.gain, start + ATTACK);
      gain.gain.exponentialRampToValueAtTime(SILENT, end);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(end + 0.02);
    }
  }
}
