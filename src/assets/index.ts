// gamemaker 의 '버블 슈터' 기본 에셋 묶음으로 만든 그림 시트와 효과음.
// `python tools/make_bubble_pack.py <폴더> --size 128` (gamemaker) 의 결과를 scripts/sync-assets.mjs 로 복사한 것이다.
// `?inline` 으로 가져와 개발 서버와 빌드 모두에서 data URI 가 되므로 단일 HTML 에 그대로 담긴다.
import type { SfxName } from '../audio/sfx';
import bounce from './bb_bounce.wav?inline';
import ceiling from './bb_ceiling.wav?inline';
import clear from './bb_clear.wav?inline';
import click from './bb_click.wav?inline';
import drop from './bb_drop.wav?inline';
import fire from './bb_fire.wav?inline';
import gameover from './bb_gameover.wav?inline';
import help from './bb_help.wav?inline';
import pop from './bb_pop.wav?inline';
import popBig from './bb_pop_big.wav?inline';
import stick from './bb_stick.wav?inline';
import warn from './bb_warn.wav?inline';
import sheet from './bubble_tiles_128.png?inline';

/** 그림 시트 (8열 4행, 한 칸 128px) 의 data URI */
export const SHEET_URL: string = sheet;

/** 효과음 이름 → WAV data URI */
export const SOUND_URLS: Record<SfxName, string> = {
  fire, bounce, stick, pop, popBig, drop, ceiling, warn, clear, gameover, click, help,
};
