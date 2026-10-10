// The overview ("Stategy Map" floating window, TOverviewView): the whole map at 2 px per tile.
// buildOverviewBase transliterates main.c BuildOverviewBase (PPC FUN_10063af8: the base is built
// once per map, CODE_128 only copies it and draws the overlays); drawOverview transliterates
// main.c DrawOverviewTo. Not ported: the remake's army dots (gated off: the original shows no
// army markers), its selected-army crosshair and its fog on the overview (unverified; without
// Hidden Map every tile is known anyway).
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import { MAP_H, MAP_W } from '../../data/scenario';
import { scenarioTiles } from '../../engine/terrain';
import { Clut } from '../../gfx/clut';
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawFloatWindow, floatFrame } from '../../gfx/chrome';
import { drawKeyed } from '../../gfx/sprites';
import type { Win } from '../wm';
import type { MouseEv } from '../events';
import type { GameController } from './controller';
import { MAP_VIEW_H, MAP_VIEW_W, OVERVIEW } from './layout';

export const OV_W = MAP_W * 2, OV_H = MAP_H * 2;   // 224 x 312
const WATER = 5, PLACEHOLDER = 15, WHITE = 0;          // pltt 1000 indices
const HILL_FIRST = 80, HILL_LAST = 95;                 // hill/mountain tile indices

/** True for tiles whose overview pixels come from the hill pool (no road, tile index 80..95). */
export function isHillTile(w: World, x: number, y: number, tiles: Uint8Array = scenarioTiles(w.scenario)): boolean {
  const idx = tiles[y * MAP_W + x]!;
  return (w.scenario.roads[y * MAP_W + x]! & 0x1f) === 0 && idx >= HILL_FIRST && idx <= HILL_LAST;
}

/** The overview base, 224x312 pltt 1000 indices. A scenario with its own overview (PICT 10001,
 *  World.overview: every shipped one) has it drawn as is (PPC FUN_1002869c); a tile whose map
 *  tile has changed since (a razed city) is repainted from MAPCOLOR as below (FUN_10064498
 *  repaints the changed tiles; a ruin is not a hill tile, so no pool is read). A map without
 *  one: main.c BuildOverviewBase / PPC FUN_10063af8. PICT 1012 (the ocean
 *  gradient) under, then each tile's four quadrant pixels (TL, TR, BL, BR) from MAPCOLOR
 *  (DAT 30020): road tiles `[1120 + q*20 + rd-1]`, others `[q*256 + idx]`; values < 16 remap
 *  through the little-endian short at `[1024 + col*2]`; non-road water (5) keeps the gradient;
 *  15 (an explicit magenta placeholder in pltt 1000) shows as device entry 0, white. Hill and
 *  mountain tiles take the values of `hillPool` (GameState.hillPool: the engine rolls it, this
 *  never touches the RNG) in order; the 4th read can land one past the pool (0, white). */
export function buildOverviewBase(a: Assets, w: World, hillPool: readonly number[], tiles: Uint8Array = scenarioTiles(w.scenario)): Uint8Array {
  const out = new Uint8Array(OV_W * OV_H);
  const clut = new Clut(a.pal);
  if (w.overview) {
    const map = a.pal.map(c => clut.color2Index(c));
    for (let i = 0; i < OV_W * OV_H; i++) out[i] = map[w.overview[i]!] ?? 0;
    const orig = scenarioTiles(w.scenario), mc = w.mapColor, sc = w.scenario;
    let ocean: ReturnType<Assets['pict']> | null = null;
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
      if (tiles[y * MAP_W + x] === orig[y * MAP_W + x]) continue;
      const rd = sc.roads[y * MAP_W + x]! & 0x1f;
      const idx = rd ? rd - 1 : tiles[y * MAP_W + x]!;
      for (let q = 0; q < 4; q++) {
        const px = x * 2 + (q & 1), py = y * 2 + (q >> 1);
        let col = rd ? mc[1120 + q * 20 + idx]! : mc[q * 256 + idx]!;
        if (col < 16) col = mc[1024 + col * 2]!;
        if (!rd && col === WATER) {                  // water shows the ocean gradient (PICT 1012)
          ocean ??= a.pict(1012);
          const o = (py * ocean.width + px) * 4;
          col = clut.color2Index([ocean.rgba[o]!, ocean.rgba[o + 1]!, ocean.rgba[o + 2]!]);
        } else if (col === PLACEHOLDER) col = WHITE;
        out[py * OV_W + px] = col;
      }
    }
    return out;
  }
  const ocean = a.pict(1012);
  for (let y = 0; y < OV_H; y++) for (let x = 0; x < OV_W; x++) {
    const o = (y * ocean.width + x) * 4;
    out[y * OV_W + x] = clut.color2Index([ocean.rgba[o]!, ocean.rgba[o + 1]!, ocean.rgba[o + 2]!]);
  }
  const pool = new Uint8Array(257);   // pool[256] stays 0
  pool.set(hillPool.slice(0, 256));
  const mc = w.mapColor, sc = w.scenario;
  let c = 0;
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const rd = sc.roads[y * MAP_W + x]! & 0x1f;
    const idx = rd ? rd - 1 : tiles[y * MAP_W + x]!;
    const hill = !rd && idx >= HILL_FIRST && idx <= HILL_LAST;
    for (let q = 0; q < 4; q++) {
      let col: number;
      if (hill) col = pool[c + q + 1]!;
      else {
        col = rd ? mc[1120 + q * 20 + idx]! : mc[q * 256 + idx]!;
        if (col < 16) col = mc[1024 + col * 2]!;   // little-endian shorts: the low byte
        if (!rd && col === WATER) continue;
        if (col === PLACEHOLDER) col = WHITE;
      }
      out[(y * 2 + (q >> 1)) * OV_W + x * 2 + (q & 1)] = col;
    }
    if (hill && (c += 4) > 255) c = 0;
  }
  return out;
}

