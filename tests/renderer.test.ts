// 에셋 시트 경로와 절차적 대체 경로를 모두 실행해 보는 렌더러 테스트.
// 호출을 기록하는 가짜 캔버스로, 시트가 있을 때와 없을 때 무엇을 그리는지 확인한다.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { Game } from '../src/core/game';
import type { Renderer as RendererT } from '../src/render/renderer';
import { Effects } from '../src/render/effects';
import { STAGES } from '../src/stages/index';

interface Call {
  name: string;
  args: unknown[];
}
interface FakeCanvas {
  width: number;
  height: number;
  style: Record<string, string>;
  calls: Call[];
  props: Record<string, unknown>;
  getContext(): CanvasRenderingContext2D;
}

let created: FakeCanvas[] = [];
let patternOk = true;

function fakeCanvas(): FakeCanvas {
  const calls: Call[] = [];
  const props: Record<string, unknown> = { globalAlpha: 1 };
  const gradient = { addColorStop() {} };
  const ctx = new Proxy(props, {
    get(t, prop) {
      if (typeof prop === 'symbol') return undefined;
      if (prop in t) return t[prop];
      return (...args: unknown[]) => {
        calls.push({ name: prop, args });
        if (prop === 'createLinearGradient' || prop === 'createRadialGradient') return gradient;
        if (prop === 'createPattern') return patternOk ? { pattern: true } : null;
        return undefined;
      };
    },
    set(t, prop, value) {
      t[prop as string] = value;
      if (prop === 'globalCompositeOperation' || prop === 'fillStyle') calls.push({ name: `set:${String(prop)}`, args: [value] });
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { width: 0, height: 0, style: {}, calls, props, getContext: () => ctx };
}

let Renderer: typeof RendererT;
let CELL: typeof import('../src/render/renderer').CELL;
const win = { innerWidth: 288, innerHeight: 480, devicePixelRatio: 1 };

beforeAll(async () => {
  Object.assign(globalThis, {
    window: win,
    document: { createElement: () => { const c = fakeCanvas(); created.push(c); return c; } },
  });
  ({ Renderer, CELL } = await import('../src/render/renderer'));
});

beforeEach(() => {
  created = [];
  patternOk = true;
  Object.assign(win, { innerWidth: 288, innerHeight: 480, devicePixelRatio: 1 });
});

const SHEET = { sheet: true } as unknown as CanvasImageSource;

function make() {
  const canvas = fakeCanvas();
  const r = new Renderer(canvas as unknown as HTMLCanvasElement);
  const names = () => canvas.calls.map((c) => c.name);
  const images = () => canvas.calls.filter((c) => c.name === 'drawImage');
  const reset = () => { canvas.calls.length = 0; };
  return { canvas, r, names, images, reset };
}

/** 시트에서 잘라 낸 칸 번호들 (스프라이트 캔버스에 그린 drawImage 의 원본 좌표로 역산) */
function cutCells(): number[] {
  const out: number[] = [];
  for (const c of created) {
    for (const call of c.calls) {
      if (call.name !== 'drawImage' || call.args[0] !== SHEET) continue;
      const [, sx, sy, sw, sh] = call.args as number[];
      expect([sw, sh]).toEqual([128, 128]);
      out.push((sy / 128) * 8 + sx / 128);
    }
  }
  return out;
}

describe('Renderer 에셋 시트', () => {
  it('정상: 시트가 없으면 절차적으로 그리고 아이콘은 false 를 돌려준다', () => {
    const { r, names, images, reset } = make();
    expect(r.hasSheet).toBe(false);
    expect(created.length).toBe(8); // 색마다 절차적 버블 스프라이트
    expect(cutCells()).toEqual([]);
    reset();
    r.beginFrame();
    expect(names()).toContain('createLinearGradient');
    expect(images().length).toBe(0);
    expect(r.icon('star', 10, 10, 16)).toBe(false);
    reset();
    r.playfield(new Game(STAGES[0]), 0, 2, 0);
    expect(names()).toContain('arc'); // 받침·리벳·조준 점
    expect(names()).toContain('setLineDash'); // 경계선
    r.hud(1, 0, 5, false, 0, 3, 'ready');
  });

  it('정상: setSheet 뒤에는 버블·배경·판·아이콘을 시트에서 그린다', () => {
    const { r, canvas, names, images, reset } = make();
    created = [];
    r.setSheet(SHEET);
    expect(r.hasSheet).toBe(true);
    // 버블 8색(칸 0~7)과 배경 타일을 미리 잘라 둔다
    expect(cutCells().sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, CELL.bg]);
    reset();
    r.beginFrame();
    expect(images().length).toBe(1); // 미리 만든 배경 한 장
    expect(names()).not.toContain('createLinearGradient');

    created = [];
    reset();
    const game = new Game(STAGES[0]);
    r.playfield(game, 0, 2, 0);
    r.hud(1, 0, 5, false, 0, 3, 'ready');
    const cut = new Set(cutCells());
    for (const cell of [CELL.wall, CELL.ceiling, CELL.deadline, CELL.aimDot, CELL.base, CELL.arrow, CELL.pause, CELL.left, CELL.right]) {
      expect(cut.has(cell), `칸 ${cell}`).toBe(true);
    }
    expect(names()).not.toContain('setLineDash');
    expect(names()).not.toContain('arc');
    // 벽: 좌우 2줄 × 30칸
    const wall = created.find((c) => c.calls.some((k) => k.name === 'drawImage' && k.args[1] === (CELL.wall % 8) * 128 && k.args[2] === 2 * 128));
    expect(images().filter((c) => c.args[0] === wall).length).toBe(60);

    // 같은 칸을 다시 그릴 때는 캐시를 쓴다
    created = [];
    r.playfield(game, 0.1, 2, 0);
    r.hud(1, 0, 5, false, 0, 3, 'ready');
    expect(created.length).toBe(0);
    expect(canvas.props.globalAlpha).toBe(1); // 알파를 되돌려 놓는다
  });

  it('정상: 아이콘은 중심 기준으로 그리고 알파 0 이하는 그리지 않되 true 다', () => {
    const { r, images, reset } = make();
    r.setSheet(SHEET);
    reset();
    expect(r.icon('lock', 100, 50, 20)).toBe(true);
    expect(images()[0].args.slice(1)).toEqual([90, 40, 20, 20]);
    reset();
    expect(r.icon('lock', 100, 50, 20, 0)).toBe(true);
    expect(images().length).toBe(0);
    // 버튼: 아이콘이 있으면 글자를 그리지 않는다
    reset();
    r.button({ id: 'mute', x: 0, y: 0, w: 36, h: 22, label: 'SND', icon: 'soundOn', enabled: true });
    expect(images().length).toBe(1);
    r.button({ id: 'locked', x: 0, y: 0, w: 36, h: 22, label: '5', enabled: false, locked: true });
    expect(images().length).toBe(2);
  });

  it('정상: 터짐과 입자는 버블 색으로 물들인 스프라이트를 쓴다', () => {
    const { r, images, reset } = make();
    r.setSheet(SHEET);
    created = [];
    reset();
    r.pop(50, 50, 2, 0); // 첫 장 + 아직 보이는 버블
    expect(images().length).toBe(2);
    expect(cutCells()).toEqual([CELL.pop]);
    const tinted = created[0].calls.map((c) => c.name);
    expect(tinted).toContain('set:globalCompositeOperation');
    expect(created[0].props.globalCompositeOperation).toBe('source-in');
    expect(tinted).toContain('fillRect');
    reset();
    r.pop(50, 50, 2, 0.99); // 마지막 장, 버블은 이미 사라짐
    expect(images().length).toBe(1);
    expect(cutCells()).toContain(CELL.pop + 7);
    r.pop(50, 50, 2, 5); // 범위를 넘는 진행도는 마지막 장으로 고정
    r.pop(50, 50, 2, -1);
    expect(Math.max(...cutCells())).toBe(CELL.pop + 7);
    // 입자는 크기가 달라져도 스프라이트를 한 장만 만든다
    created = [];
    for (const radius of [3, 4, 5]) r.spark(10, 10, 1, radius, 0.5);
    expect(created.length).toBe(1);
    expect(cutCells()).toEqual([CELL.spark]);
    // 색이 다르면 따로 만든다
    r.spark(10, 10, 3, 4, 0.5);
    expect(created.length).toBe(2);
  });

  it('정상: 시트가 없을 때 터짐·입자는 버블 스프라이트로 대신한다', () => {
    const { r, images, reset } = make();
    reset();
    r.pop(50, 50, 0, 0.5);
    r.spark(50, 50, 0, 4, 0.5);
    expect(images().length).toBe(2);
    reset();
    r.pop(50, 50, 0, 1); // 완전히 사라진 뒤
    r.spark(50, 50, 0, 4, 0);
    expect(images().length).toBe(0);
  });

  it('엣지: 스프라이트는 원본 칸(128px)보다 크게 만들지 않고, 크기가 바뀌면 다시 만든다', () => {
    const { r } = make();
    r.setSheet(SHEET);
    Object.assign(win, { innerWidth: 2880, innerHeight: 4800, devicePixelRatio: 3 });
    created = [];
    r.resize();
    const sprites = created.filter((c) => c.calls.some((k) => k.name === 'drawImage' && k.args[0] === SHEET));
    expect(sprites.length).toBe(9);
    for (const c of sprites) expect(c.width).toBeLessThanOrEqual(128);
    expect(Math.max(...sprites.map((c) => c.width))).toBe(128);
    // 아주 작은 화면에서도 0 크기 캔버스를 만들지 않는다
    Object.assign(win, { innerWidth: 1, innerHeight: 1, devicePixelRatio: 1 });
    created = [];
    r.resize();
    r.icon('star', 0, 0, 0.001);
    for (const c of created) expect(c.width).toBeGreaterThanOrEqual(1);
  });

  it('엣지: 패턴을 만들 수 없으면 배경만 그라디언트로 돌아간다', () => {
    patternOk = false;
    const { r, names, images, reset } = make();
    r.setSheet(SHEET);
    reset();
    r.beginFrame();
    expect(names()).toContain('createLinearGradient');
    expect(images().length).toBe(0);
    expect(r.icon('star', 10, 10, 16)).toBe(true);
  });

  it('엣지: setSheet(null) 은 절차적 그리기로 되돌린다', () => {
    const { r, names, reset } = make();
    r.setSheet(SHEET);
    r.setSheet(null);
    expect(r.hasSheet).toBe(false);
    expect(r.icon('star', 10, 10, 16)).toBe(false);
    reset();
    r.beginFrame();
    expect(names()).toContain('createLinearGradient');
  });

  it('정상: Effects.draw 는 시트 유무와 관계없이 그려진다', () => {
    const cells = [0, 1, 2].map((col) => ({ row: 0, col, color: 0 as const }));
    for (const withSheet of [false, true]) {
      const { r, images, reset } = make();
      if (withSheet) r.setSheet(SHEET);
      const fx = new Effects(7);
      fx.handle({ type: 'pop', cells, ceilingOffset: 0 });
      fx.handle({ type: 'drop', cells, ceilingOffset: 0 });
      fx.update(1 / 60);
      reset();
      fx.draw(r);
      expect(images().length).toBeGreaterThanOrEqual(fx.count);
    }
  });
});
