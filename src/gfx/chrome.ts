// Mac OS 8.6 Platinum window chrome the replica draws itself: the map window's document frame,
// the floating windows' Infinity Windoid frames (WDEF 3, procID 56), the window scroll bars and
// the grow box. In the original Mac OS draws these (main.c:35700-35790 creates the windows,
// 36019 LayoutMapScrollBars places the bars, 9652-9679 DrawGrowIcon); the art and every
// measurement live in platinum.ts with the screenshot pixels they come from.
import type { Port } from './port';
import { rect, type Rect } from './bitmap';
import { drawPaletteArt } from './controls';
import {
  PT, DOC_INSET, DOC_BOX, DOC_RIDGES, DOC_TITLE, WINDOID_INSET, WINDOID_BOX, SB,
  DOC_CLOSE_BOX, DOC_ZOOM_BOX, DOC_COLLAPSE_BOX, WINDOID_CLOSE_BOX, WINDOID_ZOOM_BOX,
  SB_LEFT_ARROW, SB_RIGHT_ARROW, SB_UP_ARROW, SB_DOWN_ARROW, SB_THUMB_H, SB_THUMB_V,
  SB_WELL_START_H, SB_WELL_START_V, SB_TRACK_H, SB_TRACK_V_ROW, GROW_BOX, GROW_BOX_INACTIVE,
  SOFT_SHADOW_OFFSET, SOFT_SHADOW_MAP, SOFT_SHADOW_SUB,
} from './platinum';

export type ScrollState = { value: number; max: number; page: number };
export type ScrollPart = 'up' | 'down' | 'pageUp' | 'pageDown' | 'thumb';

function fill(p: Port, index: number, r: Rect) { p.foreIndex(index); p.paintRect(r); }

/** The document window's whole structure (outline, bevels, title bar, shadow) for `content`. */
export function docFrame(content: Rect): Rect {
  return rect(content.left - DOC_INSET.left, content.top - DOC_INSET.top, content.right + DOC_INSET.right, content.bottom + DOC_INSET.bottom);
}

/** A zoomDocProc window with close, zoom and collapse boxes in the Platinum appearance. */
export function drawDocWindow(p: Port, content: Rect, title: string, active: boolean): void {
  const f = docFrame(content), c = content;
  const L = f.left, T = f.top, R = f.right - 1, B = f.bottom - 1;   // R, B: the shadow column/row
  const line = active ? PT.BLACK : PT.INACT_LINE;
  const face = active ? PT.FACE : PT.INACT_FACE;
  const hi = active ? PT.WHITE : PT.INACT_FACE, sh = active ? PT.SHADE : PT.INACT_FACE;
  fill(p, face, rect(L, T, R, B));
  // outline (4,19)-(807,771) and the 1-px shadow right and below it, from one pixel in
  p.foreIndex(line); p.frameRect(rect(L, T, R, B));
  fill(p, line, rect(R, T + 1, R + 1, B + 1)); fill(p, line, rect(L + 1, B, R + 1, B + 1));
  // outer bevel: light left column (x 5, from row 20), shade right column (x 805) and bottom row
  fill(p, hi, rect(L + 1, T + 1, L + 2, B - 1));
  fill(p, sh, rect(R - 2, T + 1, R - 1, B - 1)); fill(p, sh, rect(L + 2, B - 2, R - 1, B - 1));
  // inner bevel around the content: shade above/left (row 38, x 8), light right/below (x 802, row 766)
  fill(p, sh, rect(c.left - 2, c.top - 2, c.right + 1, c.top - 1)); fill(p, sh, rect(c.left - 2, c.top - 2, c.left - 1, c.bottom + 1));
  fill(p, hi, rect(c.right + 1, c.top - 1, c.right + 2, c.bottom + 2)); fill(p, hi, rect(c.left - 1, c.bottom + 1, c.right + 2, c.bottom + 2));
  // the content's outline (x 9 and 801, rows 39 and 765)
  p.foreIndex(line); p.frameRect(rect(c.left - 1, c.top - 1, c.right + 1, c.bottom + 1));

  // title: Charcoal 12 (Platinum's system font), centred on the frame
  p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
  const w = p.stringWidth(title);
  const pen = L + Math.trunc((f.right - L - w) / 2);
  if (active) {
    const top = T + DOC_BOX.dy;
    drawPaletteArt(p, DOC_CLOSE_BOX, L + DOC_BOX.closeDx, top);
    drawPaletteArt(p, DOC_ZOOM_BOX, f.right - DOC_BOX.zoomDxFromRight, top);
    drawPaletteArt(p, DOC_COLLAPSE_BOX, f.right - DOC_BOX.collapseDxFromRight, top);
    const x0 = L + DOC_RIDGES.leftDx, x1 = f.right - DOC_RIDGES.rightDx;
    const g0 = pen - DOC_TITLE.gapLeft, g1 = pen + w + DOC_TITLE.gapRight;
    for (let k = 0; k < DOC_RIDGES.pairs; k++) {
      const y = T + DOC_RIDGES.top + 2 * k;
      for (const [d, col] of [[0, PT.RIDGE_HI], [1, PT.RIDGE_LO]] as const) {
        fill(p, col, rect(x0 + d, y + d, g0 + d, y + d + 1));
        fill(p, col, rect(g1 + d, y + d, x1 + d, y + d + 1));
      }
    }
  }
  p.foreIndex(active ? PT.BLACK : PT.TITLE_INACT);
  p.moveTo(pen, T + DOC_TITLE.baselineDy);
  p.drawString(title);
  p.foreIndex(PT.BLACK);
}

