// The victory half of PPC FUN_1003d094 and the computer sides' Offer of Peace (FUN_10040da4,
// FUN_10040c28). gs+0x15c the game is won, gs+0x160 the offer was made.
import type { GameState } from './state';
import type { GameEvent } from './commands';
import { handle } from './registry';
import { addHistoryLine } from './history';
import { heroOfferCheck } from './heroes';

export function winGame(s: GameState, winner: number, ev: GameEvent[]): void {
  s.winner = winner;
  s.over = 'won';
  addHistoryLine(s, winner, 7, winner, 0, s.players[winner]!.name);
  ev.push({ type: 'gameWon', player: winner });
}

/** At the round boundary: the lone side left wins (a human only with more than half the cities). */
export function roundEndVictory(s: GameState, ev: GameEvent[]): void {
  if (s.over) return;
  const humans: number[] = [], computers: number[] = [];
  s.players.forEach((p, i) => { if (p.alive) (p.human ? humans : computers).push(i); });
  const n = Math.min(s.cityCount, s.cities.length);
  if (humans.length === 1 && computers.length === 0) {
    let own = 0;
    for (let ci = 0; ci < n; ci++) if (s.cities[ci]!.owner === humans[0]) own++;
    if (own > n >> 1) winGame(s, humans[0]!, ev);
  } else if (humans.length === 0 && computers.length === 1) winGame(s, computers[0]!, ev);
}

/** The offer is made once, at a human's turn start with the dominance flag set. */
export function offerPeace(s: GameState, ev: GameEvent[]): boolean {
  if (s.over || !s.dominance || s.offerMade) return false;
  s.offerMade = true;
  s.decision = { kind: 'peace' };
  ev.push({ type: 'peaceOffer' });
  return true;
}

handle('answerPeace', (s, c, w, ev) => {
  if (s.decision?.kind !== 'peace') throw new Error('answerPeace: no offer waits');
  s.decision = null;
  if (c.accept) {
    for (const p of s.players) if (!p.human) p.alive = false;
    winGame(s, s.current, ev);
    return;
  }
  // refused: the turn start goes on
  const offer = heroOfferCheck(s, w, s.current, false);
  if (offer) { s.pending = offer; ev.push({ type: 'heroOffer', offer }); }
});
