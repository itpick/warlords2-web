// End Turn: the human's End Turn handler (main.c AdvanceToNextPlayer), the round boundary, every
// next side's start of turn, the computer sides' (stubbed) turns, and the next human's turn start.
import type { World } from '../data/world';
import { terrainType } from '../data/scenario';
import type { GameEvent } from './commands';
import type { GameState } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { removeArmy } from './armies';
import { processStartOfTurn } from './turnstart';
import { heroOfferCheck } from './heroes';
import { fogUpdatePlayer } from './fog';
import { aiTurnStub } from './ai';

/** main.c ProcessNeutralCities (PPC FUN_1002ce38), at the round boundary, only with Active
 *  neutrals (gs+0x11a > 1): a neutral city on terrain 10 that has been ATTACKED (the attacked-by
 *  mask, ext+0x50) counts its production down and makes its unit, and an idle one chooses with
 *  the AI chooser FUN_1001e794. Nothing attacks before combat (milestone 3), so the mask is 0 for
 *  every city and each one is passed over: the loop below is that guard and nothing else.
 *  TODO(M3): the attacked-by mask, the countdown and merge (FUN_1002cae8); TODO(M4): the chooser. */
export function processNeutralCities(s: GameState, w: World): void {
  if (s.options.neutral < 2) return;
  const attacked = (_ci: number): boolean => false;       // ext+0x50: no combat in M2
  for (let ci = Math.min(s.cityCount, 139) - 1; ci >= 0; ci--) {
    const c = s.cities[ci]!;
    if (c.owner >= 0 && c.owner < 8) continue;            // a side's city
    if (c.sType >= 2) continue;                            // ruins, temples
    if (terrainType(w.scenario, c.x, c.y) !== 10) continue; // razed
    if (!attacked(ci)) continue;                           // never attacked
  }
}

/** main.c EliminateDeadPlayers (PPC FUN_1003cb84), once per round: a living side with no city
 *  loses its records, its gold, its treaties (Hostile both ways) and its life; gs+0xD0 stays
 *  (the human flag is not cleared). Emits sideEliminated with a DAT line (206..210,
 *  FUN_1005f678(0xc, -1)); history and the last-side endings (DAT 221, gs+0x15c) are milestone 5. */
export function eliminateDeadPlayers(s: GameState, w: World, ev: GameEvent[]): void {
  const cc = Math.min(s.cityCount, 139);
  for (let p = 0; p < 8; p++) {
    const pl = s.players[p]!;
    if (!pl.alive) continue;
    let has = false;
    for (let ci = 0; ci < cc && !has; ci++) if (s.cities[ci]!.sType < 2 && s.cities[ci]!.owner === p) has = true;
    if (has) continue;
    for (let ri = Math.min(s.armies.length, 100) - 1; ri >= 0; ri--)
      if (s.armies[ri]!.owner === p) removeArmy(s, w, ri);
    pl.gold = 0;                                           // gs+0x186+p*0x14
    for (let q = 0; q < 8; q++) {                          // DIPLO_HOSTILE (1) proposed and effective
      s.diplomacy[p * 8 + q] = (s.diplomacy[p * 8 + q]! & 0xf0) | (1 << 2) | 1;
      s.diplomacy[q * 8 + p] = (s.diplomacy[q * 8 + p]! & 0xf0) | (1 << 2) | 1;
    }
    pl.alive = false;                                      // gs+0x138 (and gs+0x148)
    // gs+0xD0 stays: PPC FUN_1003cb84 does not write the human flag
    ev.push({ type: 'sideEliminated', player: p, line: 206 + dice(s, 1, 5, -1) });   // FUN_1005f678(0xc, -1)
  }
}

/** The round boundary of AdvanceToNextPlayer (PPC FUN_1003d4dc): turn + 1, the turn order reset
 *  (FUN_1003c838: 0..7, with Random Turns 20 swaps of two Dice(1,8,-1) picks), elimination
 *  (FUN_1003cb84), the end-game flags (FUN_1003d094, milestone 3), neutral production
 *  (FUN_1002ce38) and the history snapshot (FUN_10038890, milestone 5). */