/** A floating window's whole structure for `content`. */
export function floatFrame(content: Rect): Rect {
  return rect(content.left - WINDOID_INSET.left, content.top - WINDOID_INSET.top, content.right + WINDOID_INSET.right, content.bottom + WINDOID_INSET.bottom);
}

/** Infinity Windoid frame: an 11-px dotted title bar with close and zoom boxes. The floaters
 *  always look active in M2; `active` false is not drawn by anything yet and draws the same. */
export function drawFloatWindow(p: Port, content: Rect, active: boolean): void {
  void active;
  const f = floatFrame(content), c = content, L = f.left, T = f.top;
  // outline: frame top row 21, left x 796, right x 1021, bottom row 346, title underline row 33
  p.foreIndex(PT.BLACK); p.frameRect(rect(L, T, c.right + 1, c.bottom + 1));
  fill(p, PT.BLACK, rect(L, c.top - 1, c.right + 2, c.top));
  // shadow: x 1022 from row 22, row 347 from x 797
  fill(p, PT.BLACK, rect(c.right + 1, T + 1, c.right + 2, c.bottom + 2));
  fill(p, PT.BLACK, rect(L + 1, c.bottom + 1, c.right + 2, c.bottom + 2));
  // title bar (797..1020, 22..32)
  const bar = rect(L + 1, T + 1, c.right, c.top - 1);
  fill(p, PT.WD_FACE, bar);
  fill(p, PT.WD_LIGHT, rect(bar.left, bar.top, bar.right - 1, bar.top + 1));
  fill(p, PT.WD_LIGHT, rect(bar.left, bar.top, bar.left + 1, bar.bottom - 1));
  fill(p, PT.WD_DARK, rect(bar.right - 1, bar.top, bar.right, bar.bottom));
  fill(p, PT.WD_DARK, rect(bar.left, bar.bottom - 1, bar.right, bar.bottom));
  const close = L + WINDOID_BOX.closeDx, zoom = c.right - WINDOID_BOX.zoomDxFromRight, sz = WINDOID_BOX.size;
  p.foreIndex(PT.WD_DOT);
  for (let y = T + 3; y < bar.bottom - 1; y += 2)
    for (let x = L + 3; x < bar.right - 1; x += 2) {
      if ((x >= close - 1 && x <= close + sz) || (x >= zoom - 1 && x <= zoom + sz)) continue;
      p.paintRect(rect(x, y, x + 1, y + 1));
    }
  drawPaletteArt(p, WINDOID_CLOSE_BOX, close, T + WINDOID_BOX.dy);
  drawPaletteArt(p, WINDOID_ZOOM_BOX, zoom, T + WINDOID_BOX.dy);
  p.foreIndex(PT.BLACK);
}

/** Where the thumb's leading black line sits: from the line closing the first arrow box to the
 *  last position before the second arrow box, in proportion value/max, rounded (h bar at 3072 of
 *  3704: 220 + round(443.7) = 664 in map_t1_full.png). */
function thumbAt(r: Rect, vertical: boolean, s: ScrollState): number {
  const start = (vertical ? r.top : r.left) + SB.arrow - 1;
  const range = (vertical ? r.bottom - r.top : r.right - r.left) - 2 * SB.arrow - SB.thumb + 2;
  return start + (s.max > 0 ? Math.round(Math.min(Math.max(s.value, 0), s.max) * range / s.max) : 0);
}

