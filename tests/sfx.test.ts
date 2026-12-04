import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { type AudioContextLike, dataUriBytes, parseWav, SAMPLE_GAIN, SFX, SFX_NAMES, Sfx, type SfxName } from '../src/audio/sfx';
import { SOUNDS } from '../scripts/sync-assets.mjs';

class FakeParam {
  calls: string[] = [];
  value = 0;
  setValueAtTime() { this.calls.push('set'); return this; }
  linearRampToValueAtTime() { this.calls.push('lin'); return this; }
  exponentialRampToValueAtTime() { this.calls.push('exp'); return this; }
}
class FakeCtx implements AudioContextLike {
  state: AudioContextState = 'suspended';
  currentTime = 0;
  destination = {} as AudioNode;
  oscillators = 0;
  sources = 0;
  buffers: Array<{ length: number; sampleRate: number; data: Float32Array }> = [];
  gains: FakeParam[] = [];
  failBuffers = false;
  resumed = 0;
  resume() { this.resumed++; this.state = 'running'; return Promise.resolve(); }
  createOscillator() {
    this.oscillators++;
    return { type: 'sine', frequency: new FakeParam(), connect: (n: unknown) => n, start() {}, stop() {} } as unknown as OscillatorNode;
  }
  createGain() {
    const gain = new FakeParam();
    this.gains.push(gain);
    return { gain, connect: (n: unknown) => n } as unknown as GainNode;
  }
  createBuffer(_channels: number, length: number, sampleRate: number) {
    if (this.failBuffers) throw new Error('no buffers');
    const data = new Float32Array(length);
    this.buffers.push({ length, sampleRate, data });
    return { length, sampleRate, getChannelData: () => data } as unknown as AudioBuffer;
  }
  createBufferSource() {
    this.sources++;
    return { buffer: null, connect: (n: unknown) => n, start() {} } as unknown as AudioBufferSourceNode;
  }
}

