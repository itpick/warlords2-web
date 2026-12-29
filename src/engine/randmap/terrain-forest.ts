// The forest phase (100a3a80: clumps of forest and brush joined by bands of the same) and the
// strips phase (100abcec).
import { Gen, MAP_W, MAP_H } from './gen';
import { tidyForest, fringeForest } from './terrain-shape';
import {
  type Pt, at, put, same, sides, dirOf, dirTo, dirIndex, dist, turn, step, clampPt, eachInner, randomLand,
} from './terrain-common';

// The clump list in the map block's header: entries of 14 bytes (x, y, type, links, linked[3]).
const COUNT = 0x348, ENTRY = 14;

/** PPC FUN_100a2760 / FUN_100a28dc: places n clump centres of one class and type. */
function seedClumps(g: Gen, n: number, cls: number, type: number): void {
  for (let i = 0; i < n; i++) {
    const [x, y] = randomLand(g);
    put(g, x, y, cls);
    const e = g.map.s16(COUNT) * ENTRY;
    g.map.set16(e, x);
    g.map.set16(e + 2, y);
    g.map.set16(e + 4, type);
    g.map.set16(e + 6, 0);
    g.map.set16(COUNT, g.map.s16(COUNT) + 1);
  }
}

/** PPC FUN_100a2a58: links each clump to its nearest others (forest 0..1, brush 0..3). */
function linkClumps(g: Gen): void {
  const count = (): number => g.map.s16(COUNT);
  const pt = (i: number): Pt => [g.map.s16(i * ENTRY), g.map.s16(i * ENTRY + 2)];
  if (count() <= 1) return;
  for (let i = 0; i < count(); i++) {
    const e = i * ENTRY;
    const r = g.dice(1, g.map.s16(e + 4) === 1 ? 2 : 4, -1);
    g.map.set16(e + 6, Math.min(r, count() - 1));
    for (let k = 0; k < g.map.s16(e + 6); k++) {
      let best = 10000, pick = -1;
      for (let j = 0; j < count(); j++) {
        if (j === i) continue;
        let m = 0;
        while (m < k && g.map.s16(e + 8 + m * 2) !== j) m++;
        if (m !== k) continue;
        const d = dist(pt(j), pt(i));
        if (d < best) { best = d; pick = j; }
      }
      g.map.set16(e + 8 + k * 2, pick);
    }
  }
}

/** PPC FUN_100a2cc0: a wandering band of `cls` from a to b over land and brush. */
function band(g: Gen, from: Pt, to: Pt, width: number, cls: number): void {
  const paint = (p: Pt): void => {
    const c = at(g, ...p);
    if (c === 7 || c === 5) put(g, ...p, cls);
  };
  let pos = from, heading = dirTo(from, to), last = 0, done = false;
  while (!done) {
    let v = dirTo(pos, to), went: Pt = v;
    if (dist(pos, to) >= 3) {
      const k = g.dice(1, 3, 0);
      if (k === 2) v = went = heading;
      else if (k === 3) v = went = heading = turn(g, v);
    }
    pos = step(pos, v);
    last = dirIndex(g, went, last);
    const l = dirOf(g, (last + 2) % 8), r = dirOf(g, (last + 6) % 8);
    // The side cells are taken from the point before it is clamped to the map.
    const w1 = step(pos, l), w2 = step(pos, r), w3 = step(pos, l, 2), w4 = step(pos, r, 2);
    pos = clampPt(pos);
    paint(pos);
    if (same(pos, to)) done = true;
    if (width === 2) { paint(clampPt(w1)); paint(w2); }
    if (width === 3) { paint(clampPt(w3)); paint(w4); }
  }
}

/** PPC FUN_100a31d8/100a3304 point a few cells off p. */
const nearby = (g: Gen, p: Pt): Pt => clampPt([p[0] + g.dice(1, 5, -10), p[1] + g.dice(1, 5, -10)]);

/** PPC FUN_100a33ac: draws the clumps and the bands between them. */
function drawClumps(g: Gen): void {
  const pt = (i: number): Pt => [g.map.s16(i * ENTRY), g.map.s16(i * ENTRY + 2)];
  const type = (i: number): number => g.map.s16(i * ENTRY + 4);
  if (g.map.s16(COUNT) <= 1) return;
  for (let i = 0; i < g.map.s16(COUNT); i++) {
    const e = i * ENTRY, forest = type(i) === 1;
    if (g.map.s16(e + 6) === 0) {
      const p = pt(i), q = nearby(g, p);
      band(g, p, q, g.dice(1, 2, 1), forest ? 5 : 6); // FUN_100a31d8 / FUN_100a3304
      continue;
    }
    for (let k = 0; k < g.map.s16(e + 6); k++) {
      const j = g.map.s16(e + 8 + k * 2);
      if (forest && type(j) === 1) band(g, pt(i), pt(j), 3, 5); // FUN_100a3280
      else {
        const width = g.dice(1, 2, 1); // FUN_100a32b8
        band(g, pt(i), pt(j), width, 6);
      }
    }
  }
}

/** PPC FUN_100a3a80: forests. */
export function forests(g: Gen): void {
  g.map.set16(COUNT, 0);
  seedClumps(g, g.dat.s16(0x34), 6, 2);
  seedClumps(g, g.dat.s16(0x36), 5, 1);
  linkClumps(g);
  drawClumps(g);
  tidyForest(g);
  fringeForest(g);
}

/** PPC FUN_100ab368: a straight five-wide strip between two random points, either turning
 *  forest and brush back to land (clear) or turning forest to brush. */
function strip(g: Gen, clear: boolean): void {
  const any = (): Pt => [g.dice(1, MAP_W, -1), g.dice(1, MAP_H, -1)];
  let pos = any();
  const to = any();
  let done = same(pos, to);
  while (!done) {
    const v = dirTo(pos, to);
    const d = dirIndex(g, v, -1);
    const l = dirOf(g, (d + 1) % 8), r = dirOf(g, (d + 7) % 8);
    const c = at(g, ...pos);
    if (clear ? c === 6 || c === 5 : c === 6) {
      for (const p of [pos, step(pos, l), step(pos, r), step(pos, l, 2), step(pos, r, 2)]) {
        put(g, ...clampPt(p), clear ? 7 : 5);
      }
    }
    pos = step(pos, v);
    if (same(pos, to)) done = true;
  }
}

/** PPC FUN_100ab9e4 / FUN_100abb68: a cell of class `from` with 3 sides of `to` becomes `to`. */
function absorb(g: Gen, from: number, to: number): void {
  eachInner((x, y) => {
    if (at(g, x, y) === from && sides(g, x, y, to) >= 3) put(g, x, y, to);
  });
}

/** PPC FUN_100abcec: strips through the forests. */
export function strips(g: Gen): void {
  for (let i = 0; i < g.dat.s16(0x40); i++) strip(g, false);
  for (let i = 0; i < g.dat.s16(0x3e); i++) strip(g, true);
  absorb(g, 5, 6);
  absorb(g, 7, 5);
  fringeForest(g);
}
