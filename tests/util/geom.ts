// Window content rects on the 1024x768 screen, computed with the C remake's formulas.
import { rect, type Rect } from '../../src/gfx/bitmap';

export const SCREEN_W = 1024, SCREEN_H = 768, MBAR = 20;

/** The whole screen. */
export const screenRect = (): Rect => rect(0, 0, SCREEN_W, SCREEN_H);

/** main.c:6247-6251 View 3000 (picker): 482x362 content at (left-1, top-1) for a 480x360 view. */
export function pickerWindowRect(): Rect {
  const top = MBAR + Math.trunc((SCREEN_H - MBAR - 360) / 2);
  const left = Math.trunc((SCREEN_W - 480) / 2);
  return rect(left - 1, top - 1, left + 481, top + 361);
}

/** main.c:7488 EASY_W/EASY_H, main.c:7504 RunEasyGameSetup: MacApp centres the window
 *  including altDBoxProc's 2px shadow. */
export const EASY_W = 353, EASY_H = 286;
export function setupWindowRect(): Rect {
  const left = Math.trunc((SCREEN_W - (EASY_W + 2)) / 2);
  const top = MBAR + Math.trunc((SCREEN_H - MBAR - (EASY_H + 2)) / 2);
  return rect(left, top, left + EASY_W, top + EASY_H);
}
