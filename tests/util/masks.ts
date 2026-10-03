// Screen areas that are Mac OS in the original's in-game screenshots and absent in the replica
// (its 1024x768 game desktop has the game's menu bar and no Mac OS parts). Measured on
// tests/golden/map_t1_full.png and banner_t1_full.png (turn 1, Erythea). Masks cover only
// Mac OS parts and the mouse cursor (M2 preflight P6); never game content.
import { rect, type Rect } from '../../src/gfx/bitmap';
import { arrowCursorMask } from './harness';
import type { World } from '../../src/data/world';
import { MAP_H, MAP_W } from '../../src/data/scenario';
import { isHillTile } from '../../src/ui/game/overview';
import { OVERVIEW } from '../../src/ui/game/layout';

export const MAC_OS_MASKS: Rect[] = [
  // Apple menu: the apple icon ink spans x 17-26 of the bar.
  rect(0, 0, 40, 20),
  // Clock "8:43 PM" (ink from x 823) and the application menu "Warlords II.app" to the right edge.
  rect(820, 0, 1024, 20),
  // Control Strip, expanded: its top line is row 744 (x 0-144) and its tab's right edge reaches
  // x 152 (rows 752-759); it covers the map window's bottom-left frame and turn strip.
  rect(0, 744, 153, 768),
  // Desktop (0x8CB7DC) beside and between the game windows: left of the map window's frame (x 0-3),
  // right of its frame shadow (x 807) above the overview (row 20), right of the floaters' shadow
  // (x 1022 on each floater's top row 21, 349, 479: the shadow starts a row lower), the gaps
  // between floaters (rows 348 and 478) and below the info window (from row 623).
  rect(0, 20, 4, 768),
  rect(808, 20, 1024, 21),
  rect(1022, 21, 1024, 22), rect(1022, 349, 1024, 350), rect(1022, 479, 1024, 480),
  rect(1023, 22, 1024, 623),
  rect(808, 348, 1024, 349),
  rect(808, 478, 1024, 479),
  rect(808, 623, 1024, 768),
];

/** MAC_OS_MASKS plus the standard arrow cursor whose image origin is at `cursorAt`. */
export function inGameMasks(cursorAt?: [number, number]): Rect[] {
  return cursorAt ? [...MAC_OS_MASKS, ...arrowCursorMask(cursorAt[0], cursorAt[1])] : [...MAC_OS_MASKS];
}

/** Any of the game's 16x16 crsr cursors (1000-1012) whose hotspot is at (x, y): every hotspot
 *  lies inside the image, so the image lies inside this 24x24 box. */
export function cursorBox(x: number, y: number): Rect {
  return rect(x - 8, y - 8, x + 16, y + 16);
}

/** The overview's hill and mountain pixels (2x2 per tile, at OVERVIEW): random content. Their
 *  values come from the 256 x Dice(1,3,1) pool the original rolls from the live randSeed when it
 *  loads the scenario (PPC FUN_10063af8), so they differ between its runs and ours (M2 Task 12,
 *  allowed by the brief and recorded in the ledger). One rect per run of hill tiles in a row. */
export function hillMask(w: World, left = OVERVIEW.left, top = OVERVIEW.top): Rect[] {
  const out: Rect[] = [];
  for (let y = 0; y < MAP_H; y++) {
    let x = 0;
    while (x < MAP_W) {
      if (!isHillTile(w, x, y)) { x++; continue; }
      const x0 = x;
      while (x < MAP_W && isHillTile(w, x, y)) x++;
      out.push(rect(left + 2 * x0, top + 2 * y, left + 2 * x, top + 2 * y + 2));
    }
  }
  return out;
}
