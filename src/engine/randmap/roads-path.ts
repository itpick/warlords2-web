// The original's path finder as the road phase uses it: a land path (PPC type 0xe) in mode 1
// with no request flags. Branches of the original that these values never take are left out.
import { Gen, MAP_W, MAP_H } from './gen';
import { cityCount, cityX, cityY, distance, kind, kindAt, road, tileAt } from './roads-util';

const CELLS = MAP_W * MAP_H;
/** Both work grids are column major: [x * 156 + y]. */
const at = (x: number, y: number): number => x * MAP_H + y;

const UNREACHED = 30000, BLOCKED = 30001;
/** 0x2000b5a0: the cost of each terrain kind. */
const KIND_COST = [1, 1, 3, 3, 4, 5, 7, 2, 5, 2, 1, 7, 0, 0, 0, 0];
/** 0x2000afe8: used to refuse a one-step path onto kind 6. */
const STEP_COST = [1, 1, 1, 2, 4, 6, 0, 2, 5, 2, 1, 2, 0, 0, 0, 0];
/** 0x2000ad50 / 0x2000ad68: the 8 directions, north first, clockwise. */
const DIR_X = [0, 1, 1, 1, 0, -1, -1, -1], DIR_Y = [-1, -1, 0, 1, 1, 1, 0, -1];
/** 0x2000b440: a walk round the 3x3 block of a city. */
const RING = [0, 2, 2, 4, 4, 4, 6, 6, 6, 0, 0, 0];
/** 0x2000b4e8 / 0x2000b478: neighbour lists for the middle and each edge, ended by -10. */
const NEAR_X = [-1, 0, 1, 1, 1, 0, -1, -1, -10, 1, 1, 0, -10, 1, 1, 0, -1, -1, -10, 0, -1, -1, -10, 0, 1, 1, 1, 0, -10,
  -1, 0, 0, -1, -1, -10, 0, 1, 1, -10, -1, 0, 1, 1, -1, -10, -1, 0, -1, -10, 0, 1, 0, -1, -10];
const NEAR_Y = [-1, -1, -1, 0, 1, 1, 1, 0, -10, 0, 1, 1, -10, 0, 1, 1, 1, 0, -10, 1, 1, 0, -10, -1, -1, 0, 1, 1, -10,
  -1, -1, 1, 1, 0, -10, -1, -1, 0, -10, -1, -1, -1, 0, 0, -10, -1, -1, 0, -10, -1, 0, 1, 0, -10];
/** 0x2000b558: where each list starts: 8 ways, the edges and corners, and for the middle of a
 *  land path (entry 9) the 4 straight ways. */
const NEAR_AT = [0, 9, 13, 19, 23, 29, 35, 39, 45, 49];
/** 0x2000b570: the order the traceback tries directions, relative to the straight one. */
const TURN = [0, 7, 1, 6, 2, 5, 3, 4];

/** PPC FUN_10017170: one step, unless it leaves the map. */
export function step(p: [number, number], d: number): boolean {
  const x = p[0] + DIR_X[d]!, y = p[1] + DIR_Y[d]!;
  if (x < 0 || y < 0 || x === MAP_W || y === MAP_H) return false;
  p[0] = x; p[1] = y;
  return true;
}

/** PPC FUN_100184dc: the direction from (x, y) towards (tx, ty); 0xff when there already. */
function heading(x: number, y: number, tx: number, ty: number): number {
  if (x === tx) return y === ty ? 0xff : y > ty ? 0 : 4;
  if (y === ty) return x > tx ? 6 : 2;
  return x > tx ? (y > ty ? 7 : 5) : y > ty ? 1 : 3;
}

/** PPC FUN_10042a24: is there water on the ring round the city that holds (x, y)? */
function cityByWater(g: Gen, x: number, y: number): boolean {
  if (kindAt(g, tileAt(x, y) - 2) === 10) x--;
  if (kindAt(g, tileAt(x, y) - 0xe0) === 10) y--;
  const p: [number, number] = [x, y];
  let found = false;
  for (const d of RING) {
    if (found) return true;
    if (!step(p, d)) return false;
    const k = kind(g, p[0], p[1]);
    if (k >= 1 && k <= 3) found = true;
  }
  return found;
}

export type PathRequest = { sx: number; sy: number; ex: number; ey: number; path: Uint8Array };
type Cached = { used: boolean; sx: number; sy: number; ex: number; ey: number; path: Uint8Array };
const PATH_LEN = 200;

