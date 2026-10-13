// The computer's stacks on boats: the path core already lets a ground stack cross between land and
// water through a port (a coastal city, an anchor, a bridge); the computer's executor boards and
// lands as the original's FUN_100171d4 tail and FUN_10017c28 do (main.c PathBoardOrLand), the
// move's result is then 2 (FUN_10017cb4) and the stack stops there for the turn.
import { describe, expect, test } from 'vitest';
import { aiMoveStack } from '../../src/engine/aiMove';
import { ARMY_EMBARKED_BIT, executeAIPathSteps, pathBuildStack, wavefrontPath, PABIL_EMBARKED, PMODE_GROUND } from '../../src/engine/move';
import { syncAIOrders } from '../../src/engine/ai';
import { terrainAt } from '../../src/engine/terrain';
import { T } from '../../src/data/scenario';
import { HERO } from '../../src/data/units';
import { turn1, addRecord, cityNamed } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import type { GameEvent } from '../../src/engine/commands';

const LI = 2;   // Light Infantry
const wet = (s: GameState, w: World, x: number, y: number) => {
  const t = terrainAt(s, w, x, y);
  return t === T.WATER || t === T.SHORE;
};

/** Marspray (97,13), a neutral coastal city on Erythea, given to side 1 with its garrison gone, and
 *  a side-1 stack of `types` in it with `mp` moves. */
function marspray(types: number[][], mp: number, embarked = false): { w: World; t: GameState; recs: number[] } {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const ci = cityNamed(t, 'Marspray');
  const c = t.cities[ci]!;
  c.owner = 1;
  t.armies = t.armies.filter(a => !(a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1));
  const recs = types.map(ty => addRecord(t, w, 1, c.x + 1, c.y, ty));
  for (const r of recs) { t.armies[r]!.mp = mp; if (embarked) t.armies[r]!.status |= ARMY_EMBARKED_BIT; }
  syncAIOrders(t);
  return { w, t, recs };
}

