// End Turn: the human's End Turn handler (main.c AdvanceToNextPlayer), the round boundary, every
// next side's start of turn, the computer sides' turns (the AI prelude), and the next human's turn start.
import type { World } from '../data/world';
import { terrainAt } from './terrain';
import type { GameEvent } from './commands';
import type { GameState } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { addHistoryLine, historySnapshot } from './history';
import { EMPTY, NEUTRAL, newArmy, recalcArmyStrength, removeArmy } from './armies';
import { processStartOfTurn, techFlag } from './turnstart';
import { citySlotStat, slotUpkeep } from './production';
import { heroOfferCheck } from './heroes';
import { fogUpdatePlayer } from './fog';
import { aiTurn, notorietyOnStanceDrop } from './ai';
import { MUSIC_STATE, engineMusic, helmetComment } from './music';
import { giveUid } from './unitTable';

/** main.c ProcessNeutralCities (PPC FUN_1002ce38), at the round boundary, only with Active
 *  neutrals (gs+0x11a > 1): a neutral city on terrain 10 whose attacked-by mask (ext+0x50) is
 *  set counts its production down and, at 0, makes the unit (FUN_1002cae8). The chooser
 *  FUN_1001e794 is milestone 4: an attacked city with no production rolls nothing. */
export function processNeutralCities(s: GameState, w: World): void {
  if (s.options.neutral < 2) return;
  for (let ci = Math.min(s.cityCount, 139) - 1; ci >= 0; ci--) {
    const c = s.cities[ci]!;
    if (c.owner >= 0 && c.owner < 8) continue;            // a side's city
    if (c.sType >= 2) continue;                            // ruins, temples
    if (terrainAt(s, w, c.x, c.y) !== 10) continue;       // razed
    if (c.attackedBy === 0) continue;                      // never attacked
    if (c.progress > 0) c.progress--;
    if (c.progress !== 0 || c.production < 0) continue;
    const t = c.production;
    let str = citySlotStat(s, w, ci, t, 0);
    if (techFlag(w, s.current)) { str += 2; if (str > 9) str = 9; }   // the current player's flag
    const mv = citySlotStat(s, w, ci, t, 3);
    const up = slotUpkeep(s, w, ci, t);
    if (s.armies.length < 100) {
      const a = newArmy();
      a.x = c.x; a.y = c.y; a.owner = NEUTRAL; a.originOwner = NEUTRAL;
      a.sprite = w.units[t]?.id ?? t;
      a.types[0] = t; a.baseMove[0] = mv; a.strength[0] = str; a.upkeep[0] = up;
      a.mp = 0;
      recalcArmyStrength(a);
      s.armies.push(a);
      giveUid(s, a, 0);                                    // FUN_10021434
    } else {
      // the 100-record table is full: a free slot of a neutral record on the anchor only
      for (const a of s.armies.slice(0, 100)) {
        if (a.x !== c.x || a.y !== c.y || a.owner !== NEUTRAL) continue;
        const k = a.types.indexOf(EMPTY);
        if (k < 0) continue;
        a.types[k] = t; a.baseMove[k] = mv; a.strength[k] = str; a.upkeep[k] = up;
        a.xp[k] = 0; a.medals[k] = 0;
        giveUid(s, a, k);
        recalcArmyStrength(a);
        break;
      }
    }
    c.production = -1;                                     // progress stays 0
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
    addHistoryLine(s, p, 4, p, 0, pl.name);                // FUN_10038c60, before the line's die
    ev.push({ type: 'sideEliminated', player: p, line: 206 + dice(s, 1, 5, -1) });   // FUN_1005f678(0xc, -1)
  }
}

/** PPC FUN_1003d094's dominance flag (gs+0x15e), the part of the round-end flags this replica
 *  runs: with the game not won (gs+0x15c: the replica has no won flag yet, see the TODO below),
 *  exactly one living human (gs+0xd0 == 0) and at least one living computer side (gs+0xd0 == 1),
 *  and the flag still clear, the cities per side (FUN_1002bdc4: owner < 8 over the gs+0x1602
 *  cities, razed ones included) give the human's count H and the strongest living computer
 *  side's C; H > N/2 and H > C + N/8 (N = gs+0x1602, integer halves / eighths) set it. The
 *  surrender view the human sees next (FUN_10065d24 -> FUN_10040da4, View 4500, gs+0x160) is not
 *  modelled. */
export function roundEndDominance(s: GameState): void {
  if (s.dominance) return;
  let humans = 0, computers = 0, human = -1;
  for (let p = 7; p >= 0; p--) {
    const pl = s.players[p]!;
    if (!pl.alive) continue;
    if (pl.human) { humans++; human = p; } else computers++;
  }
  if (humans !== 1 || computers < 1) return;
  const n = Math.min(s.cityCount, s.cities.length);
  const count = Array<number>(8).fill(0);
  for (let ci = 0; ci < n; ci++) {
    const o = s.cities[ci]!.owner;
    if (o >= 0 && o < 8) count[o]!++;
  }
  let maxAI = 0;
  for (let p = 0; p < 8; p++) if (s.players[p]!.alive && !s.players[p]!.human && maxAI < count[p]!) maxAI = count[p]!;
  const h = count[human]!;
  if (n >> 1 < h && maxAI + (n >> 3) < h) s.dominance = true;
}

