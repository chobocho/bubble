// gamemaker 의 '버블 슈터' 에셋 묶음 결과물을 src/assets 로 복사한다.
//
//   (gamemaker 저장소에서)  python tools/make_bubble_pack.py <묶음 폴더> --size 128
//   (이 저장소에서)         npm run sync:assets -- <묶음 폴더>
//
// 그림 시트 1장, 효과음 12종, 파비콘을 가져온다. 하나라도 없으면 아무것도 복사하지 않고 실패한다.
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SOUNDS = [
  'bb_fire', 'bb_bounce', 'bb_stick', 'bb_pop', 'bb_pop_big', 'bb_drop', 'bb_ceiling', 'bb_warn', 'bb_clear',
  'bb_gameover', 'bb_click', 'bb_help',
];

/** 묶음 폴더 기준 원본 경로 → src/assets 의 파일 이름 */
export const FILES = [
  ['assets/images/bubble_tiles_128.png', 'bubble_tiles_128.png'],
  ...SOUNDS.map((s) => [`assets/sounds/${s}.wav`, `${s}.wav`]),
  ['favicon.png', 'favicon.png'],
];

/**
 * @param {string} packDir make_bubble_pack.py 의 출력 폴더
 * @param {string} outDir 복사할 폴더
 * @returns {string[]} 복사한 파일 이름
 */
export function syncAssets(packDir, outDir) {
  const missing = FILES.filter(([from]) => !existsSync(join(packDir, from))).map(([from]) => from);
  if (missing.length > 0) throw new Error(`묶음 폴더에 없는 파일: ${missing.join(', ')}`);
  mkdirSync(outDir, { recursive: true });
  for (const [from, to] of FILES) copyFileSync(join(packDir, from), join(outDir, to));
  return FILES.map(([, to]) => to);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const packDir = process.argv[2];
  if (!packDir) {
    console.error('사용법: node scripts/sync-assets.mjs <make_bubble_pack.py 출력 폴더>');
    process.exit(1);
  }
  try {
    const out = resolve(fileURLToPath(new URL('..', import.meta.url)), 'src', 'assets');
    const copied = syncAssets(resolve(packDir), out);
    console.log(`sync-assets: ${copied.length}개 파일 → ${out}`);
  } catch (e) {
    console.error(`FAIL: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