/** 16비트 PCM WAV 바이트를 만든다 (테스트 픽스처) */
function makeWav(samples: number[], opts: { rate?: number; channels?: number; format?: number; bits?: number; extraChunk?: boolean } = {}): Uint8Array {
  const { rate = 22050, channels = 1, format = 1, bits = 16, extraChunk = false } = opts;
  const extra = extraChunk ? 8 + 3 + 1 : 0; // 홀수 길이 청크 + 패딩 1바이트
  const dataLen = samples.length * 2;
  const buf = new ArrayBuffer(44 + extra + dataLen);
  const v = new DataView(buf);
  const str = (at: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(at + i, s.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + extra + dataLen, true); str(8, 'WAVE');
  str(12, 'fmt '); v.setUint32(16, 16, true); v.setUint16(20, format, true); v.setUint16(22, channels, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * channels * 2, true); v.setUint16(32, channels * 2, true); v.setUint16(34, bits, true);
  let pos = 36;
  if (extraChunk) { str(pos, 'LIST'); v.setUint32(pos + 4, 3, true); pos += 12; }
  str(pos, 'data'); v.setUint32(pos + 4, dataLen, true);
  samples.forEach((s, i) => v.setInt16(pos + 8 + i * 2, s, true));
  return new Uint8Array(buf);
}
const toUri = (bytes: Uint8Array) => `data:audio/wav;base64,${Buffer.from(bytes).toString('base64')}`;
const assetBytes = (stem: string) => new Uint8Array(readFileSync(new URL(`../src/assets/${stem}.wav`, import.meta.url)));

describe('SFX 테이블', () => {
  it('정상: 12개 효과음이 모두 정의되고 파라미터가 유효하다', () => {
    expect([...SFX_NAMES].sort()).toEqual([
      'bounce', 'ceiling', 'clear', 'click', 'drop', 'fire', 'gameover', 'help', 'pop', 'popBig', 'stick', 'warn',
    ]);
    for (const name of SFX_NAMES) {
      expect(SFX[name].length).toBeGreaterThan(0);
      for (const t of SFX[name]) {
        expect(t.freq).toBeGreaterThan(0);
        expect(t.dur).toBeGreaterThan(0);
        expect(t.gain).toBeGreaterThan(0);
        expect(t.gain).toBeLessThanOrEqual(0.5);
        expect(t.delay ?? 0).toBeGreaterThanOrEqual(0);
        if (t.to !== undefined) expect(t.to).toBeGreaterThan(0);
      }
    }
  });
});

describe('Sfx', () => {
  it('엣지: 사용자 제스처(unlock) 전에는 AudioContext 를 만들지 않는다', () => {
    let created = 0;
    const sfx = new Sfx(() => { created++; return new FakeCtx(); });
    sfx.play('pop');
    expect(created).toBe(0);
  });
  it('정상: unlock 은 컨텍스트를 한 번만 만들고 resume 한다', () => {
    let created = 0;
    const ctx = new FakeCtx();
    const sfx = new Sfx(() => { created++; return ctx; });
    sfx.unlock();
    sfx.unlock();
    expect(created).toBe(1);
    expect(ctx.resumed).toBeGreaterThanOrEqual(1);
    sfx.play('clear');
    expect(ctx.oscillators).toBe(SFX.clear.length);
  });
  it('엣지: 음소거 중에는 소리를 내지 않는다', () => {
    const ctx = new FakeCtx();
    const sfx = new Sfx(() => ctx);
    sfx.unlock();
    sfx.muted = true;
    sfx.play('fire');
    expect(ctx.oscillators).toBe(0);
    sfx.muted = false;
    sfx.play('fire');
    expect(ctx.oscillators).toBe(SFX.fire.length);
  });
  it('엣지: 컨텍스트 생성이 실패해도 예외 없이 무음으로 동작한다', () => {
    const sfx = new Sfx(() => { throw new Error('no audio'); });
    expect(() => { sfx.unlock(); sfx.play('pop'); }).not.toThrow();
  });
  it('엣지: 팩토리가 null 이면(미지원 브라우저) 무음', () => {
    const sfx = new Sfx(() => null);
    expect(() => { sfx.unlock(); sfx.play('pop'); }).not.toThrow();
  });
});

describe('parseWav', () => {
  it('정상: 16비트 모노 PCM 을 -1..1 로 읽는다', () => {
    const pcm = parseWav(makeWav([0, 16384, -32768, 32767]));
    expect(pcm?.sampleRate).toBe(22050);
    expect(Array.from(pcm?.samples ?? [])).toEqual([0, 0.5, -1, 32767 / 32768]);
  });
  it('정상: 스테레오는 첫 채널만 읽고, 모르는 청크(홀수 길이 포함)는 건너뛴다', () => {
    const stereo = parseWav(makeWav([100, 9999, 200, 9999], { channels: 2 }));
    expect(Array.from(stereo?.samples ?? [])).toEqual([100 / 32768, 200 / 32768]);
    const skipped = parseWav(makeWav([1, 2, 3], { extraChunk: true }));
    expect(skipped?.samples.length).toBe(3);
  });
  it('정상: Uint8Array 가 큰 버퍼의 일부(byteOffset ≠ 0)여도 읽는다', () => {
    const wav = makeWav([7, 8]);
    const padded = new Uint8Array(wav.length + 5);
    padded.set(wav, 5);
    expect(parseWav(padded.subarray(5))?.samples.length).toBe(2);
  });
  it('엣지: 빈 입력·헤더 불일치·지원하지 않는 형식·잘린 파일은 null', () => {
    expect(parseWav(new Uint8Array(0))).toBeNull();
    expect(parseWav(new Uint8Array(64))).toBeNull();
    expect(parseWav(new TextEncoder().encode('RIFFxxxxWAVE'))).toBeNull();
    expect(parseWav(makeWav([1, 2], { format: 3 }))).toBeNull(); // float
    expect(parseWav(makeWav([1, 2], { bits: 8 }))).toBeNull();
    expect(parseWav(makeWav([1, 2], { channels: 0 }))).toBeNull();
    expect(parseWav(makeWav([1, 2], { rate: 100 }))).toBeNull();
    expect(parseWav(makeWav([1, 2], { rate: 1_000_000 }))).toBeNull();
    expect(parseWav(makeWav([]))).toBeNull(); // 표본 없음
    expect(parseWav(makeWav([1, 2, 3]).subarray(0, 30))).toBeNull(); // fmt 도중에 잘림
    const noFmt = makeWav([1, 2]);
    noFmt.set([0x6a, 0x75, 0x6e, 0x6b], 12); // 'fmt ' → 'junk'
    expect(parseWav(noFmt)).toBeNull();
  });
  it('엣지: data 청크가 선언보다 짧으면 있는 만큼만 읽는다', () => {
    const cut = makeWav([1, 2, 3, 4]).subarray(0, 44 + 5);
    expect(parseWav(cut)?.samples.length).toBe(2);
  });
});

describe('dataUriBytes', () => {
  it('정상: base64 data URI 를 바이트로 되돌린다', () => {
    expect(Array.from(dataUriBytes(toUri(new Uint8Array([0, 1, 254, 255]))) ?? [])).toEqual([0, 1, 254, 255]);
    expect(dataUriBytes('data:audio/wav;base64,')?.length).toBe(0);
  });
  it('엣지: data URI 가 아니거나 base64 가 깨졌으면 null', () => {
    expect(dataUriBytes('')).toBeNull();
    expect(dataUriBytes('/src/assets/bb_pop.wav')).toBeNull();
    expect(dataUriBytes('data:audio/wav,plain')).toBeNull();
    expect(dataUriBytes('data:audio/wav;base64,@@@@')).toBeNull();
  });
});

describe('에셋 효과음 (gamemaker 버블 슈터 묶음)', () => {
  it('정상: 12개 WAV 가 모두 22050Hz 로 읽히고 2초보다 짧다', () => {
    expect(SOUNDS.length).toBe(SFX_NAMES.length);
    for (const stem of SOUNDS) {
      const pcm = parseWav(assetBytes(stem));
      expect(pcm, stem).not.toBeNull();
      expect(pcm?.sampleRate, stem).toBe(22050);
      const secs = (pcm?.samples.length ?? 0) / 22050;
      expect(secs, stem).toBeGreaterThan(0.02);
      expect(secs, stem).toBeLessThan(2);
      const peak = (pcm?.samples ?? new Float32Array()).reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak, stem).toBeGreaterThan(0.3);
      expect(peak, stem).toBeLessThanOrEqual(1);
    }
  });
  it('정상: 앱이 쓰는 SOUND_URLS 는 모든 효과음 이름을 data URI 로 갖고 그대로 디코딩된다', async () => {
    const { SOUND_URLS, SHEET_URL } = await import('../src/assets/index');
    expect(Object.keys(SOUND_URLS).sort()).toEqual([...SFX_NAMES].sort());
    for (const name of SFX_NAMES) expect(parseWav(dataUriBytes(SOUND_URLS[name]) ?? new Uint8Array()), name).not.toBeNull();
    expect(dataUriBytes(SOUND_URLS.pop)).toEqual(assetBytes('bb_pop'));
    expect(dataUriBytes(SOUND_URLS.popBig)).toEqual(assetBytes('bb_pop_big'));
    expect(SHEET_URL.startsWith('data:image/png;base64,')).toBe(true);
    // PNG IHDR: 8열 4행, 한 칸 128px
    const png = dataUriBytes(SHEET_URL) ?? new Uint8Array();
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect([view.getUint32(16), view.getUint32(20)]).toEqual([8 * 128, 4 * 128]);
  });
});

