// Helpers shared by the terrain phases (coast, forests, strips, rivers, hills, swamp).
import { clamp } from './core';
import { Gen, MAP_W, MAP_H } from './gen';

export type Pt = [number, number];
export type Cell = (x: number, y: number) => void;

const CLS = 0x34a;

/** Terrain class at (x, y) by raw offset, as the original reads it: x = -1 or MAP_W wraps to the
 *  neighbouring row and y = -1 falls in the map block's header. Past the block's end reads 0. */
export function at(g: Gen, x: number, y: number): number {
  const o = CLS + y * MAP_W + x;
  return o >= 0 && o < g.map.b.length ? g.map.s8(o) : 0;
}

/** Raw-offset write, the counterpart of at(). */
export function put(g: Gen, x: number, y: number, c: number): void {
  const o = CLS + y * MAP_W + x;
  if (o >= 0 && o < g.map.b.length) g.map.set8(o, c);
}

export const onEdge = (x: number, y: number): boolean =>
  x === 0 || y === 0 || x === MAP_W - 1 || y === MAP_H - 1;

export const same = (a: Pt, b: Pt): boolean => a[0] === b[0] && a[1] === b[1];

export const getPt = (g: Gen, o: number): Pt => [g.dat.s16(o), g.dat.s16(o + 2)];
export function setPt(g: Gen, o: number, p: Pt): void { g.dat.set16(o, p[0]); g.dat.set16(o + 2, p[1]); }

/** Direction offset d from the dat table (d = -1 reads the bytes before it, as the original does). */
export const dirOf = (g: Gen, d: number): Pt => getPt(g, 0xbc + d * 4);

/** The index of a direction in the table, or `none`. */
export function dirIndex(g: Gen, v: Pt, none: number): number {
  let r = none;
  for (let d = 0; d < 8; d++) if (same(dirOf(g, d), v)) r = d;
  return r;
}

export const step = (p: Pt, v: Pt, k = 1): Pt => [p[0] + v[0] * k, p[1] + v[1] * k];
export const clampPt = (p: Pt): Pt => clamp(p[0], p[1]);

/** PPC FUN_1009eb70: Chebyshev distance. */
export const dist = (a: Pt, b: Pt): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** PPC FUN_1009ebec: the compass step from a towards b, by slope. */
export function dirTo(a: Pt, b: Pt): Pt {
  const [ax, ay] = a, [bx, by] = b;
  if (bx === ax) return [0, ay === by ? 0 : ay > by ? -1 : 1];
  if (by === ay) return [ax > bx ? -1 : 1, 0];
  const s = (by - ay) / (bx - ax);
  if (ax > bx) {
    if (!(s < 2.414)) return [0, -1];
    if (!(s < 0.414)) return [-1, -1];
    if (!(s < -0.414)) return [-1, 0];
    if (!(s < -2.414)) return [-1, 1];
    return [0, 1];
  }
  if (!(s < 2.414)) return [0, 1];
  if (!(s < 0.414)) return [1, 1];
  if (!(s < -0.414)) return [1, 0];
  if (!(s < -2.414)) return [1, -1];
  return [0, -1];
}

/** PPC FUN_1009f2a4: the direction turned by -1..3 eighths (dice). */
export function turn(g: Gen, v: Pt): Pt {
  let d = 0;
  while (d < 8 && !same(dirOf(g, d), v)) d++;
  return dirOf(g, g.dice(1, 5, d - 2) % 8);
}

/** Every cell, columns outermost (the order of most of the original's sweeps). */
export function eachCell(f: Cell): void {
  for (let x = 0; x < MAP_W; x++) for (let y = 0; y < MAP_H; y++) f(x, y);
}

/** Every cell not on the map's edge. */
export function eachInner(f: Cell): void {
  for (let x = 1; x < MAP_W - 1; x++) for (let y = 1; y < MAP_H - 1; y++) f(x, y);
}

/** How many of the 4 orthogonal neighbours have class c. */
export const sides = (g: Gen, x: number, y: number, c: number): number =>
  +(at(g, x, y + 1) === c) + +(at(g, x, y - 1) === c) + +(at(g, x + 1, y) === c) + +(at(g, x - 1, y) === c);

/** A random cell of class 7 (land). */
export function randomLand(g: Gen): Pt {
  for (;;) {
    const x = g.dice(1, MAP_W, -1), y = g.dice(1, MAP_H, -1);
    if (at(g, x, y) === 7) return [x, y];
  }
}