const baseCache = new WeakMap<World, { pool: number[]; tiles: Uint8Array; base: Uint8Array }>();
/** The base for a world and pool, built once (it never changes in M2; a razed city rebuilds it
 *  (PPC FUN_10064498 repaints only the changed tiles; ruin tiles are not hill tiles, so the pool
 *  is read the same way and the rebuild equals the repaint)).
 *  The state is a new object after every command, so the pool and the tiles are compared by value. */
function overviewBase(a: Assets, w: World, hillPool: readonly number[], tiles: Uint8Array): Uint8Array {
  const c = baseCache.get(w);
  if (c && c.pool.length === hillPool.length && c.pool.every((v, i) => v === hillPool[i])
      && c.tiles.length === tiles.length && c.tiles.every((v, i) => v === tiles[i])) return c.base;
  const base = buildOverviewBase(a, w, hillPool, tiles);
  baseCache.set(w, { pool: [...hillPool], tiles: tiles.slice(), base });
  return base;
}

const intersect = (a: Rect, b: Rect | null): Rect => b
  ? rect(Math.max(a.left, b.left), Math.max(a.top, b.top), Math.min(a.right, b.right), Math.min(a.bottom, b.bottom))
  : a;

export type OverviewMode = 'window' | 'dialog' | 'cityPane';

/** main.c DrawOverviewTo at (left, top): the base (srcCopy), then by mode
 *  - window (kOvFrame | kOvOverlays): city shields, ruins, the viewport frame;
 *  - dialog (kOvOverlays: hero offer, city Info/Build): shields and ruins;
 *  - cityPane (flags 0: city Production/Vectoring): the 10x10 selection shield on each of the
 *    current side's cities (main.c ShowCityWindow after DrawOverviewTo). */
export function drawOverview(p: Port, ctl: GameController, left: number, top: number, mode: OverviewMode): void {
  const s = ctl.state, base = overviewBase(ctl.a, ctl.w, s.hillPool, s.tiles);
  for (let y = 0; y < OV_H; y++) for (let x = 0; x < OV_W; x++) p.setCPixel(left + x, top + y, base[y * OV_W + x]!);
  const onMap = (x: number, y: number) => x >= 0 && x < MAP_W && y >= 0 && y < MAP_H;
  const white = p.clut.color2Index([255, 255, 255]), savedFore = p.foreColorIndex();

  if (mode === 'cityPane') {
    // main.c DrawMinimapSelectionShield: PICT 30010 (96,94)-(106,104), mode 36, at (2x-2, 2y-1)
    for (let i = 0; i < s.cities.length; i++) {
      const c = s.cities[i]!;
      if (c.sType >= 2 || c.owner !== s.current || !onMap(c.x, c.y)) continue;
      const dx = left + c.x * 2 - 2, dy = top + c.y * 2 - 1;
      drawKeyed(p, 30010, rect(96, 94, 106, 104), rect(dx, dy, dx + 10, dy + 10));
    }
    p.foreIndex(savedFore);
    return;
  }

  // ruins and temples: 2x2 white at (2x, 2y); then the city shields over them (PICT 30010,
  // mode 36: side p (p*16+7, 86) 8x8, neutral (131,54); CODE_128 FUN_00000d96: 8x8 at (2x-1, 2y-1)).
  // Shields over ruins is measured on map_t1_full.png: Old Marspray's ruin is hidden under a
  // neutral shield, Morphius' Tomb and Grimhold lose a corner to one.
  p.foreIndex(white);
  for (const c of s.cities)
    if (c.sType >= 2 && onMap(c.x, c.y)) p.paintRect(rect(left + c.x * 2, top + c.y * 2, left + c.x * 2 + 2, top + c.y * 2 + 2));
  for (const c of s.cities) {
    if (c.sType >= 2 || !onMap(c.x, c.y)) continue;
    const src: Rect = c.owner >= 0 && c.owner < 8 ? rect(c.owner * 16 + 7, 86, c.owner * 16 + 15, 94) : rect(131, 54, 139, 62);
    const dx = left + c.x * 2 - 1, dy = top + c.y * 2 - 1;
    drawKeyed(p, 30010, src, rect(dx, dy, dx + 8, dy + 8));
  }

  if (mode === 'window') {
    // the viewport: a 2-px white frame of (px/20, py/20, (px+W+19)/20+1, (py+H+19)/20+1) inset -2
    // (the window's port clips it to the content)
    const v = ctl.view, savedClip = p.clip;
    p.clip = intersect(rect(left, top, left + OV_W, top + OV_H), savedClip);
    const vr = rect(left + Math.trunc(v.x / 20) - 2, top + Math.trunc(v.y / 20) - 2,
      left + Math.trunc((v.x + MAP_VIEW_W + 19) / 20) + 1 + 2, top + Math.trunc((v.y + MAP_VIEW_H + 19) / 20) + 1 + 2);
    p.foreIndex(white);
    p.penSize(2, 2);
    p.frameRect(vr);
    p.penSize(1, 1);
    p.clip = savedClip;
  }
  p.foreIndex(savedFore);
}

