// The human's proposals (View 4302) and the turn-start convergence of proposed and effective
// states (PPC FUN_10027150), gs+0x1582: bits 0-1 the effective state, bits 2-3 the proposed one.
import type { GameState } from './state';
import type { GameEvent } from './commands';
import { handle } from './registry';
import { addHistoryLine } from './history';

export const PEACE = 0, HOSTILE = 1, WAR = 2;
export const effectiveState = (s: GameState, a: number, b: number): number => s.diplomacy[a * 8 + b]! & 3;
export const proposedState = (s: GameState, a: number, b: number): number => (s.diplomacy[a * 8 + b]! >> 2) & 3;
function setEff(s: GameState, a: number, b: number, v: number): void {
  s.diplomacy[a * 8 + b] = (s.diplomacy[a * 8 + b]! & ~3) | v;
}
function setProp(s: GameState, a: number, b: number, v: number): void {
  s.diplomacy[a * 8 + b] = (s.diplomacy[a * 8 + b]! & ~0x0c) | (v << 2);
}

/** At the start of side `me`'s turn. A harsher proposal of mine takes effect at once, and the
 *  other side is left with at least my previous proposal; a milder one takes effect when theirs
 *  is as mild. History lines 9 (war) and 10 (peace); the message is shown only during a
 *  computer's turn. */
export function convergeDiplomacy(s: GameState, me: number, ev?: GameEvent[]): void {
  if (!s.options.diplomacy) return;
  const show = !s.players[me]!.human && !s.options.hiddenMap;
  for (let j = 0; j < 8; j++) {
    if (j === me) continue;
    const eff = effectiveState(s, me, j), prop = proposedState(s, me, j);
    if (eff === prop) continue;
    if (eff < prop) {
      setEff(s, me, j, prop);
      setEff(s, j, me, proposedState(s, me, j));
      if (proposedState(s, j, me) < effectiveState(s, j, me)) setProp(s, j, me, effectiveState(s, j, me));
      if (proposedState(s, me, j) === WAR) {
        addHistoryLine(s, me, 9, me, j, '');
        if (show) ev?.push({ type: 'diplomacy', player: me, other: j, war: true });
      }
    } else if (proposedState(s, j, me) <= prop) {
      setEff(s, me, j, prop);
      setEff(s, j, me, prop);
      if (prop === PEACE) {
        addHistoryLine(s, me, 10, me, j, '');
        if (show) ev?.push({ type: 'diplomacy', player: me, other: j, war: false });
      }
    }
  }
}

/** View 4302's buttons (FUN_10026f70): my proposal toward `side`; nothing changes until turn start. */
handle('propose', (s, c) => {
  if (!s.options.diplomacy) throw new Error('propose: diplomacy is off');
  const me = s.current;
  if (c.side === me || !s.players[c.side]?.alive || c.state < PEACE || c.state > WAR)
    throw new Error('propose: no such proposal');
  setProp(s, me, c.side, c.state);
});

/** The living sides, least notorious first (FUN_1002606c), each with the index of its rating
 *  title (DAT 562..569): the slots chosen for that many sides. */
export function diplomacyRatings(s: GameState): { side: number; title: number }[] {
  const sides = [0, 1, 2, 3, 4, 5, 6, 7].filter(p => s.players[p]!.alive)
    .sort((a, b) => s.players[a]!.notoriety - s.players[b]!.notoriety);
  const slots = [[0], [0, 7], [0, 3, 7], [0, 1, 5, 7], [0, 1, 3, 5, 7], [0, 1, 3, 5, 6, 7], [0, 1, 3, 4, 5, 6, 7],
    [0, 1, 2, 3, 4, 5, 6, 7]][sides.length - 1] ?? [];
  return sides.map((side, i) => ({ side, title: slots[i]! }));
}
