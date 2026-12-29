// Rivers (and, with other flags, channels across the map) and the clean-up of the water.
import { nextTo } from './core';
import { Gen, MAP_W, MAP_H } from './gen';
import { joinDiagonals, tidyForest, fringeForest } from './terrain-shape';
import { type Pt, at, put, same, dirOf, dirTo, dirIndex, step, clampPt, eachCell, sides } from './terrain-common';

/** PPC FUN_100a8d88: a water course.
 *  wide: two cells each side instead of one (three if it crosses the map);
 *  meet: stop on reaching water; across: from the left edge to the right. */
export function river(g: Gen, wide: boolean, meet: boolean, across: boolean): void {
  const any = (): Pt => [g.dice(1, MAP_W, -1), g.dice(1, MAP_H, -1)];
  let p: Pt = [0, 0], q: Pt = [0, 0];
  if (across) {
    p = [0, g.dice(1, MAP_H, -1)];
    q = [MAP_W - 1, g.dice(1, MAP_H, -1)];
  } else {
    for (let i = 0; i < 200; i++) {
      p = any();
      const c = at(g, ...p);
      if (c === 5 || c === 6) break;
    }
    for (let i = 0; i < 200; i++) {
      q = any();
      const c = at(g, ...q);
      if (c === 2 || c === 3) break;
    }
  }
  const half = wide ? (across ? 3 : 2) : 1;
  const water = (v: Pt): void => put(g, ...clampPt(v), 2);
  let pos = p, done = same(p, q), wet = 0;
  while (!done) {
    const v = dirTo(pos, q);
    const d = dirIndex(g, v, -1);
    const side = (k: number): Pt => dirOf(g, (d + k) % 8);
    if (meet && at(g, ...step(pos, dirOf(g, d))) === 2) {
      if (wet === 1) done = true;
      else wet = 1;
    }
    water(pos);
    for (let w = 1; w <= half; w++) {
      water(step(pos, side(1), w));
      water(step(pos, side(7), w));
    }
    pos = step(pos, v);
    if (same(pos, q)) done = true;
    const k = g.dice(1, 4, 0);
    if (k === 2) pos = step(pos, side(2));
    else if (k === 3) pos = step(pos, side(6));
  }
}

/** PPC FUN_100a9628: rounds off the water: fills notches, drops lone shores, joins diagonals. */
export function tidyWater(g: Gen): void {
  eachCell((x, y) => {
    const c = at(g, x, y);
    if ((c === 7 || c === 5 || c === 6) && sides(g, x, y, 3) + sides(g, x, y, 2) >= 3) put(g, x, y, 2);
  });
  eachCell((x, y) => {
    if (at(g, x, y) === 3 && !nextTo(g, x, y, 7) && !nextTo(g, x, y, 5) && !nextTo(g, x, y, 6)) put(g, x, y, 2);
  });
  joinDiagonals(g, c => c === 2 || c === 3, c => c === 5 || c === 4 || c === 7, 3, 5);
}

/** PPC FUN_100a0038: sea next to land or forest becomes shore (class 3). */
export function shores(g: Gen): void {
  eachCell((x, y) => {
    if (at(g, x, y) === 2 && (nextTo(g, x, y, 7) || nextTo(g, x, y, 5) || nextTo(g, x, y, 6))) put(g, x, y, 3);
  });
}

/** PPC FUN_100a9c08: the rivers. */
export function rivers(g: Gen): void {
  for (let i = 0; i < g.dat.s16(0x3a); i++) river(g, false, true, false);
  for (let i = 0; i < g.dat.s16(0x38); i++) river(g, true, true, false);
  tidyWater(g);
  shores(g);
  tidyForest(g);
  fringeForest(g);
  tidyWater(g);
  shores(g);
}