describe('Sfx 샘플 재생', () => {
  const samples = (names: SfxName[]) => Object.fromEntries(names.map((n) => [n, toUri(makeWav([1000, -1000, 500]))]));

  it('정상: 샘플이 있는 소리는 버퍼로, 없는 소리는 합성음으로 낸다', () => {
    const ctx = new FakeCtx();
    const sfx = new Sfx(() => ctx, samples(['pop', 'clear']));
    expect(sfx.sampleCount).toBe(0); // unlock 전에는 디코딩하지 않는다
    sfx.unlock();
    sfx.unlock();
    expect(sfx.sampleCount).toBe(2);
    expect(ctx.buffers.map((b) => [b.length, b.sampleRate])).toEqual([[3, 22050], [3, 22050]]);
    expect(Array.from(ctx.buffers[0].data)).toEqual([1000 / 32768, -1000 / 32768, 500 / 32768]);
    sfx.play('pop');
    expect([ctx.sources, ctx.oscillators]).toEqual([1, 0]);
    expect(ctx.gains.at(-1)?.calls).toEqual(['set']);
    expect(SAMPLE_GAIN).toBeGreaterThan(0);
    expect(SAMPLE_GAIN).toBeLessThanOrEqual(0.5);
    sfx.play('fire');
    expect([ctx.sources, ctx.oscillators]).toEqual([1, SFX.fire.length]);
  });
  it('엣지: 깨진 샘플은 그 소리만 합성음으로 대체한다', () => {
    const ctx = new FakeCtx();
    const sfx = new Sfx(() => ctx, { ...samples(['pop']), fire: 'not-a-data-uri', drop: toUri(new Uint8Array(10)) });
    sfx.unlock();
    expect(sfx.sampleCount).toBe(1);
    sfx.play('fire');
    sfx.play('drop');
    expect(ctx.sources).toBe(0);
    expect(ctx.oscillators).toBe(SFX.fire.length + SFX.drop.length);
  });
  it('엣지: 버퍼를 만들 수 없는 환경에서도 합성음으로 동작한다', () => {
    const ctx = new FakeCtx();
    ctx.failBuffers = true;
    const sfx = new Sfx(() => ctx, samples(['pop']));
    expect(() => sfx.unlock()).not.toThrow();
    expect(sfx.sampleCount).toBe(0);
    sfx.play('pop');
    expect(ctx.oscillators).toBe(SFX.pop.length);
  });
  it('엣지: 음소거 중에는 샘플도 재생하지 않는다', () => {
    const ctx = new FakeCtx();
    const sfx = new Sfx(() => ctx, samples(['pop']));
    sfx.unlock();
    sfx.muted = true;
    sfx.play('pop');
    expect(ctx.sources).toBe(0);
  });
  it('정상: 실제 에셋 12종을 모두 버퍼로 만든다', () => {
    const ctx = new FakeCtx();
    const names: Record<string, SfxName> = { bb_pop_big: 'popBig' };
    const all = Object.fromEntries(SOUNDS.map((stem) => [names[stem] ?? stem.slice(3), toUri(assetBytes(stem))]));
    const sfx = new Sfx(() => ctx, all);
    sfx.unlock();
    expect(sfx.sampleCount).toBe(12);
    for (const name of SFX_NAMES) sfx.play(name);
    expect([ctx.sources, ctx.oscillators]).toEqual([12, 0]);
  });
});
