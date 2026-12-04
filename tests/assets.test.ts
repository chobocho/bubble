import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FILES, SOUNDS, syncAssets } from '../scripts/sync-assets.mjs';

const ASSETS = fileURLToPath(new URL('../src/assets/', import.meta.url));
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sync-assets-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function makePack(skip?: string): string {
  const pack = join(dir, 'pack');
  for (const [from] of FILES) {
    if (from === skip) continue;
    mkdirSync(dirname(join(pack, from)), { recursive: true });
    writeFileSync(join(pack, from), `content of ${from}`);
  }
  return pack;
}

describe('syncAssets', () => {
  it('정상: 시트·효과음 12종·파비콘을 평평하게 복사한다', () => {
    const out = join(dir, 'out', 'assets');
    const copied = syncAssets(makePack(), out);
    expect(copied.length).toBe(14);
    expect(readdirSync(out).sort()).toEqual([...copied].sort());
    expect(readFileSync(join(out, 'bb_pop.wav'), 'utf8')).toBe('content of assets/sounds/bb_pop.wav');
    expect(readFileSync(join(out, 'favicon.png'), 'utf8')).toBe('content of favicon.png');
    // 다시 돌리면 덮어쓴다
    writeFileSync(join(out, 'favicon.png'), 'stale');
    syncAssets(join(dir, 'pack'), out);
    expect(readFileSync(join(out, 'favicon.png'), 'utf8')).toBe('content of favicon.png');
  });

  it('엣지: 파일이 하나라도 없으면 아무것도 복사하지 않고 실패한다', () => {
    const out = join(dir, 'out');
    expect(() => syncAssets(makePack('assets/sounds/bb_help.wav'), out)).toThrow(/bb_help\.wav/);
    expect(existsSync(out)).toBe(false);
    expect(() => syncAssets(join(dir, 'missing'), out)).toThrow();
    expect(existsSync(out)).toBe(false);
  });
});

describe('src/assets', () => {
  it('정상: sync-assets 가 가져오는 파일이 모두 저장소에 있고 PNG/WAV 머리가 맞다', () => {
    expect(SOUNDS.length).toBe(12);
    for (const [, name] of FILES) {
      const bytes = readFileSync(join(ASSETS, name));
      const head = bytes.subarray(0, 4).toString('latin1');
      expect(head, name).toBe(name.endsWith('.png') ? '\x89PNG' : 'RIFF');
    }
  });

  it('정상: 파비콘은 64×64 PNG 이고 단일 HTML 에 넣기에 충분히 작다', () => {
    const png = readFileSync(join(ASSETS, 'favicon.png'));
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([64, 64]);
    expect(png.length).toBeLessThan(16 * 1024);
  });
});