/** The round boundary of AdvanceToNextPlayer (PPC FUN_1003d4dc): turn + 1, the turn order reset
 *  (FUN_1003c838: 0..7, with Random Turns 20 swaps of two Dice(1,8,-1) picks), elimination
 *  (FUN_1003cb84), the end-game flags (FUN_1003d094, milestone 3), neutral production
 *  (FUN_1002ce38) and the history snapshot (FUN_10038890). */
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
  roundEndDominance(s);
  // TODO(M3): RoundEndGameFlags (FUN_1003d094's rest: the victory and the Offer of Peace flags)
  processNeutralCities(s, w);
  historySnapshot(s, w);                                   // FUN_10038890 (turns <= 201)
}

/** The human's turn start after AdvanceToNextPlayer's loop (main.c, after "Process start-of-turn:
 *  income, production, hero hire"), in the phases of PPC FUN_10065d24: the banner (the UI centres
 *  on the capital first: GetCapitalXY when the side still owns it, else its first record); phase
 *  -1, after the side's quest check (processStartOfTurn), the helmet's comment (FUN_10092c5c(5),
 *  helmetComment); phase 0, the hero offer (ShowHeroHire(cur, false), FUN_10032a24) and then the
 *  music: the hero tune when a hero is offered (FUN_10092484(4), no roll), else the turn tune
 *  (FUN_10092484(1) with its Dice(1,8,-1)); none of phase 0 once the dominance flag gs+0x15e is
 *  set. Then the fog (FogUpdatePlayer). The one place a human turn begins; newGame's first turn
 *  runs it too (the turn-1 offer always shows, so a new game rolls no turn tune: FUN_10029ac0,
 *  which does, loads a saved game). The rolls come in that order; the 'music' event goes before
 *  the 'heroOffer' it plays under. (Autosave and the TTURN2 tutorial are UI.) */
export function beginHumanTurn(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  ev.push({ type: 'turnBegins', player: p, turn: s.turn });
  helmetComment(s, p, ev);                                 // FUN_10065d24 phase -1
  if (!s.dominance) {                                      // phase 0
    const offer = heroOfferCheck(s, w, p, false);
    engineMusic(s, offer ? MUSIC_STATE.hero : MUSIC_STATE.turn, ev);
    if (offer) {
      s.pending = offer;
      ev.push({ type: 'heroOffer', offer });
    }
  }
  fogUpdatePlayer(s, p);
  // TODO(M3): the victory and the Offer of Peace
}

/** main.c AdvanceToNextPlayer's loop: the side that just played takes its stance-drop
 *  notoriety first (FUN_10027448), and not at all once the game is over. At a round end the
 *  round boundary; the next side in the order becomes current; a living one gets its start of
 *  turn, then a computer side plays (its own notoriety is the end of that turn, not this call)
 *  and a human ends the loop (true). With no living human the original lets the computer sides
 *  play on (4000-turn guard): milestone 4; here the game stops (false, 'noHumanLeft'). */
export function advanceToNextPlayer(s: GameState, w: World, ev: GameEvent[]): boolean {
  // FUN_10040fb8: the side that just played, while current is still that side.
  // A computer's roll is the end of aiTurn, not this call. Nothing rolls once over.
  if (s.over) return false;
  notorietyOnStanceDrop(s, s.current);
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
    // a computer side's turn plays the computer tune first (PPC FUN_100410ec SelectMusic(2), before
    // FUN_100651cc's hero offer; main.c LoadAndPlayMusic(MUSIC_STATE_AITURN)): its pick rolls once,
    // the next computer side keeps it (the original's log: Dice(1,5,-1) between the human's hero
    // name and the first computer side's)
    if (!pl.human) engineMusic(s, MUSIC_STATE.aiTurn, ev);
    processStartOfTurn(s, w, next);
    if (pl.human) return true;
    aiTurn(s, w, next, ev);
  }
}

// main.c End Turn (the Turn menu, Tab/Return/Enter) for the human whose turn it is: the selection
// is UI state, pending orders are NOT run (the original leaves them for the player), and the
// turn passes on (AdvanceToNextPlayer) to the next human's turn start.
handle('endTurn', (s, _c, w, ev) => {
  if (s.over) throw new Error('endTurn: the game is over');
  if (s.pending) throw new Error('endTurn: a hero offer waits for answerHero');
  if (s.decision) throw new Error('endTurn: a choice waits');
  if (advanceToNextPlayer(s, w, ev)) beginHumanTurn(s, w, s.current, ev);
});

