// The history the original keeps for History > Events / Cities / Gold (the engine side). Two parts:
//   - each side's lines of the round (gs+0x1422 + p*0x2C: a count byte, two kinds, two pairs of
//     shorts, two 16-byte strings), written by PPC FUN_10038c60 wherever something notable
//     happens; at most two a round, the lower kinds win;
//   - the round record (PPC FUN_10038890, from the round boundary FUN_1003d4dc): the sides' gold,
//     every city's owner (0xFF razed), and the round's lines (FUN_1003865c: at most 10), then the
//     lines are cleared (FUN_10038860).
// Line kinds (the writers): 0 a hero joins (FUN_10033280: a = the city, the hero's name), 1 a hero
// dies (FUN_1002e7d4: a = the city of the battle or -1; FUN_100539e8: a = -2, a ruin's guardian),
// 2 a quest done (FUN_1004e0f4), 3 a quest taken (FUN_1004b11c), 4 a side is out (FUN_1003cb84),
// 5 a great battle won at a city (FUN_1002e7d4: a = the attacker or -1 under a hero, b = the city),
// 6 a site searched (FUN_100539e8 / FUN_1005447c: a = the item's index, 100 allies, 101 a sage,
// 102 gold), 7 the game is won (FUN_1003d094 / FUN_10040c28), 8 a treaty broken (FUN_100300e8:
// a = the breaker, b = the other side), 9 War and 10 Peace (FUN_10027150).
// The record also keeps the sides' winning values (FUN_10050bb0). Not kept: the table at TOC-0x324
// and the document's section framing.
import type { World } from '../data/world';
import type { GameState } from './state';
import { terrainAt } from './terrain';
import { winningValues } from './reports';

export type HistoryLine = { kind: number; a: number; b: number; text: string };
/** gs+0x1422 + p*0x2C: `n` the count byte (0..2); `e` the two entries (stale ones stay). */
export type HistorySide = { n: number; e: HistoryLine[] };
export type HistoryRound = { turn: number; gold: number[]; cities: number[]; lines: (HistoryLine & { side: number })[]; scores?: number[] };

const blankLine = (): HistoryLine => ({ kind: 0, a: 0, b: 0, text: '' });

export function blankHistoryLines(): HistorySide[] {
  return Array.from({ length: 8 }, () => ({ n: 0, e: [blankLine(), blankLine()] }));
}

/** PPC FUN_10038c60(side, kind, a, b, text): the side's next line while it has fewer than two;
 *  else the line with the higher kind (the second on a tie) is replaced when the new kind is
 *  lower, and the new line is dropped otherwise. */
export function addHistoryLine(s: GameState, side: number, kind: number, a: number, b: number, text: string): void {
  if (side < 0 || side > 7) return;
  if (!s.historyLines) s.historyLines = blankHistoryLines();
  const h = s.historyLines[side]!;
  let slot: number;
  if (h.n < 2) slot = h.n++;
  else {
    slot = h.e[0]!.kind <= h.e[1]!.kind ? 1 : 0;
    if (h.e[slot]!.kind <= kind) return;
  }
  h.e[slot] = { kind, a, b, text: text.slice(0, 15) };
}

/** PPC FUN_10038890 (the round boundary, after neutral production): from turn 2 to 201 the
 *  round's record; FUN_1003865c takes every side's first line, then second lines while fewer than
 *  10 are taken, listed by side; FUN_10038860 clears the counts. */
export function historySnapshot(s: GameState, w: World): void {
  if (!s.historyLines) s.historyLines = blankHistoryLines();
  if (!s.history) s.history = [];
  const turn = s.turn < 2 ? 1 : s.turn;
  if (turn > 201) return;
  const take = s.historyLines.map(h => [h.n > 0, false]);
  let n = take.filter(t => t[0]).length;
  s.historyLines.forEach((h, p) => { if (h.n > 1 && n < 10) { n++; take[p]![1] = true; } });
  const lines: HistoryRound['lines'] = [];
  s.historyLines.forEach((h, p) => { for (let k = 0; k < 2; k++) if (take[p]![k]) lines.push({ side: p, ...h.e[k]! }); });
  const cities: number[] = [];
  for (let ci = 0; ci < s.cityCount; ci++) {
    const c = s.cities[ci]!;
    cities.push(terrainAt(s, w, c.x, c.y) === 10 ? c.owner & 0xff : 0xff);
  }
  s.history.push({ turn: s.turn, gold: s.players.map(pl => pl.gold), cities, lines, scores: winningValues(s) });
  for (const h of s.historyLines) h.n = 0;
}
