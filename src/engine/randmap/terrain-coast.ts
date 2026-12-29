// The coast phase: continent outline, coastline walks, flood fill of the sea, lakes.
import { Gen, MAP_W, MAP_H } from './gen';
import { river, tidyWater, shores } from './terrain-river';
import {
  type Pt, at, put, onEdge, same, getPt, setPt, step, clampPt, dist, dirTo, turn, eachCell,
} from './terrain-common';

// dat offsets: outline corners, the two end points of each side, the sides' coast paths.
const CORNERS = 0x7c, START = 0x244, END = 0x254, COUNT = 0xfc, PATH = 0x104, PATH_SIZE = 80;

/** PPC FUN_10051e1c: moves a point by up to `range` * -1..1 on each axis, sometimes onto the edge. */
function jitter(g: Gen, p: Pt, range: number, snap: boolean): Pt {
  let a = g.dice(1, range, 0);
  let x = ((p[0] + g.dice(1, 3, -2) * a) << 16) >> 16;
  a = g.dice(1, range, 0);
  let y = ((p[1] + g.dice(1, 3, -2) * a) << 16) >> 16;
  if (g.dice(1, 100, 0) < 30 && snap) {
    const r = MAP_W - 1 - x, b = MAP_H - 1 - y;
    const ox = x;
    let nx = x, ny = y;
    if (x <= y && x <= r && x <= b) nx = 0;
    if (y <= ox && y <= r && y <= b) ny = 0;
    if (r <= y && r <= ox && r <= b) nx = MAP_W - 1;
    if (b <= y && b <= ox && b <= r) ny = MAP_H - 1;
    x = nx; y = ny;
  }
  return clampPt([x, y]);
}

const land = (g: Gen, p: Pt): void => put(g, p[0], p[1], 7);

/** PPC FUN_1009e81c: the two end points of side i of the land mass. */
function sideEnds(g: Gen, i: number): void {
  const j = (i + 1) % 4;
  if (g.dat.s16(0x2c + i * 2) <= 2) {
    setPt(g, START + i * 4, getPt(g, 0x8c + i * 8));
    setPt(g, END + i * 4, getPt(g, 0x90 + i * 8));
    return;
  }
  const end = (at_: number, k: number): Pt => {
    const [x, y] = getPt(g, at_);
    const p = jitter(g, [x - g.dat.s16(0xac + k * 4) * 10, y - g.dat.s16(0xae + k * 4) * 10], 16, true);
    land(g, p);
    return p;
  };
  setPt(g, START + i * 4, end(0x8c + i * 8, i));
  setPt(g, END + i * 4, end(0x90 + i * 8, j));
}

/** PPC FUN_1009ea20: swaps side end points so neighbouring sides do not cross. */
function uncross(g: Gen): void {
  const cx = 56, cy = 78;
  const slope = (p: Pt): number => Math.fround((cx - p[0]) / (cy - p[1]));
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    const a = getPt(g, END + i * 4), b = getPt(g, START + j * 4);
    if (slope(b) > slope(a)) {
      setPt(g, END + i * 4, b);
      setPt(g, START + j * 4, a);
    }
  }
}

/** PPC FUN_1009eef8: the coast path points of side i. */
function sidePath(g: Gen, i: number): void {
  const path = PATH + i * PATH_SIZE;
  const first = getPt(g, START + i * 4), last = getPt(g, END + i * 4);
  const bump = (): void => g.dat.set16(COUNT + i * 2, g.dat.s16(COUNT + i * 2) + 1);
  setPt(g, path, first);
  g.dat.set16(COUNT + i * 2, 1);
  const n = g.dat.s16(0x2c + i * 2);
  if (n <= 2 || (onEdge(...first) && onEdge(...last))) {
    bump();
    setPt(g, path + 4, last);
    return;
  }
  const len = Math.trunc(dist(last, first) / (n - 1));
  let k = 0, done = false;
  while (!done) {
    const cur = getPt(g, path + k * 4);
    const p = jitter(g, step(cur, dirTo(cur, last), len), len >> 1, false);
    k++;
    land(g, p);
    setPt(g, path + k * 4, p);
    bump();
    if (dist(last, p) < len || g.dat.s16(COUNT + i * 2) >= n - 1) done = true;
  }
  setPt(g, path + (k + 1) * 4, last);
  bump();
}

