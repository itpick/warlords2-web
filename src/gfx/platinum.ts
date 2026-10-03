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

// ---------------------------------------------------------------------------------------------
// Window half (Task 5): the Platinum document window frame (the map window "untitled", a
// zoomDocProc window, main.c:35700-35790), the Infinity Windoid floaters (the app's WDEF 3,
// procID 56: overview, control and info windows), the system CDEF scroll bars and the grow box
// (main.c:9652-9679 DrawGrowIcon). Mac OS draws all of it in the original; the C remake gets it
// from Mac OS, so there is no code to port: the art below is lifted by tools/liftart.py from
// tests/golden/map_t1_full.png (turn 1, every window active) and banner_t1_full.png (the turn
// banner up, the map window inactive). Coordinates in comments are screen pixels of those
// shots; the map window's content is (10,40)-(801,765), the overview's (797,34)-(1021,346).

/** Frame colours (pltt 1000 indices; shot value in brackets). */
export const PT = {
  BLACK: 160,     // [0]   outlines
  WHITE: 0,       // [255] bevel highlights
  FACE: 246,      // [218] active frame and title-bar face, 0xCCCC
  SHADE: 56,      // [174] bevel shadows: (8,38..764) and row 38; (805,20)
  INACT_LINE: 251,// [119] inactive outlines (banner (4,20), row 39, (806..807,20))
  INACT_FACE: 245,// [231] inactive face (banner (5..8,20..764))
  RIDGE_HI: 0,    // [255] title ridges, light rows 22,24..32
  RIDGE_LO: 54,   // [150] title ridges, dark rows 23,25..33 (0x7777)
  TITLE_INACT: 54,// [150] inactive title text, 0x7777 (banner "untitled")
  SB_FILL_INACT: 0, // [255] inactive scroll-bar inside (banner (787..800,40..749))
  WD_LIGHT: 235,  // [218,218,255] windoid title bar: top row 22, left column 797
  WD_DARK: 248,   // [192] windoid title bar: bottom row 32, right column 1020
  WD_FACE: 244,   // [243] windoid title-bar face
  WD_DOT: 54,     // [150] windoid dots: rows 24,26,28,30 at odd x from 799
} as const;

/** Document frame thickness around the content: left 6 (x 4..9), top 21 (y 19..39), right 7
 *  (x 801..807: line, bevel 802..805, outline 806, shadow 807), bottom 7 (rows 765..771; 765-767
 *  seen, the rest below the screen, taken as the right side's). */
export const DOC_INSET = { left: 6, top: 21, right: 7, bottom: 7 } as const;
/** Close box 13x13 at (frame.left+4, frame.top+3) = (8,22); zoom box at frame.right-34 = 774;
 *  collapse box at frame.right-18 = 790 (only x 790-795 seen: the overview covers the rest). */
export const DOC_BOX = { closeDx: 4, dy: 3, zoomDxFromRight: 34, collapseDxFromRight: 18, size: 13 } as const;
/** Ridges: light rows at frame.top+3,+5..+13 from x 25 (close box right + 4) to 768, dark rows
 *  one below and one to the right (26..769); they stop at 376/377 and resume at 433/434 around
 *  "untitled" (ink 382..431). */
export const DOC_RIDGES = { top: 3, pairs: 6, leftDx: 21, rightDx: 39 } as const;
/** Title: Charcoal 12 plain (StringWidth("untitled") = 50 = its ink 382..431 with the 'u''s
 *  1-px bearing; bold would be 58), pen centred on the frame ((804 - 50) / 2 + 4 = 381),
 *  baseline frame.top+14 (y 33, ink rows 24..32). The ridges stop 4 px before the pen (light
 *  row ends at 377) and resume 2 px after its end (433). */
export const DOC_TITLE = { baselineDy: 14, gapLeft: 4, gapRight: 2 } as const;

/** Windoid frame: 1-px outline, 11-px title bar (rows 22..32 over the overview), outline row
 *  33, 1-px shadow right (x 1022 from row 22) and bottom (row 347 from x 797). */
export const WINDOID_INSET = { left: 1, top: 13, right: 2, bottom: 2 } as const;
/** Windoid close box 7x7 at (frame.left+8, frame.top+3) = (804,24); zoom box at content.right-14
 *  = 1007. The dots stop one column either side of each box ((803,24) and (811,24) plain). */