export class PathFinder {
  /** *0x2004a9b8: per cell, cost in bits 0-2, and flags 8 (water), 0x10, 0x20, 0x40, 0x80 (city). */
  private readonly grid = new Uint8Array(CELLS);
  /** *0x2004a9b4: the wave; -n is a cell reached at cost n and still to be expanded. */
  private readonly wave = new Int16Array(CELLS);
  /** *0x2004a9a0: 20 remembered paths. */
  private readonly cache: Cached[] = Array.from({ length: 20 }, () => (
    { used: false, sx: 0, sy: 0, ex: 0, ey: 0, path: new Uint8Array(PATH_LEN) }));

  constructor(private readonly g: Gen) {}

  /** PPC FUN_10044110(0xe, 1): the cost grid for a land path. */
  build(): void {
    const g = this.g;
    for (let x = MAP_W - 1; x >= 0; x--) {
      for (let y = MAP_H - 1; y >= 0; y--) {
        const k = kind(g, x, y);
        let v = road(g, x, y) ? 1 : KIND_COST[k]!;
        const bits = g.tiles.u8(tileAt(x, y) + 1);
        if (k === 1) v |= 0x18;
        else if (k === 2 || k === 3) v |= 8;
        else if (k === 4) v |= 0x40;
        else if (k === 5) v |= 0x20;
        else if (k === 10) {
          if ((bits & 0xf) !== 0xe) v = 0;
          else if (cityByWater(g, x, y)) v |= 0x18;
          v |= 0x80;
        }
        if (bits & 0x80) v |= 0x10;
        this.grid[at(x, y)] = v;
      }
    }
    for (let i = cityCount(g) - 1; i >= 0; i--) {
      const x = cityX(g, i), y = cityY(g, i);
      if (kind(g, x, y) !== 10 && cityByWater(g, x, y)) {
        for (const o of [0, MAP_H, 1, MAP_H + 1]) this.grid[at(x, y) + o]! |= 0x18;
      }
    }
  }

  /** PPC FUN_10043e60: fills req.path with directions (0xff ends it). The traceback may move
   *  req.ex, req.ey to where it got stuck. */
  find(req: PathRequest): boolean {
    const { sx, sy, ex, ey } = req;
    const dist = distance(ex, ey, sx, sy);
    if (ex < 0 || ey < 0 || ex >= MAP_W || ey >= MAP_H) return false;
    req.path.fill(0xff);
    if (this.recall(req, this.cache[0]!)) return true;
    if (dist >= 15) for (let i = 1; i < 20; i++) if (this.recall(req, this.cache[i]!)) return true;
    if (dist === 1 && this.adjacent(req)) return true;
    this.prepare();
    const end = at(ex, ey);
    if (this.wave[end] === BLOCKED && !(this.grid[end]! & 0x80)) return false;
    this.wave[end] = -1;
    // the original's second attempt returns at once for this path type
    if (!this.spread(req, dist)) return false;
    this.trace(req);
    this.remember(req, dist);
    return true;
  }

  /** PPC FUN_100426b4 and 100425c0: the rest of a remembered path to the same place. */
  private recall(req: PathRequest, c: Cached): boolean {
    if (!c.used || req.ex !== c.ex || req.ey !== c.ey) return false;
    const p: [number, number] = [c.sx, c.sy];
    for (let k = 0; k < PATH_LEN; k++) {
      const d = c.path[k]!;
      if (d === 0xff) return false;
      if (p[0] === req.sx && p[1] === req.sy) { req.path.set(c.path.subarray(k)); return true; }
      if (!step(p, d)) return false;
    }
    return false;
  }

  /** PPC FUN_100428dc: a single step needs no search. */
  private adjacent(req: PathRequest): boolean {
    const g = this.g, a = kind(g, req.sx, req.sy), b = kind(g, req.ex, req.ey);
    if ((a === 2 || a === 3) !== (b === 2 || b === 3)) return false;
    if (STEP_COST[b] === 0) return false;
    req.path[0] = heading(req.sx, req.sy, req.ex, req.ey);
    return true;
  }

  /** PPC FUN_10042ee4. */
  private prepare(): void {
    for (let i = 0; i < CELLS; i++) this.wave[i] = this.grid[i]! & 7 ? UNREACHED : BLOCKED;
  }

