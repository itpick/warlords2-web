import { testAssets } from './harness';
import { loadWorld, type World } from '../../src/data/world';
import { newSetup, type SetupState } from '../../src/engine/setup';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import type { GameState } from '../../src/engine/state';
import { newArmy } from '../../src/engine/armies';
import { HERO } from '../../src/data/units';

export const TEST_SEED = 1;
/** Random() calls of the Sirians' first End Turn from turn1() (seed 1): the seven computer turns
 *  (ExecuteAITurn: the Knights' personality dice, the free heroes' names, the hero step's choice
 *  dice and win estimates, the garrisons' performance skips, ...) and the Sirians' turn-2 hero
 *  cost roll. It was 29 while the computer turn ran only its prelude (7 names, 7 x 3 Knight bias
 *  dice, the cost roll). A regression ratchet of this replica, not a count taken from the
 *  original. */
export const END_TURN_T1_CALLS = 323;
export function erythea(): { w: World; setup: SetupState } {
  const a = testAssets();
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  return { w: loadWorld(a, 'Erythea Campaign'), setup: newSetup(a.scenarios[idx]!, idx) };
}
/** Turn 1 as in the original's shots: Sir Gregor hired, nothing produced. */
export function turn1(seed = TEST_SEED): { w: World; s: GameState } {
  const { w, setup } = erythea();
  const start = newGame(w, setup, seed);
  return { w, s: apply(start.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state };
}

export const MYRE = { x: 87, y: 14 };
export const cityNamed = (s: GameState, name: string): number => s.cities.findIndex(c => c.name === name);
/** Turn 1 with the Sirians' hero alone at (x, y) with `mp` moves (a clone the test may edit). */
export function heroAt(x: number, y: number, mp = 15, seed = TEST_SEED): { w: World; s: GameState; hero: number } {
  const { w, s } = turn1(seed);
  const t = structuredClone(s);
  const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
  Object.assign(t.armies[hero]!, { x, y, mp, group: 0 });
  return { w, s: t, hero };
}
/** A new record of `owner` on (x, y) with `types` (strengths from the unit table unless given). */
export function addRecord(s: GameState, w: World, owner: number, x: number, y: number, types: number[], strength?: number[]): number {
  const a = newArmy();
  Object.assign(a, { x, y, owner, originOwner: owner, sprite: types[0]! });
  types.forEach((t, k) => {
    a.types[k] = t;
    a.strength[k] = strength?.[k] ?? (w.units[t]!.stats[0]! & 0xff);
    a.baseMove[k] = w.units[t]!.stats[3]! & 0xff;
  });
  a.mp = a.baseMove[0]!;
  s.armies.push(a);
  return s.armies.length - 1;
}

/** The turn-level events: a computer turn's own events (its progress, the shown moves, its
 *  battles, its end) left out, so a test can read the sequence of turns. */
export function turnEvents<E extends { type: string }>(events: E[]): E[] {
  const inner = new Set(['aiProgress', 'aiShow', 'aiStep', 'aiTurnEnd', 'battle', 'razed', 'sideEliminated']);
  let inAi = false;
  return events.filter(e => {
    if (e.type === 'aiTurn') { inAi = true; return true; }
    if (e.type === 'aiTurnEnd') { inAi = false; return false; }
    return !(inAi && inner.has(e.type));
  });
}

/** Strips the optional `trace` field (the Phase 2 AI-trace dump, engine/aiTrace.ts) off
 *  turnBegins / aiTurnEnd events, so toEqual on the event shapes stays readable. */
export function stripTrace<E extends { type: string }>(events: E[]): Array<Omit<E, 'trace'>> {
  return events.map(e => {
    const { trace, ...rest } = e as E & { trace?: unknown };
    void trace;
    return rest as Omit<E, 'trace'>;
  });
}
