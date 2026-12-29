// Tidying passes over the terrain classes that several phases share.
import { nextTo, terrainFlag } from './core';
import { Gen } from './gen';
import { at, put, onEdge, sides, eachCell, eachInner } from './terrain-common';

/** Where two cells of one kind touch only at a corner (the other two cells of the 2x2 cross are of
 *  the `other` kind), fills one of those two, chosen by 1d10 < below. Part of PPC FUN_100a9628,
 *  FUN_100a2310 and FUN_100a35cc. */
export function joinDiagonals(
  g: Gen, own: (c: number) => boolean, other: (c: number) => boolean, fill: number, below: number,
): void {
  eachInner((x, y) => {
    if (!own(at(g, x, y))) return;
    const is = (dx: number, dy: number, f: (c: number) => boolean): boolean => f(at(g, x + dx, y + dy));
    const choose = (ax: number, ay: number, bx: number, by: number): void => {
      if (g.dice(1, 10, 0) < below) put(g, x + ax, y + ay, fill);
      else put(g, x + bx, y + by, fill);
    };
    if (is(1, 1, own) && is(-1, -1, own) && is(1, -1, other) && is(-1, 1, other)) choose(1, -1, -1, 1);
    else if (is(-1, 1, own) && is(1, -1, own) && is(-1, -1, other) && is(1, 1, other)) choose(-1, -1, 1, 1);
  });
}

/** PPC FUN_100a35cc: fills holes in forest (6) and brush (5), clears forest touching the shore and
 *  joins forest diagonals. */
export function tidyForest(g: Gen): void {
  // One sweep: clearing a cell next to the shore changes what later cells see.
  eachCell((x, y) => {
    if (!onEdge(x, y) && at(g, x, y) === 7) {
      if (sides(g, x, y, 6) === 4) put(g, x, y, 6);
      if (sides(g, x, y, 5) === 4) put(g, x, y, 5);
    }
    if (at(g, x, y) === 6 && nextTo(g, x, y, 3)) put(g, x, y, 7);
  });
  joinDiagonals(g, c => c === 6, c => c !== 6, 6, 6);
}

/** PPC FUN_100a39ac: rings forest (6) with class 5, if the terrain set has it. */
export function fringeForest(g: Gen): void {
  if (!terrainFlag(g)) return;
  eachCell((x, y) => {
    const c = at(g, x, y);
    if (c !== 6 && c !== 5 && nextTo(g, x, y, 6)) put(g, x, y, 5);
  });
}
