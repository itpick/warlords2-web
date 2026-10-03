// Mac OS 8.6 Platinum (Appearance) parts the replica draws itself. Menu half: the highlighted
// menu-bar title and the pull-down menu (the system MDEF; the game's menus are MacApp CMNUs).
// Task 5 adds the window half.
//
// All measurements are screen pixels of tests/golden/heroes_menu_full.png (= $DEC/.devloop/
// shots/3200/fg_heroesmenu.png, the Heroes menu open), cross-checked on fg_viewmenu.png,
// wg_end_repmenu.png and wg_end_gamemenu.png (same machine). Colours are pltt 1000 indices;
// the shot is the presented value (display gamma 0.69), off by one at most.
import type { Port } from './port';
import { rect, type Rect } from './bitmap';

/** Title highlight, row 0: (227..284, 0) = (135,135,218) = pltt 237 (102,102,204). */
const HILITE_TOP = 237;
/** Title highlight, rows 1-17: (227..284, 1..17) = (84,132,175) = pltt 30 (51,99,148). */
const HILITE = 30;
/** Title highlight, row 18: (227..284, 18) = (0,0,147) = pltt 65 (0,0,115). */
const HILITE_BOTTOM = 65;
const WHITE = 0;
const BLACK = 160;
/** Disabled items, their ⇧⌘ glyphs and separators: pltt 55 (135,135,135), screen 164
 *  ("Plant Flag" 'P' stem (247,39); fg_viewmenu.png separator (300,60)), not the bar's 0x7777
 *  (screen 150). Its smoothed edges match the linear blend over white (text.ts fallback) to
 *  7 pixels of the shot; the measured 0x8888 blend (pltt 249) misses ~70. */
const DISABLED = 55;

/** Item rows: "Inspect Heroes…" caps rows 23-31, "Plant Flag" 39-47, "Hero Levels…" 55-63,
 *  "Search…" 71-79: 16 px per item from y 20 (the row under the frame's top line, which is the
 *  bar's bottom line, y 19). Separators are items too: fg_viewmenu.png "Production…" (5th row
 *  after one separator) caps at 103 = 20 + 5*16 + 3. */
export const MENU_ITEM_H = 16;
/** Baseline: caps 9 high end at row 31 for the item at y 20. */
const ITEM_BASELINE = 12;
/** Text pen x: "Inspect Heroes…" 'I' (dx 2) ink at x 248, frame left 227 -> pen 246. */
const TEXT_DX = 19;
/** Key letter pen: 'H' 'L' 'P' 'S' (dx 1) ink at x 383, right edge (exclusive) 402 -> pen
 *  382 (fg_viewmenu.png 'B' ink 424, right 443; wg_end_repmenu.png 'D' ink 293, right 312). */
const KEY_DX_FROM_RIGHT = 20;
/** ⌘ left = key pen - 10 (x 372), ⇧ left = key pen - 20 (x 362); both 9x9, rows 23-31. */
const CMD_DX = 10, SHIFT_DX = 20, GLYPH_DY = 3;
/** Separator: one line in the disabled grey at the item's y + 8 across the frame's inside
 *  (fg_viewmenu.png row 60, x 286-441; wg_end_repmenu.png row 44). */
const SEP_DY = 8;
/** Width from the text pen to the right edge (exclusive) = the largest item's StringWidth
 *  + 9, + 30 with a ⌘ key, + 11 more with ⇧: heroes 106 + 50 = 156 (246..402), view
 *  "Army Bonuses…" 100 + 39 = 139, reports "Show Report…" 89 + 39 = 128, game "Hide Strategy
 *  Map Window" 169 + 9 = 178. */
const PAD_TEXT = 9, PAD_CMD = 30, PAD_SHIFT = 11;

/** Lifted from heroes_menu_full.png (362,23)-(371,32) by tools/liftart.py. */
export const SHIFT_GLYPH: number[][] = [[-1, -1, -1, -1, 160, -1, -1, -1, -1], [-1, -1, -1, 160, -1, 160, -1, -1, -1], [-1, -1, 160, -1, -1, -1, 160, -1, -1], [-1, 160, -1, -1, -1, -1, -1, 160, -1], [160, 160, 160, -1, -1, -1, 160, 160, 160], [-1, -1, 160, -1, -1, -1, 160, -1, -1], [-1, -1, 160, -1, -1, -1, 160, -1, -1], [-1, -1, 160, -1, -1, -1, 160, -1, -1], [-1, -1, 160, 160, 160, 160, 160, -1, -1]];
/** Lifted from heroes_menu_full.png (372,23)-(381,32) by tools/liftart.py. */
export const CMD_GLYPH: number[][] = [[-1, 160, 160, -1, -1, -1, 160, 160, -1], [160, -1, -1, 160, -1, 160, -1, -1, 160], [160, -1, -1, 160, -1, 160, -1, -1, 160], [-1, 160, 160, 160, 160, 160, 160, 160, -1], [-1, -1, -1, 160, -1, 160, -1, -1, -1], [-1, 160, 160, 160, 160, 160, 160, 160, -1], [160, -1, -1, 160, -1, 160, -1, -1, 160], [160, -1, -1, 160, -1, 160, -1, -1, 160], [-1, 160, 160, -1, -1, -1, 160, 160, -1]];