/** A window scroll bar in `r` (the Mac convention: 16 px across, overlapping the window frame
 *  by one pixel). The pixels on the frame (a v bar's top row and right column, an h bar's
 *  bottom row) are outside the window's content, where the Control Manager clips, so the
 *  frame's own line shows there. `s` null = the window is inactive: an empty white bar. */
export function drawScrollBar(p: Port, r: Rect, vertical: boolean, s: ScrollState | null): void {
  const saved = p.clip;
  const inner = vertical ? rect(r.left, r.top + 1, r.right - 1, r.bottom) : rect(r.left, r.top, r.right, r.bottom - 1);
  p.clip = saved ? rect(Math.max(inner.left, saved.left), Math.max(inner.top, saved.top),
    Math.min(inner.right, saved.right), Math.min(inner.bottom, saved.bottom)) : inner;
  p.foreIndex(PT.BLACK); p.frameRect(r);
  const L = r.left, T = r.top, R = r.right, B = r.bottom;
  if (!s) {
    fill(p, PT.SB_FILL_INACT, rect(L + 1, T + 1, R - 1, B - 1));
  } else if (vertical) {
    drawPaletteArt(p, SB_UP_ARROW, L + 1, T + 1);
    drawPaletteArt(p, SB_DOWN_ARROW, L + 1, B - SB.arrow + 1);
    fill(p, PT.BLACK, rect(L + 1, T + SB.arrow - 1, R - 1, T + SB.arrow));
    fill(p, PT.BLACK, rect(L + 1, B - SB.arrow, R - 1, B - SB.arrow + 1));
    const t0 = T + SB.arrow, t1 = B - SB.arrow;   // track rows 55..734
    const th = s.max > 0 ? thumbAt(r, true, s) : null;
    const well = (a: number, b: number) => {
      for (let y = a; y < b; y++) {
        const k = y - a;
        if (k < SB_WELL_START_V.length) drawPaletteArt(p, [SB_WELL_START_V[k]!], L + 1, y);
        else drawPaletteArt(p, [SB_TRACK_V_ROW], L + 1, y);
      }
    };
    if (th === null) well(t0, t1);
    else {
      well(t0, th);
      fill(p, PT.BLACK, rect(L + 1, th, R - 1, th + 1)); fill(p, PT.BLACK, rect(L + 1, th + SB.thumb - 1, R - 1, th + SB.thumb));
      drawPaletteArt(p, SB_THUMB_V, L + 1, th + 1);
      well(th + SB.thumb, t1);
    }
  } else {
    drawPaletteArt(p, SB_LEFT_ARROW, L + 1, T + 1);
    drawPaletteArt(p, SB_RIGHT_ARROW, R - SB.arrow + 1, T + 1);
    fill(p, PT.BLACK, rect(L + SB.arrow - 1, T + 1, L + SB.arrow, B - 1));
    fill(p, PT.BLACK, rect(R - SB.arrow, T + 1, R - SB.arrow + 1, B - 1));
    const t0 = L + SB.arrow, t1 = R - SB.arrow;   // track columns 221..770
    const th = s.max > 0 ? thumbAt(r, false, s) : null;
    const well = (a: number, b: number) => {
      for (let x = a; x < b; x++) {
        const k = x - a;
        drawPaletteArt(p, k < SB_WELL_START_H[0]!.length ? SB_WELL_START_H.map(row => [row[k]!]) : SB_TRACK_H, x, T + 1);
      }
    };
    if (th === null) well(t0, t1);
    else {
      well(t0, th);
      fill(p, PT.BLACK, rect(th, T + 1, th + 1, B - 1)); fill(p, PT.BLACK, rect(th + SB.thumb - 1, T + 1, th + SB.thumb, B - 1));
      drawPaletteArt(p, SB_THUMB_H, th + 1, T + 1);
      well(th + SB.thumb, t1);
    }
  }
  p.clip = saved;
  p.foreIndex(PT.BLACK);
}

/** The part of an active scroll bar under (x, y); up/pageUp are left/page-left on an h bar. */
/** thumbAt's inverse (thumb tracking, the Control Manager's TrackControl on inThumb): the value
 *  that puts the thumb's leading line at `lead`, clamped to 0..max. */
export function scrollValueAt(r: Rect, vertical: boolean, s: ScrollState, lead: number): number {
  const start = (vertical ? r.top : r.left) + SB.arrow - 1;
  const range = (vertical ? r.bottom - r.top : r.right - r.left) - 2 * SB.arrow - SB.thumb + 2;
  if (range <= 0 || s.max <= 0) return 0;
  return Math.max(0, Math.min(s.max, Math.round(((lead - start) * s.max) / range)));
}

