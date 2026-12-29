// The numbers behind the Reports and History windows (PPC FUN_1004f704 and FUN_10050bb0): pure
// reads of the state.
import type { World } from '../data/world';
import type { GameState } from './state';
import { EMPTY } from './armies';
import { playerIncome, playerUpkeep } from './turnstart';

export const REPORT_ARMIES = 0, REPORT_CITIES = 1, REPORT_GOLD = 2, REPORT_PRODUCTION = 3, REPORT_WINNING = 4;

/** Units (not records) per side, those in transit included. */
export function armyCounts(s: GameState): number[] {
  const out = Array<number>(8).fill(0);
  for (const a of s.armies) {
    if (a.owner < 0 || a.owner > 7) continue;
    for (const t of a.types) if (t !== EMPTY) out[a.owner]!++;
  }
  return out;
}

export function cityCounts(s: GameState): number[] {
  const out = Array<number>(8).fill(0);
  for (let ci = 0; ci < Math.min(s.cityCount, s.cities.length); ci++) {
    const c = s.cities[ci]!;
    if (c.sType < 2 && c.owner >= 0 && c.owner < 8) out[c.owner]!++;
  }
  return out;
}

/** FUN_1004f704 tab 4: (gold up to 10000 + 5 incomes + upkeep + the own cities' defence x income)
 *  / 30, clamped to 1..500. */
export function winningScores(s: GameState): number[] {
  return s.players.map((pl, p) => {
    let v = Math.min(pl.gold, 10000) + 5 * playerIncome(s, p) + playerUpkeep(s, p);
    for (let ci = 0; ci < Math.min(s.cityCount, s.cities.length); ci++) {
      const c = s.cities[ci]!;
      if (c.sType < 2 && c.owner === p) v += c.defence * c.income;
    }
    return Math.max(1, Math.min(500, Math.trunc(v / 30)));
  });
}

/** The winning value 0..100 (FUN_10050bb0): the score / 5. */
export const winningValues = (s: GameState): number[] => winningScores(s).map(v => Math.trunc(v / 5));

export interface Report {
  values: number[];      // the bars, per side
  max: number;           // the scale's right end
  own: number;           // the current side's number (armies, cities, gold or production entries)
  rank: number;          // Winning: the sides with a greater score
}

export function report(s: GameState, w: World, tab: number): Report {
  void w;
  const me = s.current;
  if (tab === REPORT_WINNING) {
    const score = winningScores(s);
    return { values: score.map(v => Math.trunc(v / 5)), max: 100, own: score[me]!, rank: score.filter(v => v > score[me]!).length };
  }
  const values = tab === REPORT_ARMIES ? armyCounts(s)
    : tab === REPORT_GOLD ? s.players.map(p => p.gold)
    : tab === REPORT_CITIES ? cityCounts(s)
    : Array<number>(8).fill(0);
  let max = Math.max(0, ...values);
  if (max % 2) max++;
  const own = tab === REPORT_PRODUCTION ? s.produced?.length ?? 0 : values[me]!;
  return { values, max, own, rank: 0 };
}