export type PulldownItem = { text: string; key: string; shift: boolean; enabled: boolean; separator: boolean };

/** The highlighted title: `r` is rows 0-18 of the bar (MenuBar.titleRect). */
export function drawMenuTitleHilite(p: Port, r: Rect): void {
  p.foreIndex(HILITE_TOP); p.paintRect(rect(r.left, r.top, r.right, r.top + 1));
  p.foreIndex(HILITE); p.paintRect(rect(r.left, r.top + 1, r.right, r.bottom - 1));
  p.foreIndex(HILITE_BOTTOM); p.paintRect(rect(r.left, r.bottom - 1, r.right, r.bottom));
  p.foreIndex(BLACK);
}

/** The pull-down's frame rect (shadow not included) for its items, top at `top` (the bar's
 *  bottom line, y 19). `width(s)` is Charcoal 12 StringWidth. heroes_menu_full.png:
 *  (227,19)-(402,85). */
export function pulldownRect(left: number, top: number, items: PulldownItem[], width: (s: string) => number): Rect {
  let w = 0;
  for (const it of items) {
    if (it.separator) continue;
    w = Math.max(w, width(it.text) + PAD_TEXT + (it.key ? PAD_CMD + (it.shift ? PAD_SHIFT : 0) : 0));
  }
  return rect(left, top, left + TEXT_DX + w, top + 1 + items.length * MENU_ITEM_H + 1);
}

function plot(p: Port, art: number[][], x: number, y: number, color: number | null) {
  art.forEach((row, dy) => row.forEach((c, dx) => { if (c >= 0) p.setCPixel(x + dx, y + dy, color ?? c); }));
}

/** The pull-down with `items`, row `hilite` highlighted (an enabled item under the mouse). */
export function drawPulldown(p: Port, left: number, top: number, items: PulldownItem[], hilite: number | null): void {
  p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
  const r = pulldownRect(left, top, items, s => p.stringWidth(s));
  // frame (227,19)-(402,85) in black, white inside (row 30 = 255)
  p.foreIndex(WHITE); p.paintRect(r);
  p.foreIndex(BLACK); p.frameRect(r);
  // 1-px shadow 2 px out: column 402 from row 21, row 85 from x 229 (heroes_menu_full.png)
  p.paintRect(rect(r.right, r.top + 2, r.right + 1, r.bottom + 1));
  p.paintRect(rect(r.left + 2, r.bottom, r.right + 1, r.bottom + 1));
  items.forEach((it, i) => {
    const y = r.top + 1 + i * MENU_ITEM_H;
    if (it.separator) {
      p.foreIndex(DISABLED); p.paintRect(rect(r.left + 1, y + SEP_DY, r.right - 1, y + SEP_DY + 1));
      return;
    }
    const lit = hilite === i && it.enabled;
    if (lit) { p.foreIndex(HILITE); p.paintRect(rect(r.left + 1, y, r.right - 1, y + MENU_ITEM_H)); }
    const inkIndex = lit ? WHITE : it.enabled ? BLACK : DISABLED;
    p.foreIndex(inkIndex);
    p.moveTo(r.left + TEXT_DX, y + ITEM_BASELINE);
    p.drawString(it.text);
    if (it.key) {
      const kx = r.right - KEY_DX_FROM_RIGHT;
      plot(p, CMD_GLYPH, kx - CMD_DX, y + GLYPH_DY, inkIndex === BLACK ? null : inkIndex);
      if (it.shift) plot(p, SHIFT_GLYPH, kx - SHIFT_DX, y + GLYPH_DY, inkIndex === BLACK ? null : inkIndex);
      p.foreIndex(inkIndex);
      p.moveTo(kx, y + ITEM_BASELINE);
      p.drawString(it.key);
    }
  });
  p.foreIndex(BLACK);
}
