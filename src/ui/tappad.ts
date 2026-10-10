// The touch tap pad (plan ask 3, 10 Oct 2026): a finger is far blunter than the mouse's 1-px
// hot spot, so a synthesized touch tap widens the small chrome's hit area by a few px before
// the ordinary dispatch runs; the mouse keeps the exact rects (this wrapper is touch-only —
// mapinput's hit testing is untouched). The chrome's rects live in ui/game/layout.ts.
//
// Rule: the small chrome wins within TAP_PAD — a tap inside one of its rects, or within the
// pad of one, lands on the nearest point of it (the arrows' boxes, the floaters, the grow
// box). Everything else is exact: the map view (a tap there is tile targeting), the bars'
// tracks away from the arrows (thumb tracking), the menu bar. The trade the pad buys: the few
// map pixels within 6 px of an arrow box aim at the arrow — the tolerance a finger needs.
import type { Rect } from '../gfx/bitmap';
import { SB } from '../gfx/platinum';
import { CONTROL, GROW, HBAR, INFO, MAP_CONTENT, MAP_VIEW_H, MAP_VIEW_W, OVERVIEW, VBAR } from './game/layout';

/** The pad around the small chrome, in px: a tap reaches a control within this distance
 *  (the plan's ~6 px; about half a small button's margin of error for a finger). */
export const TAP_PAD = 6;

/** The map view: the content minus the scroll bars. */
const MAP_VIEW = rectOf(MAP_CONTENT.left, MAP_CONTENT.top, MAP_CONTENT.left + MAP_VIEW_W, MAP_CONTENT.top + MAP_VIEW_H);

/** The small chrome the pad widens, nearest-first: the scroll bars' arrow boxes (SB.arrow px
 *  at the bar ends), the floaters (the control window's buttons and scroll pad, the info
 *  window's) and the grow box. The menu bar needs no pad (20 px titles, 16 px menu rows). */
const PADDED: readonly Rect[] = [
  rectOf(VBAR.left, VBAR.top, VBAR.right, VBAR.top + SB.arrow),              // up arrow
  rectOf(VBAR.left, VBAR.bottom - SB.arrow, VBAR.right, VBAR.bottom),        // down arrow
  rectOf(HBAR.left, HBAR.top, HBAR.left + SB.arrow, HBAR.bottom),            // left arrow
  rectOf(HBAR.right - SB.arrow, HBAR.top, HBAR.right, HBAR.bottom),          // right arrow
  CONTROL, INFO, OVERVIEW, GROW,
];

/** Regions a tap outside the chrome is used exactly in: the map view (tile targeting) and the
 *  bars' tracks (thumb tracking; a tap on a track is not within the pad of the arrow boxes
 *  once it is past them). */
const EXACT: readonly Rect[] = [MAP_VIEW, VBAR, HBAR];

function rectOf(x0: number, y0: number, x1: number, y1: number): Rect {
  return { left: x0, top: y0, right: x1, bottom: y1 };
}

const over = (r: Rect, x: number, y: number): boolean => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

/** The tap's target: the point the ordinary dispatch sees for a touch tap at (x, y). The
 *  small chrome wins within TAP_PAD (Manhattan distance to its nearest point); elsewhere the
 *  tap passes through unchanged. */
export function tapPad(x: number, y: number): { x: number; y: number } {
  let best: { x: number; y: number; d: number } | null = null;
  for (const r of PADDED) {
    const nx = Math.max(r.left, Math.min(x, r.right - 1));
    const ny = Math.max(r.top, Math.min(y, r.bottom - 1));
    const d = Math.abs(nx - x) + Math.abs(ny - y);
    if (d <= TAP_PAD && (best === null || d < best.d)) best = { x: nx, y: ny, d };
  }
  if (best) return { x: best.x, y: best.y };
  for (const r of EXACT) if (over(r, x, y)) return { x, y };
  return { x, y };
}