describe('the computer boards and lands on its path (PPC FUN_100171d4 / FUN_10017c28 / FUN_10017cb4)', () => {
  test('a land stack leaving a coastal city onto the sea boards on the first water tile: embarked, MP 0, result 2', () => {
    const { w, t, recs } = marspray([[LI], [LI]], 12);
    const ev: GameEvent[] = [];
    const r = aiMoveStack(t, w, recs, 104, 10, ev);
    expect(r).toBe(2);
    const steps = ev.filter(e => e.type === 'aiStep');
    expect(steps.length).toBe(1);                               // one tile out of the port and stop
    for (const i of recs) {
      const a = t.armies[i]!;
      expect(wet(t, w, a.x, a.y)).toBe(true);
      expect(a.status & ARMY_EMBARKED_BIT).toBe(ARMY_EMBARKED_BIT);
      expect(a.mp).toBe(0);
    }
    expect(pathBuildStack(t, w, recs)).toMatchObject({ mode: PMODE_GROUND, flags: PABIL_EMBARKED });
    // FUN_10018180's case 2 (0x100182bc): FUN_100562e0 marks the movers 0x40, stuck for the turn
    for (const i of recs) expect(t.aiOrders[i]!.flags & 0x40).toBe(0x40);
  });

  test('embarked, the stack sails on with its 20 MP to the sea tile and stays embarked', () => {
    const { w, t, recs } = marspray([[LI]], 12);
    aiMoveStack(t, w, recs, 104, 10, []);
    const a = t.armies[recs[0]!]!;
    a.mp = 20;                                                  // the turn start's 20 + carry (FUN_10064f24)
    const r = aiMoveStack(t, w, recs, 104, 10, []);
    expect(r).toBe(4);
    expect([a.x, a.y, a.status & ARMY_EMBARKED_BIT]).toEqual([104, 10, ARMY_EMBARKED_BIT]);
    expect(a.mp).toBeGreaterThan(0);
  });

  test('an embarked stack ending its move in a coastal city lands there (the city is not Bridge / Water / Shore): MP 0', () => {
    const { w, t, recs } = marspray([[LI], [LI]], 20, true);
    for (const i of recs) Object.assign(t.armies[i]!, { x: 100, y: 12 });   // at sea off Marspray
    expect(wet(t, w, 100, 12)).toBe(true);
    const r = aiMoveStack(t, w, recs, 98, 13, []);
    expect(r).toBe(4);
    for (const i of recs) expect([t.armies[i]!.x, t.armies[i]!.y, t.armies[i]!.status & ARMY_EMBARKED_BIT, t.armies[i]!.mp]).toEqual([98, 13, 0, 0]);
  });

  test('sailing through a coastal city (a port) onto open land: the stack lands on the first land tile, MP 0, result 2', () => {
    const { w, t, recs } = marspray([[LI], [LI]], 20, true);
    for (const i of recs) Object.assign(t.armies[i]!, { x: 100, y: 12 });
    const r = aiMoveStack(t, w, recs, 93, 13, []);
    expect(r).toBe(2);
    for (const i of recs) {
      const a = t.armies[i]!;
      expect(a.status & ARMY_EMBARKED_BIT).toBe(0);
      expect(a.mp).toBe(0);
      expect(wet(t, w, a.x, a.y)).toBe(false);
      expect(terrainAt(t, w, a.x, a.y)).not.toBe(T.CITY);      // past the city's 2x2
    }
  });

  test('a hero boards with the infantry; a flier stays as it is (FUN_100171d4: flying units never board)', () => {
    const { w, t, recs } = marspray([[LI], [HERO]], 12);
    aiMoveStack(t, w, recs, 104, 10, []);
    for (const i of recs) expect(t.armies[i]!.status & ARMY_EMBARKED_BIT).toBe(ARMY_EMBARKED_BIT);
    // a flying record in a ground stack (forced here: a flier cannot be part of a ground stack's
    // mode otherwise) stays unembarked; its MP is not zeroed by FUN_10017c28
    const f = marspray([[LI], [LI]], 12);
    const flier = f.w.units.findIndex((u, k) => k > 0 && k !== HERO && ((u?.stats[16] ?? 0) & 0xff) >= 1);
    expect(flier).toBeGreaterThan(0);
    const fr = f.recs[1]!;
    f.t.armies[fr]!.types[0] = flier;
    const m = pathBuildStack(f.t, f.w, f.recs);
    Object.assign(m, { mode: PMODE_GROUND, flags: 0 });
    const dirs = wavefrontPath(f.t, f.w, m, { x: 98, y: 13 }, { x: 104, y: 10 })!;
    const ex = executeAIPathSteps(f.t, f.w, m, dirs, { x: 104, y: 10 });
    expect(ex.boarded).toBe(1);
    expect(ex.result).toBe(2);
    expect(f.t.armies[f.recs[0]!]!.status & ARMY_EMBARKED_BIT).toBe(ARMY_EMBARKED_BIT);
    expect(f.t.armies[f.recs[0]!]!.mp).toBe(0);
    expect(f.t.armies[fr]!.status & ARMY_EMBARKED_BIT).toBe(0);
    expect(f.t.armies[fr]!.mp).toBeGreaterThan(0);
  });

  test('a move from the coastal city onto the sea boards (main.c:16140 PathBoardOrLand runs for the human too)', async () => {
    const { apply } = await import('../../src/engine/commands');
    const { w, s } = turn1();
    const hero = s.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
    const t = structuredClone(s);
    Object.assign(t.armies[hero]!, { x: 86, y: 8, mp: 20, group: 0 });
    const r = apply(t, { type: 'move', armies: [hero], to: { x: 84, y: 7 } }, w);
    // the step onto water (85,7) commits, the stack boards there, its MP is spent and the
    // move stops (result 2 -> stoppedShort, orders kept for next turn)
    expect(r.events[0]).toMatchObject({ type: 'moved', path: [{ x: 85, y: 7 }] });
    expect(r.state.armies[hero]!.status & ARMY_EMBARKED_BIT).toBe(ARMY_EMBARKED_BIT);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([85, 7]);
  });
});