/** PPC FUN_10061980's sprite table (rects in PICT 30010, the master sprite sheet, keyed on its
 *  background like the shields): entry 1 is the knight of the hero offer (FUN_1003442c calls
 *  FUN_10061980(cityX, cityY, 1)). Found on the sheet from hero_t1_full.png's marker
 *  (445..457, 180..194) = PICT 30010 (96..108, 0..14); the rect is 15 high (the sheet's row 15
 *  holds the next sprite's black edge, which the shot does not show) and at most 16 wide (x 112
 *  starts the next sprite). Entries other than 1 are not measured yet. */
export const OV_MARKERS: Record<number, Rect> = { 1: rect(96, 0, 112, 15) };

/** PPC FUN_10061980(x, y, sprite): a marker for tile (x, y) blitted onto the overview at
 *  (((2x - 6 + 4) >> 3) << 3, 2y - 6), each clamped at 0 (overview at (left, top)). The original
 *  blits into the overview's offscreen after the shields (FUN_10060608), so it covers them. */
export function drawOverviewMarker(p: Port, left: number, top: number, x: number, y: number, sprite: number): void {
  const src = OV_MARKERS[sprite];
  if (!src) return;
  const dx = Math.max(0, ((x * 2 - 6 + 4) >> 3) << 3), dy = Math.max(0, y * 2 - 6);
  const w = src.right - src.left, h = src.bottom - src.top;
  const savedClip = p.clip;
  p.clip = intersect(rect(left, top, left + OV_W, top + OV_H), savedClip);
  drawKeyed(p, 30010, src, rect(left + dx, top + dy, left + dx + w, top + dy + h));
  p.clip = savedClip;
}

/** The overview floater (main.c:35700 sOverviewWindow, "Stategy Map"). */
export class OverviewWindow implements Win {
  readonly name = 'overview';
  readonly layer = 'floating' as const;
  constructor(readonly ctl: GameController) {}
  private tracking = false;
  frame(): Rect { return floatFrame(OVERVIEW); }
  draw(p: Port, active: boolean): void {
    void active;
    drawFloatWindow(p, OVERVIEW, true);   // the floaters always look active in M2
    drawOverview(p, this.ctl, OVERVIEW.left, OVERVIEW.top, 'window');
  }
  /** PPC FUN_100845a0 (main.c HandleMouseDown, overview): a press in the content, and every
   *  drag after it, centres the map on the tile under the pointer (MacApp's TrackMouse passes
   *  mouseDidMove on the press too, so a plain click recentres). */
  private recentre(e: MouseEv): void {
    this.ctl.centerOn(Math.trunc((e.x - OVERVIEW.left) / 2), Math.trunc((e.y - OVERVIEW.top) / 2));
    this.ctl.onChange();
  }
  mouseDown(e: MouseEv): void {
    if (e.x < OVERVIEW.left || e.x >= OVERVIEW.right || e.y < OVERVIEW.top || e.y >= OVERVIEW.bottom) return;
    this.tracking = true;
    this.recentre(e);
  }
  mouseMove(e: MouseEv, down: boolean): void { if (down && this.tracking) this.recentre(e); }
  mouseUp(): void { this.tracking = false; }
}
