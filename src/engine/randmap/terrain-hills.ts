// The hills phase (100a271c, hills being class 4) and the swamp phase (100a66a8, class 8).
import { nextTo, scatterAround } from './core';
import { Gen } from './gen';
import { joinDiagonals } from './terrain-shape';
import { type Pt, at, put, sides, dirOf, step, clampPt, eachCell, randomLand } from './terrain-common';

// dat: hill cells so far, hill cells wanted.
const HILLS = 0x1f52, WANTED = 0x1f54;

const count = (g: Gen): void => g.dat.set16(HILLS, g.dat.s16(HILLS) + 1);

/** PPC FUN_100a1d8c: how many hill cells the land should get. */
function setTarget(g: Gen): void {
  let land = 0;
  eachCell((x, y) => {
    const c = at(g, x, y);
    if (c === 7 || c === 5 || c === 6) land++;
  });
  g.dat.set16(WANTED, Math.trunc(land / 100) * g.dat.s16(0x3c));
  g.dat.set16(HILLS, 0);
}

/** PPC FUN_100a1e50: a star of ridges from a random point of land. */
function ridges(g: Gen): void {
  const start = randomLand(g);
  const short = g.dice(1, 100, 0) < 65;
  const lens: number[] = [];
  for (let d = 0; d < 8; d++) lens.push(short ? g.dice(1, 8, 2) : g.dice(1, 10, 5));
  const width = short ? 4 : 6, add = short ? 2 : 4;
  const raise = (p: Pt): void => {
    if (at(g, ...p) !== 7) return;
    put(g, ...p, 4);
    count(g);
  };
  put(g, ...start, 4);
  count(g);
  for (let d = 0; d < 8; d++) {
    let pos = start;
    for (let n = 1; n <= lens[d]!; n++) {
      pos = clampPt(step(pos, dirOf(g, d)));
      raise(pos);
      const faces = width - (n >> 1);
      const left = g.dice(1, faces, add - (n >> 2));
      const right = g.dice(1, faces, add - Math.trunc(n / 3));
      for (const [len, side] of [[left, (d + 2) % 8], [right, (d + 6) % 8]] as const) {
        let p = pos;
        for (let j = 0; j < len; j++) {
          p = clampPt(step(p, dirOf(g, side)));
          raise(p);
        }
      }
    }
  }
}

/** PPC FUN_100a2310: fills notches in the hills and joins their diagonals. */
function tidyHills(g: Gen): void {
  eachCell((x, y) => {
    if (at(g, x, y) === 7 && sides(g, x, y, 4) >= 3) {
      put(g, x, y, 4);
      count(g);
    }
  });
  joinDiagonals(g, c => c === 4, c => c === 5 || c === 3 || c === 7, 4, 5);
}

/** PPC FUN_100a271c: hills. */
export function hills(g: Gen): void {
  setTarget(g);
  while (g.dat.s16(HILLS) < g.dat.s16(WANTED)) {
    ridges(g);
    tidyHills(g);
  }
}

/** PPC FUN_100a64c0: one swamp, preferably by the shore: the first land pick next to water, or
 *  else the fifth land pick. */
function marsh(g: Gen): void {
  let tries = 0, x = 0, y = 0, found = false;
  while (!found) {
    x = g.dice(1, 102, 5);
    y = g.dice(1, 146, 5);
    if (at(g, x, y) !== 7) continue;
    if (tries >= 4) break;
    found = nextTo(g, x, y, 3) || nextTo(g, x + 1, y, 3) || nextTo(g, x, y + 1, 3) || nextTo(g, x + 1, y + 1, 3);
    tries++;
  }
  put(g, x, y, 8);
  for (const [dx, dy] of [[0, 0], [1, 1], [-1, -1], [-1, 1], [1, -1]] as const) scatterAround(g, x + dx, y + dy);
}

/** PPC FUN_100a66a8: swamps. */
export function swamp(g: Gen): void {
  const n = g.dice(1, 3, 0);
  for (let i = 0; i < n; i++) marsh(g);
}
