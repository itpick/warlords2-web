import { describe, expect, test } from 'vitest';
import { drawDocWindow, drawFloatWindow, drawScrollBar, drawGrowBox, docFrame, floatFrame, scrollBarHit } from '../../src/gfx/chrome';
import * as P from '../../src/gfx/platinum';
import { makeGamePort, presentRgba } from '../../src/gfx/gameport';
import { displayLut } from '../../src/gfx/clut';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { loadPng } from '../util/loadpng';
import { diffFraction } from '../util/pixdiff';
import { testAssets } from '../util/harness';
import { MAC_OS_MASKS, inGameMasks } from '../util/masks';

const MAP = rect(10, 40, 801, 765), OVER = rect(797, 34, 1021, 346), CTRL = rect(797, 362, 1021, 476), INFO = rect(797, 492, 1021, 621);
const VBAR = rect(MAP.left + 791 - 15, MAP.top - 1, MAP.left + 791 + 1, MAP.top + 725 - 14);
// The original's h bar starts 195 px into the window (black left line at screen x 205 in both
// goldens), not at main.c's TURN_VIEW_W 199.
const HBAR = rect(MAP.left + 195, MAP.top + 725 - 15, MAP.left + 791 - 14, MAP.top + 725 + 1);
const GROW = rect(MAP.left + 791 - 15, MAP.top + 725 - 15, MAP.left + 791, MAP.top + 725);
// The original's TScroller works in pixels: the map is 112x156 tiles of 40 px, the view 776x710,
// and the turn-1 view's left edge is x 3072 (road centres at screen x 397.5 = 18 mod 40). Its
// thumb's left line is at 220 + round(3072 * 535 / 3704) = 664, as in the golden; tile units
// (76 of 93) would put it at 657.
const VS = { value: 0, max: 156 * 40 - 710, page: 710 }, HS = { value: 3072, max: 112 * 40 - 776, page: 776 };
// The floaters' contents (drawn by Tasks 12-13) lie over the map window's right frame and its
// v scroll bar: those pixels belong to other windows and are left out of these comparisons.
const COVERED = [OVER, CTRL, INFO];
// Rows 0-19 are the menu bar, drawn over the window's top frame line (y 19).
const SCREEN = rect(0, 20, 1024, 768);
const clip = (r: Rect, c: Rect = SCREEN): Rect =>
  rect(Math.max(r.left, c.left), Math.max(r.top, c.top), Math.min(r.right, c.right), Math.min(r.bottom, c.bottom));

function frames(active: boolean, bars: boolean) {
  const p = makeGamePort(testAssets());
  drawDocWindow(p, MAP, 'untitled', active);
  drawScrollBar(p, VBAR, true, bars ? VS : null);
  drawScrollBar(p, HBAR, false, bars ? HS : null);
  drawGrowBox(p, GROW, active);
  for (const r of [OVER, CTRL, INFO]) drawFloatWindow(p, r, true);   // the floating layer is in front
  return presentRgba(p, displayLut());
}
const minus = (outer: Rect, inner: Rect): Rect[] => [   // the frame band between two rects
  rect(outer.left, outer.top, outer.right, inner.top), rect(outer.left, inner.bottom, outer.right, outer.bottom),
  rect(outer.left, inner.top, inner.left, inner.bottom), rect(inner.right, inner.top, outer.right, inner.bottom)];
const masks = [...MAC_OS_MASKS, ...COVERED];

describe('Platinum chrome vs the original', () => {
  test('active map window frame and title bar (map_t1_full.png)', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    for (const band of minus(docFrame(MAP), MAP)) expect(diffFraction(ours, gold, clip(band), masks)).toBeLessThanOrEqual(0.005);
  });
  test('floating window frames (map_t1_full.png)', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    for (const w of [OVER, CTRL, INFO]) for (const band of minus(floatFrame(w), w))
      expect(diffFraction(ours, gold, clip(band), MAC_OS_MASKS)).toBeLessThanOrEqual(0.005);
  });
  test('active scroll bars and grow box', () => {
    const ours = frames(true, true), gold = loadPng('tests/golden/map_t1_full.png');
    expect(diffFraction(ours, gold, VBAR, masks)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, HBAR, masks)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, GROW, masks)).toBeLessThanOrEqual(0.005);
  });
  test('inactive map window while the banner is up (banner_t1_full.png)', () => {
    const ours = frames(false, false), gold = loadPng('tests/golden/banner_t1_full.png');
    const f = docFrame(MAP), title = rect(f.left, f.top, f.right, MAP.top);
    expect(diffFraction(ours, gold, clip(title), masks)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, HBAR, masks)).toBeLessThanOrEqual(0.005);
    expect(diffFraction(ours, gold, VBAR, masks)).toBeLessThanOrEqual(0.005);
    for (const band of minus(f, MAP)) expect(diffFraction(ours, gold, clip(band), masks)).toBeLessThanOrEqual(0.005);
  });
  test('the frames are what the original draws (bands are not empty)', () => {
    // guard against a band clipped or masked away entirely
    const f = docFrame(MAP);
    expect(f).toEqual(rect(4, 19, 808, 772));
    expect(floatFrame(OVER)).toEqual(rect(796, 21, 1023, 348));
  });
});

describe('art derived from the lifted tables', () => {
  const cols = (a: number[][], n: number) => a.map(r => r.slice(0, n));
  test('vertical scroll-bar parts are the horizontal ones transposed (visible columns of the golden)', () => {
    expect(cols(P.SB_UP_ARROW, 9)).toEqual(P.SB_UP_ARROW_SEEN);
    expect(P.SB_DOWN_ARROW).toEqual(P.SB_DOWN_ARROW_SEEN);
    expect(cols(P.SB_THUMB_V, 9)).toEqual(P.SB_THUMB_V_SEEN);
    expect(P.SB_TRACK_V_ROW).toEqual(P.SB_TRACK_V[0]);
  });
  test('the collapse box is the close box with the window-shade bars (its visible columns)', () => {
    expect(cols(P.DOC_COLLAPSE_BOX, 6)).toEqual(P.DOC_COLLAPSE_BOX_SEEN);
  });
});

describe('scroll bar hits', () => {
  test('arrows, pages and thumb on the vertical bar', () => {
    const s = { value: 0, max: 139, page: 17 };
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.top + 5)).toBe('up');
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.bottom - 5)).toBe('down');
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.top + 400)).toBe('pageDown');
    expect(scrollBarHit(VBAR, true, s, VBAR.left + 7, VBAR.top + 20)).toBe('thumb');
  });
  test('horizontal bar at the golden thumb position', () => {
    expect(scrollBarHit(HBAR, false, HS, 670, HBAR.top + 7)).toBe('thumb');
    expect(scrollBarHit(HBAR, false, HS, 663, HBAR.top + 7)).toBe('pageUp');
    expect(scrollBarHit(HBAR, false, HS, 700, HBAR.top + 7)).toBe('pageDown');
    expect(scrollBarHit(HBAR, false, HS, HBAR.left + 3, HBAR.top + 7)).toBe('up');
    expect(scrollBarHit(HBAR, false, HS, HBAR.right - 3, HBAR.top + 7)).toBe('down');
    expect(scrollBarHit(HBAR, false, HS, HBAR.left - 1, HBAR.top + 7)).toBe(null);
  });
});

describe('masks', () => {
  test('inGameMasks adds the arrow cursor to the Mac OS parts', () => {
    expect(inGameMasks().length).toBe(MAC_OS_MASKS.length);
    expect(inGameMasks([718, 455]).length).toBeGreaterThan(MAC_OS_MASKS.length);
  });
});