/** PPC FUN_1009f350: a wandering land line from a to b. */
function wander(g: Gen, a: Pt, b: Pt): void {
  let p = a;
  let heading = dirTo(a, b);
  do {
    let v = dirTo(p, b);
    if (dist(p, b) >= 3) {
      const k = g.dice(1, 3, 0);
      if (k === 2) v = heading;
      else if (k === 3) v = heading = turn(g, v);
    }
    p = clampPt(step(p, v));
    land(g, p);
  } while (!same(p, b));
}

/** PPC FUN_1009f524 `walk`: a straight line of land from a to b (b included, a not). */
function walk(g: Gen, a: Pt, b: Pt): void {
  const v = dirTo(a, b);
  let p = a;
  while (!same(p, b)) {
    p = clampPt(step(p, v));
    land(g, p);
  }
}

/** PPC FUN_1009f244: which edge a point lies on (0 top, 1 right, 2 bottom, 3 left, -1 none). */
function edgeOf([x, y]: Pt): number {
  if (x === 0) return 3;
  if (y === 0) return 0;
  if (x === MAP_W - 1) return 1;
  if (y === MAP_H - 1) return 2;
  return -1;
}

/** PPC FUN_1009f524: joins two points that are both on the map's edge. */
function joinEdges(g: Gen, a: Pt, b: Pt): void {
  const sa = edgeOf(a);
  let sb = edgeOf(b);
  if (sa === sb) return walk(g, a, b);
  const d = Math.abs(sa - sb);
  if (d === 2) return wander(g, a, b);
  if (d === 3) sb = 0;
  else if (d === 1 && sa > sb) sb = sa;
  const corner = getPt(g, CORNERS + sb * 4);
  walk(g, a, corner);
  walk(g, b, corner);
}

/** PPC FUN_1009f864: draws the coast through every path point. */
function drawCoast(g: Gen): void {
  const join = (a: Pt, b: Pt): void => (onEdge(...a) && onEdge(...b) ? joinEdges : wander)(g, a, b);
  for (let i = 0; i < 4; i++) {
    const path = PATH + i * PATH_SIZE;
    let k = 0;
    while (k < g.dat.s16(COUNT + i * 2) - 1) {
      join(getPt(g, path + k * 4), getPt(g, path + k * 4 + 4));
      k++;
    }
    join(getPt(g, path + k * 4), getPt(g, PATH + ((i + 1) % 4) * PATH_SIZE));
  }
}

/** PPC FUN_1009fad4: does the sea (class 2) spread into (x, y)? */
function floods(g: Gen, x: number, y: number): boolean {
  const c = at(g, x, y);
  if (c === 3 || c === 1) return false;
  if (onEdge(x, y) && c === 0) return true;
  return at(g, x + 1, y) === 2 || at(g, x - 1, y) === 2 || at(g, x, y + 1) === 2 || at(g, x, y - 1) === 2;
}

/** PPC FUN_1009fc58: floods the sea from the edges; all that stays dry becomes land. */
function floodSea(g: Gen): void {
  eachCell((x, y) => put(g, x, y, at(g, x, y) === 7 ? 3 : 0));
  const spread = (x: number, y: number): void => { if (floods(g, x, y)) put(g, x, y, 2); };
  for (let pass = 0; pass < 2; pass++) {
    eachCell(spread);
    for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) spread(x, y);
    for (let x = MAP_W - 1; x >= 0; x--) for (let y = MAP_H - 1; y >= 0; y--) spread(x, y);
    for (let y = MAP_H - 1; y >= 0; y--) for (let x = MAP_W - 1; x >= 0; x--) spread(x, y);
  }
  eachCell((x, y) => put(g, x, y, at(g, x, y) === 2 ? 2 : 7));
}

/** PPC FUN_100a01e8: the sea and the coast. */
export function coast(g: Gen): void {
  for (let i = 0; i < 4; i++) sideEnds(g, i);
  uncross(g);
  for (let i = 0; i < 4; i++) sidePath(g, i);
  drawCoast(g);
  floodSea(g);
  shores(g);
  if (g.dice(1, 100, 0) < 50) {
    // PPC FUN_100a018c
    const n = g.dice(1, 3, -1);
    for (let i = 0; i < n; i++) river(g, true, false, true);
    tidyWater(g);
  }
  shores(g);
}

