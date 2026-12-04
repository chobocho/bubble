import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { verifyRelease } from '../scripts/verify-release.mjs';

// 10KB 를 넘는 인라인 스크립트를 가진 정상 산출물 픽스처
const BIG_SCRIPT = `<script type="module">${'let a=1;'.repeat(2000)}</script>`;
const FAVICON = '<link rel="icon" type="image/png" href="data:image/png;base64,iVBORw0KGgo=">';
const GOOD_HTML = `<!doctype html><html><head>${FAVICON}<style>body{}</style></head><body>${BIG_SCRIPT}</body></html>`;

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'verify-release-'));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('verifyRelease', () => {
  it('정상: 인라인 스크립트만 가진 단일 index.html 은 통과한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML);
    const r = verifyRelease(dir);
    expect(r.errors).toEqual([]);
    expect(r.size).toBe(Buffer.byteLength(GOOD_HTML));
  });

  it('엣지: release 디렉터리가 없으면 실패한다', () => {
    expect(verifyRelease(join(dir, 'missing')).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 빈 디렉터리는 실패한다', () => {
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: index.html 외 파일이 있으면 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML);
    mkdirSync(join(dir, 'assets'));
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 외부 script src 는 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML + '<script type="module" src="/assets/a.js"></script>');
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 외부 link href 는 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML + '<link rel="stylesheet" href="a.css">');
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 작은따옴표·따옴표 없는 외부 link href 도 실패한다', () => {
    for (const link of ["<link rel='stylesheet' href='a.css'>", '<link rel=stylesheet href=a.css>', '<link rel="icon" href="/favicon.ico">']) {
      writeFileSync(join(dir, 'index.html'), GOOD_HTML + link);
      expect(verifyRelease(dir).errors, link).toContain('외부 <link href> 참조가 있습니다');
    }
  });

  it('엣지: 인라인 파비콘이 없으면 실패한다', () => {
    const noIcon = GOOD_HTML.replace(FAVICON, '');
    writeFileSync(join(dir, 'index.html'), noIcon);
    expect(verifyRelease(dir).errors.some((e) => e.includes('파비콘'))).toBe(true);
    // data URI 라도 rel="icon" 이 아니거나 이미지가 아니면 파비콘으로 치지 않는다
    for (const link of ['<link rel="stylesheet" href="data:text/css;base64,AA==">', '<link rel="icon" href="data:text/plain;base64,AA==">']) {
      writeFileSync(join(dir, 'index.html'), noIcon + link);
      expect(verifyRelease(dir).errors.some((e) => e.includes('파비콘')), link).toBe(true);
    }
    // href 없는 link 는 외부 참조가 아니다
    writeFileSync(join(dir, 'index.html'), GOOD_HTML + '<link rel="preconnect">');
    expect(verifyRelease(dir).errors).toEqual([]);
  });

  it('엣지: url(http 참조는 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML + '<style>a{background:url(https://x/y.png)}</style>');
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 상대 경로 동적 import 는 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), GOOD_HTML + '<script>import("./chunk.js")</script>');
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 인라인 스크립트가 10KB 이하이면 실패한다', () => {
    writeFileSync(join(dir, 'index.html'), '<html><script>let a=1;</script></html>');
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });

  it('엣지: 2MB 이상이면 실패한다', () => {
    const huge = `<html><script>${'x'.repeat(2 * 1024 * 1024)}</script></html>`;
    writeFileSync(join(dir, 'index.html'), huge);
    expect(verifyRelease(dir).errors.length).toBeGreaterThan(0);
  });
});
