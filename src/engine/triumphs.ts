// History > Triumphs (FUN_1002dd8c): per side, what it has killed of every side, and its own
// losses (the entry against itself).
import type { GameState } from './state';

export const TRIUMPH_ARMY = 0, TRIUMPH_UNNATURAL = 1, TRIUMPH_HERO = 2, TRIUMPH_NAVY = 3, TRIUMPH_STANDARD = 4;
const real = (p: number) => p >= 0 && p < 8;

export function triumphCount(s: GameState, viewer: number, side: number, cat: number): number {
  return s.triumphs?.[(viewer * 8 + side) * 5 + cat] ?? 0;
}

/** Side `loser` lost a `cat` to side `by`: its own loss, and the other's triumph. Neutrals count
 *  only the real side's part. */
export function noteTriumph(s: GameState, loser: number, by: number, cat: number): void {
  if (!real(loser)) return;
  if (!s.triumphs || s.triumphs.length !== 320) s.triumphs = Array<number>(320).fill(0);
  s.triumphs[(loser * 8 + loser) * 5 + cat]!++;
  if (real(by) && by !== loser) s.triumphs[(by * 8 + loser) * 5 + cat]!++;
}