export const WINDOID_BOX = { closeDx: 8, dy: 3, zoomDxFromRight: 14, size: 7 } as const;

/** Scroll bars are 16 px wide; arrow boxes 16 px long including the black line closing them
 *  (up arrow rows 39..54, down 735..750; left arrow x 205..220, right 771..786); the thumb is
 *  17 px from line to line (h thumb x 664..680) and fixed size (no proportional thumbs). */
export const SB = { width: 16, arrow: 16, thumb: 17 } as const;

const transpose = (a: number[][]): number[][] => a[0]!.map((_, i) => a.map(r => r[i]!));
/** Lifted from map_t1_full.png (8,22)-(21,35) by tools/liftart.py. */
export const DOC_CLOSE_BOX: number[][] = [[249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 246], [249, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 0], [249, 253, 0, 246, 246, 246, 246, 246, 246, 246, 246, 253, 0], [249, 253, 246, 56, 56, 248, 248, 247, 247, 246, 249, 253, 0], [249, 253, 246, 56, 248, 248, 247, 247, 246, 246, 249, 253, 0], [249, 253, 246, 248, 248, 247, 247, 246, 246, 245, 249, 253, 0], [249, 253, 246, 248, 247, 247, 246, 246, 245, 245, 249, 253, 0], [249, 253, 246, 247, 247, 246, 246, 245, 245, 244, 249, 253, 0], [249, 253, 246, 247, 246, 246, 245, 245, 244, 244, 249, 253, 0], [249, 253, 246, 246, 246, 245, 245, 244, 244, 0, 249, 253, 0], [249, 253, 246, 249, 249, 249, 249, 249, 249, 249, 249, 253, 0], [249, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 0], [246, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]];
/** Lifted from map_t1_full.png (774,22)-(787,35) by tools/liftart.py. */
export const DOC_ZOOM_BOX: number[][] = [[249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 249, 246], [249, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 0], [249, 253, 0, 246, 246, 246, 246, 253, 246, 246, 246, 253, 0], [249, 253, 246, 56, 56, 248, 248, 253, 247, 246, 249, 253, 0], [249, 253, 246, 56, 248, 248, 247, 253, 246, 246, 249, 253, 0], [249, 253, 246, 248, 248, 247, 247, 253, 246, 245, 249, 253, 0], [249, 253, 246, 248, 247, 247, 246, 253, 245, 245, 249, 253, 0], [249, 253, 253, 253, 253, 253, 253, 253, 245, 244, 249, 253, 0], [249, 253, 246, 247, 246, 246, 245, 245, 244, 244, 249, 253, 0], [249, 253, 246, 246, 246, 245, 245, 244, 244, 0, 249, 253, 0], [249, 253, 246, 249, 249, 249, 249, 249, 249, 249, 249, 253, 0], [249, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 253, 0], [246, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]];
/** Lifted from map_t1_full.png (790,22)-(796,35) by tools/liftart.py. */
export const DOC_COLLAPSE_BOX_SEEN: number[][] = [[249, 249, 249, 249, 249, 249], [249, 253, 253, 253, 253, 253], [249, 253, 0, 246, 246, 246], [249, 253, 246, 56, 56, 248], [249, 253, 246, 56, 248, 248], [249, 253, 253, 253, 253, 253], [249, 253, 246, 248, 247, 247], [249, 253, 253, 253, 253, 253], [249, 253, 246, 247, 246, 246], [249, 253, 246, 246, 246, 245], [249, 253, 246, 249, 249, 249], [249, 253, 253, 253, 253, 253], [246, 0, 0, 0, 0, 0]];
/** Lifted from map_t1_full.png (804,24)-(811,31) by tools/liftart.py. */
export const WINDOID_CLOSE_BOX: number[][] = [[238, 238, 238, 238, 238, 238, 238], [238, 235, 235, 235, 235, 235, 235], [238, 235, 248, 248, 248, 238, 235], [238, 235, 248, 248, 248, 238, 235], [238, 235, 248, 248, 248, 238, 235], [238, 235, 238, 238, 238, 238, 235], [238, 235, 235, 235, 235, 235, 235]];
/** Lifted from map_t1_full.png (1007,24)-(1014,31) by tools/liftart.py. */
export const WINDOID_ZOOM_BOX: number[][] = [[238, 238, 238, 238, 238, 238, 238], [238, 235, 235, 235, 235, 235, 235], [238, 235, 248, 238, 248, 238, 235], [238, 235, 238, 238, 248, 238, 235], [238, 235, 248, 248, 248, 238, 235], [238, 235, 238, 238, 238, 238, 235], [238, 235, 235, 235, 235, 235, 235]];
/** Lifted from map_t1_full.png (206,751)-(220,765) by tools/liftart.py. */
export const SB_LEFT_ARROW: number[][] = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [245, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247]];
/** Lifted from map_t1_full.png (772,751)-(786,765) by tools/liftart.py. */
export const SB_RIGHT_ARROW: number[][] = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [245, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247]];
/** Lifted from map_t1_full.png (787,40)-(796,54) by tools/liftart.py. */
export const SB_UP_ARROW_SEEN: number[][] = [[0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 160, 160, 245], [0, 245, 245, 245, 245, 160, 160, 160, 160], [0, 245, 245, 245, 160, 160, 160, 160, 160], [0, 245, 245, 160, 160, 160, 160, 160, 160], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245], [245, 247, 247, 247, 247, 247, 247, 247, 247]];
/** Lifted from map_t1_full.png (787,736)-(801,750) by tools/liftart.py. */
export const SB_DOWN_ARROW_SEEN: number[][] = [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 245], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 160, 160, 160, 160, 160, 160, 160, 160, 245, 245, 247], [0, 245, 245, 245, 160, 160, 160, 160, 160, 160, 245, 245, 245, 247], [0, 245, 245, 245, 245, 160, 160, 160, 160, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 160, 160, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [0, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 247], [245, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247, 247]];
/** Lifted from map_t1_full.png (665,751)-(680,765) by tools/liftart.py. */
export const SB_THUMB_H: number[][] = [[244, 235, 235, 235, 235, 235, 235, 235, 235, 235, 235, 235, 235, 235, 236], [235, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 237], [235, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 237], [235, 236, 236, 244, 236, 244, 236, 244, 236, 244, 236, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 235, 30, 235, 30, 235, 30, 235, 30, 236, 236, 236, 237], [235, 236, 236, 236, 30, 236, 30, 236, 30, 236, 30, 236, 236, 236, 237], [235, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 237], [235, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 236, 237], [236, 237, 237, 237, 237, 237, 237, 237, 237, 237, 237, 237, 237, 237, 237]];
/** Lifted from map_t1_full.png (787,55)-(796,70) by tools/liftart.py. */
export const SB_THUMB_V_SEEN: number[][] = [[244, 235, 235, 235, 235, 235, 235, 235, 235], [235, 236, 236, 236, 236, 236, 236, 236, 236], [235, 236, 236, 236, 236, 236, 236, 236, 236], [235, 236, 236, 244, 235, 235, 235, 235, 235], [235, 236, 236, 236, 30, 30, 30, 30, 30], [235, 236, 236, 244, 235, 235, 235, 235, 235], [235, 236, 236, 236, 30, 30, 30, 30, 30], [235, 236, 236, 244, 235, 235, 235, 235, 235], [235, 236, 236, 236, 30, 30, 30, 30, 30], [235, 236, 236, 244, 235, 235, 235, 235, 235], [235, 236, 236, 236, 30, 30, 30, 30, 30], [235, 236, 236, 236, 236, 236, 236, 236, 236], [235, 236, 236, 236, 236, 236, 236, 236, 236], [235, 236, 236, 236, 236, 236, 236, 236, 236], [236, 237, 237, 237, 237, 237, 237, 237, 237]];
/** Lifted from map_t1_full.png (221,751)-(223,765) by tools/liftart.py. */
export const SB_WELL_START_H: number[][] = [[54, 54], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 249], [54, 247], [246, 246]];
/** Lifted from map_t1_full.png (230,751)-(231,765) by tools/liftart.py. */
export const SB_TRACK_H: number[][] = [[54], [249], [248], [248], [248], [248], [248], [248], [248], [248], [248], [248], [247], [246]];
/** Lifted from map_t1_full.png (787,700)-(801,701) by tools/liftart.py. */
export const SB_TRACK_V: number[][] = [[54, 249, 248, 248, 248, 248, 248, 248, 248, 248, 248, 248, 247, 246]];
/** Lifted from map_t1_full.png (786,750)-(803,767) by tools/liftart.py. */
export const GROW_BOX: number[][] = [[160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 160, 0], [160, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [160, 0, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 246, 0, 0, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 0, 246, 54, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 0, 246, 54, 246, 0, 0, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 0, 246, 54, 246, 0, 246, 54, 246, 246, 246, 246], [160, 0, 246, 246, 246, 0, 246, 54, 246, 0, 246, 54, 246, 0, 0, 246, 246], [160, 0, 246, 246, 0, 246, 54, 246, 0, 246, 54, 246, 0, 246, 54, 246, 246], [160, 0, 246, 246, 248, 54, 246, 0, 246, 54, 246, 0, 246, 54, 246, 246, 246], [160, 0, 246, 246, 246, 246, 0, 246, 54, 246, 0, 246, 54, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 248, 54, 246, 0, 246, 54, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 0, 246, 54, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 248, 54, 246, 246, 246, 246, 246, 246, 246], [160, 0, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246], [0, 0, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246, 246]];
/** Lifted from banner_t1_full.png (786,750)-(803,767) by tools/liftart.py. */
export const GROW_BOX_INACTIVE: number[][] = [[251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 251, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [251, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245], [245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245, 245]];

/** The collapse box: the close box with the window-shade bars on its rows 5 and 7 (y 27, 29).
 *  Only its left six columns are seen (DOC_COLLAPSE_BOX_SEEN; chrome.test.ts checks them); the
 *  overview covers the rest in every in-game shot. */
export const DOC_COLLAPSE_BOX: number[][] = DOC_CLOSE_BOX.map((row, y) =>
  y === 5 || y === 7 ? row.map((c, x) => (x >= 1 && x <= 11 ? 253 : c)) : row.slice());
/** Vertical parts are the horizontal ones transposed: the overview covers x 796..801 of the
 *  v bar's top, so the visible columns (…_SEEN) are checked against these in chrome.test.ts. */
export const SB_UP_ARROW = transpose(SB_LEFT_ARROW);
export const SB_DOWN_ARROW = transpose(SB_RIGHT_ARROW);
export const SB_THUMB_V = transpose(SB_THUMB_H);
export const SB_WELL_START_V = transpose(SB_WELL_START_H);
export const SB_TRACK_V_ROW = transpose(SB_TRACK_H)[0]!;

/** WDEF 128 variant 7 (the hero offer, View 3200; the tutorial window): no frame and a soft
 *  shadow. WDEF 128 is the app's own WDEF (not the Window Manager's): it saves the fore colour,
 *  RGBForeColor(0x3A98, 0x3A98, 0x3A98), PenMode(35 = subPin), PaintRgn(shadow), PenMode(patCopy).
 *  The shadow region is the content rect offset by (5,5), less the content: on hero_t1_full.png
 *  x 761..765 from row 155 and rows 502..506 from x 262, the corner included. */
export const SOFT_SHADOW_OFFSET = 5;
/** The shadow's fore colour (16-bit per channel); subPin pins at the default opColor, black. */
export const SOFT_SHADOW_SUB = 0x3a98;
/** CALIBRATION, not a model: QuickDraw's subPin result (dest − 0x3A98, pinned at 0) goes back to
 *  the 8-bit screen through the device's inverse table, and the replica's Color2Index
 *  (clut.ts, the parked inverse-table issue of M2 Task 13) picks the Mac's entry for only 2436
 *  of the 4255 shadow pixels of hero_t1_full.png. Until that step is solved, these [under,
 *  shadowed] pltt 1000 pairs (every colour under the shadow there, measured against
 *  map_t1_full.png, the same map without the window; screen colours mapped back through the
 *  display gamma as tools/liftart.py does) override it. Colours not listed use subPin +
 *  Color2Index. Remove the table once Color2Index matches the Mac. */
export const SOFT_SHADOW_MAP: [number, number][] = [[1, 52], [3, 50], [4, 254], [5, 44], [10, 11], [11, 12], [12, 186], [13, 97], [14, 165], [40, 28], [41, 45], [43, 47], [45, 6], [47, 31], [82, 188], [83, 190], [85, 12], [86, 12], [87, 11], [88, 11], [89, 11], [92, 91], [116, 167], [117, 97], [118, 219], [119, 14], [120, 116], [121, 144], [122, 119], [229, 82]];