/** The leading line of the thumb (for thumb tracking: the grab offset). */
export function scrollThumbAt(r: Rect, vertical: boolean, s: ScrollState): number { return thumbAt(r, vertical, s); }

export function scrollBarHit(r: Rect, vertical: boolean, s: ScrollState, x: number, y: number): ScrollPart | null {
  if (x < r.left || x >= r.right || y < r.top || y >= r.bottom) return null;
  const v = vertical ? y : x, a = vertical ? r.top : r.left, b = vertical ? r.bottom : r.right;
  if (v < a + SB.arrow - 1) return 'up';
  if (v >= b - SB.arrow + 1) return 'down';
  if (s.max <= 0) return null;
  const th = thumbAt(r, vertical, s);
  if (v < th) return 'pageUp';
  if (v < th + SB.thumb) return 'thumb';
  return 'pageDown';
}

/** The grow box in the bars' corner `r` = (right-15, bottom-15, right, bottom) of the content.
 *  The Platinum WDEF draws it 17x17 from the bars' black lines (786,750) over the frame's inner
 *  line and bevel (to x 802, row 766); inactive it is the face with grey lines. */
export function drawGrowBox(p: Port, r: Rect, active: boolean): void {
  drawPaletteArt(p, active ? GROW_BOX : GROW_BOX_INACTIVE, r.left, r.top);
}

/** An altDBoxProc window's whole structure for `content`: a 1-px frame outside it and the 2-px
 *  shadow right and below (measured on setup_full.png and the turn banner). */
export function altDBoxFrame(content: Rect): Rect {
  return rect(content.left - 1, content.top - 1, content.right + 3, content.bottom + 3);
}

/** altDBoxProc: a 1-px black frame outside the content and a 2-px shadow right and below,
 *  starting 2px in from the frame's far corners. Leaves origin and clip at the screen. */
export function drawAltDBox(p: Port, c: Rect): void {
  p.origin = { x: 0, y: 0 }; p.clip = null;
  p.rgbForeColor(0, 0, 0); p.penSize(1, 1);
  p.frameRect(rect(c.left - 1, c.top - 1, c.right + 1, c.bottom + 1));
  p.paintRect(rect(c.right + 1, c.top + 1, c.right + 3, c.bottom + 3));
  p.paintRect(rect(c.left + 1, c.bottom + 1, c.right + 3, c.bottom + 3));
}

const softShadowMap = new Map<number, number>(SOFT_SHADOW_MAP);

/** A WDEF 128 variant 7 window's whole structure for `content`: the content and its soft shadow
 *  5 px right and below (platinum.ts SOFT_SHADOW_OFFSET). */
export function softShadowFrame(content: Rect): Rect {
  return rect(content.left, content.top, content.right + SOFT_SHADOW_OFFSET, content.bottom + SOFT_SHADOW_OFFSET);
}

/** WDEF 128 variant 7's soft shadow (main.c ShowHeroHire NewCWindow procID 0x0807; the app's
 *  WDEF 128): PaintRgn of the shadow region (platinum.ts SOFT_SHADOW_OFFSET) in subPin with the
 *  fore colour 0x3A98 grey, pinned at black, each result mapped back through the device's
 *  inverse table (Color2Index), with the calibrated pairs of SOFT_SHADOW_MAP first. Darkens
 *  what is already drawn, so draw it before the content, over the windows behind. Leaves origin
 *  and clip at the screen. */
export function drawSoftShadow(p: Port, content: Rect): void {
  p.origin = { x: 0, y: 0 }; p.clip = null;
  const d = SOFT_SHADOW_OFFSET;
  const subPin = (v: number) => Math.max(0, v * 257 - SOFT_SHADOW_SUB) >> 8;   // 16-bit, pinned at 0
  const shade = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) return;
    const c = p.getPixel(x, y);
    let s = softShadowMap.get(c);
    if (s === undefined) {
      const [r, g, b] = p.clut.rgb(c);
      s = p.clut.color2Index([subPin(r), subPin(g), subPin(b)]);
    }
    p.setCPixel(x, y, s);
  };
  for (let y = content.top + d; y < content.bottom + d; y++)
    for (let x = content.right; x < content.right + d; x++) shade(x, y);
  for (let y = content.bottom; y < content.bottom + d; y++)
    for (let x = content.left + d; x < content.right; x++) shade(x, y);
}