function roundBoundary(s: GameState, w: World, ev: GameEvent[]): void {
  s.turn++;                                                // gs+0x136
  s.order = [0, 1, 2, 3, 4, 5, 6, 7];                      // gs+0x164
  if (s.options.randomTurns)
    for (let k = 0; k < 20; k++) {
      const a = dice(s, 1, 8, -1), b = dice(s, 1, 8, -1);
      const t = s.order[b]!; s.order[b] = s.order[a]!; s.order[a] = t;
    }
  s.orderIndex = 0;                                        // gs+0x174 (gs+0x118 = 0)
  eliminateDeadPlayers(s, w, ev);
  // TODO(M3): RoundEndGameFlags (FUN_1003d094's rest: the victory and the Offer of Peace flags)
  processNeutralCities(s, w);
  // TODO(M5): RecordTurnSnapshot (FUN_10038890, turns <= 201)
}

/** The human's turn start after AdvanceToNextPlayer's loop (main.c, after "Process start-of-turn:
 *  income, production, hero hire"): the banner (the UI centres on the capital first: GetCapitalXY
 *  when the side still owns it, else its first record), the hero offer (ShowHeroHire(cur, false),
 *  PPC FUN_1000d1a4, unless the dominance flag gs+0x15e is set: never before milestone 3), and the
 *  fog (FogUpdatePlayer). The one place a human turn begins; newGame's first turn runs it too.
 *  (Autosave, music, the voice advisor, the TTURN2 tutorial and the quest check are UI or later
 *  milestones; LoadAndPlayMusic's Random() is sound, milestone 5, and is not modelled.) */
export function beginHumanTurn(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  ev.push({ type: 'turnBegins', player: p, turn: s.turn });
  const offer = heroOfferCheck(s, w, p, false);
  if (offer) {
    s.pending = offer;
    ev.push({ type: 'heroOffer', offer });
  }
  fogUpdatePlayer(s, p);
  // TODO(M3): the quest check at turn start (FUN_1004e384(-1)), the victory and the Offer of Peace
}

/** main.c AdvanceToNextPlayer's loop: at a round end the round boundary; the next side in the
 *  order becomes current; a living one gets its start of turn, then a computer side plays (the M2
 *  stub) and a human ends the loop (true). With no living human the original lets the computer
 *  sides play on (4000-turn guard): milestone 4; here the game stops (false, 'noHumanLeft'). */
export function advanceToNextPlayer(s: GameState, w: World, ev: GameEvent[]): boolean {
  for (;;) {
    if (s.orderIndex > 7) roundBoundary(s, w, ev);        // gs+0x118, set when the index passed 7
    if (!s.players.some(p => p.alive && p.human)) {
      s.over = 'noHuman';
      ev.push({ type: 'noHumanLeft' });
      return false;
    }
    const next = s.order[s.orderIndex]!;
    s.current = next;                                      // gs+0x110
    s.orderIndex++;                                        // gs+0x174
    const pl = s.players[next]!;
    if (!pl.alive) continue;
    processStartOfTurn(s, w, next);
    if (pl.human) return true;
    aiTurnStub(s, w, next, ev);
  }
}

// main.c End Turn (the Turn menu, Tab/Return/Enter) for the human whose turn it is: the selection
// is UI state, pending orders are NOT run (the original leaves them for the player), and the
// turn passes on (AdvanceToNextPlayer) to the next human's turn start.
handle('endTurn', (s, _c, w, ev) => {
  if (s.over) throw new Error('endTurn: the game is over');
  if (s.pending) throw new Error('endTurn: a hero offer waits for answerHero');
  if (advanceToNextPlayer(s, w, ev)) beginHumanTurn(s, w, s.current, ev);
});