  /** PPC FUN_10043248: sweeps a box that grows round the destination until the start has been
   *  reached and three more sweeps have run. */
  private spread(req: PathRequest, dist: number): boolean {
    const { grid, wave } = this;
    const { sx, sy, ex, ey } = req;
    const kindEnd = kind(this.g, ex, ey);
    const penalty = kindEnd === 2 || kindEnd === 3 ? 0x14 : dist < 10 ? 0x1e : 0xa;
    const margin = 6;
    const boxX0 = Math.max(0, Math.min(sx, ex) - margin), boxY0 = Math.max(0, Math.min(sy, ey) - margin);
    const boxX1 = Math.min(MAP_W - 1, Math.max(sx, ex) + margin), boxY1 = Math.min(MAP_H - 1, Math.max(sy, ey) + margin);
    let result = true, passes = 3, reached = false;
    for (let radius = 0; passes !== 0; radius++) {
      let changed = false;
      const x1 = Math.min(MAP_W - 1, ex + radius, boxX1), y1 = Math.min(MAP_H - 1, ey + radius, boxY1);
      for (let x = Math.max(0, ex - radius, boxX0); x <= x1; x++) {
        for (let y = Math.max(boxY0, ey - radius); y <= y1; y++) {
          const v = wave[at(x, y)]!;
          if (v > 0) continue;
          const here = grid[at(x, y)]!, flag10 = here & 0x10, water = here & 8;
          wave[at(x, y)] = -v;
          const cost = wave[at(x, y)]!;
          changed = true;
          let edge = 9;
          if (y === 0) edge = x === 0 ? 1 : x === MAP_W - 1 ? 3 : 2;
          else if (y === MAP_H - 1) edge = x === 0 ? 6 : x === MAP_W - 1 ? 8 : 7;
          else if (x === 0) edge = 4;
          else if (x === MAP_W - 1) edge = 5;
          for (let n = NEAR_AT[edge]!; NEAR_X[n] !== -10; n++) {
            const nx = x + NEAR_X[n]!, ny = y + NEAR_Y[n]!, i = at(nx, ny);
            const old = wave[i]!;
            if (old === BLOCKED) continue;
            const there = grid[i]!;
            let c = there & 7;
            // water and land only meet at cells with flag 0x10
            if (!flag10 && !(there & 0x10) && (there & 8) !== water) continue;
            if (nx === sx && ny === sy) c = 1;
            else if (!(water && !flag10) && there & 8 && !(there & 0x10)) c += penalty;
            if (cost + c < Math.abs(old)) wave[i] = -cost - c;
          }
          if (x === sx && y === sy) reached = true;
        }
      }
      if (reached) passes--;
      if (!changed) {
        passes = 0;
        if (!reached) result = false;
      }
    }
    return result;
  }

  /** PPC FUN_100439a4: walks downhill from the start. */
  private trace(req: PathRequest): void {
    const { grid, wave } = this;
    let x = req.sx, y = req.sy, n = 0;
    let best = Math.abs(wave[at(x, y)]!);
    while (x !== req.ex || y !== req.ey) {
      const here = grid[at(x, y)]!, water = here & 8, flag10 = here & 0x10;
      const straight = heading(x, y, req.ex, req.ey);
      let bx = -1, by = -1, bd = 0;
      for (let k = 0; k < 8; k++) {
        const d = (straight + TURN[k]!) % 8;
        const nx = x + DIR_X[d]!, ny = y + DIR_Y[d]!;
        if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
        const there = grid[at(nx, ny)]!;
        // diagonal steps only onto water cells that are not kind 1
        if (d & 1 && (!(there & 8) || kind(this.g, nx, ny) === 1)) continue;
        const v = wave[at(nx, ny)]!;
        if (v === UNREACHED || v === BLOCKED) continue;
        if (!flag10 && !(there & 0x10) && (water ? !(there & 8) : there & 8)) continue;
        const a = Math.abs(v);
        if (a < best || (bx === -1 && a === best)) { best = a; bx = nx; by = ny; bd = d; }
      }
      if (n >= 0xc6 || bx === -1) { req.ex = x; req.ey = y; continue; }
      req.path[n++] = bd;
      x = bx; y = by;
    }
  }

  /** PPC FUN_10043c84: short paths go in entry 0; long ones in a free entry, else replace the
   *  shortest one if it is shorter than this. */
  private remember(req: PathRequest, dist: number): void {
    let slot = 0;
    if (dist >= 15) {
      let shortest = 10000, worst = -1;
      slot = -1;
      for (let i = 1; i < 20; i++) {
        const c = this.cache[i]!;
        if (!c.used) { slot = i; break; }
        const d = distance(c.ex, c.ey, c.sx, c.sy);
        if (d < shortest) { shortest = d; worst = i; }
      }
      if (slot === -1 && shortest < dist) slot = worst;
      if (slot === -1) return;
    }
    const c = this.cache[slot]!;
    c.path.set(req.path);
    c.used = true;
    c.sx = req.sx; c.sy = req.sy; c.ex = req.ex; c.ey = req.ey;
  }
}
