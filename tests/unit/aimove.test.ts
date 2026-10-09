import { describe, expect, test } from 'vitest';
import { aiMoveStack } from '../../src/engine/aiMove';
import { pathBuildStack, moversMinMP, PMODE_GROUND } from '../../src/engine/move';
import { apply } from '../../src/engine/commands';
import { syncAIOrders } from '../../src/engine/ai';
import { terrainAt } from '../../src/engine/terrain';
import { turn1, addRecord, END_TURN_T1_CALLS } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import type { GameEvent } from '../../src/engine/commands';

/** A Sirian stack of `n` Light Infantry standing on open ground next to a
 *  side-1 city at (cx, cy). Returns the state and the record indexes (the
 *  lead first). The tile is (cx+2, cy): inside the map, off any city square
 *  so the executor's city rule does not bite, on walkable ground. */
function stackFixture(
  w: World, s: GameState, n: number, x: number, y: number, mp: number,
): { t: GameState; recs: number[] } {
  const t = structuredClone(s);
  const recs: number[] = [];
  for (let k = 0; k < n; k++) recs.push(addRecord(t, w, 1, x, y, [2]));
  for (const r of recs) t.armies[r]!.mp = mp;
  syncAIOrders(t);
  return { t, recs };
}

/** A side-1 city on open ground, from the Erythea setup (turn 1). */
function ownCity(s: GameState): { ci: number; x: number; y: number } {
  const ci = s.cities.findIndex(c => c.owner === 1 && c.sType < 2);
  expect(ci).toBeGreaterThanOrEqual(0);
  return { ci, x: s.cities[ci]!.x, y: s.cities[ci]!.y };
}

describe('aiMoveStack (FUN_10018180 / FUN_10017cb4): the order-to-path translation', () => {
  test('a stack with no MP returns 0 and does not move', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 0);
    const before = f.t.armies[f.recs[0]!]!.x;
    const r = aiMoveStack(f.t, w, f.recs, c.x + 5, c.y, []);
    expect(r).toBe(0);
    expect(f.t.armies[f.recs[0]!]!.x).toBe(before);
  });

  test('walking as far as MP allows deducts exactly the cost of the steps', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 3);
    const lead = f.t.armies[f.recs[0]!]!;
    // The executor spends the MP to the last affordable step (two 1-cost
    // marsh steps, the third would cost 2) and the one-useful-MP tail
    // (FUN_10017618) may call the stack spent (2). Pin the spend.
    const r = aiMoveStack(f.t, w, f.recs, c.x + 12, c.y, []);
    expect(lead.mp).toBe(0);
    expect(lead.x).toBeGreaterThan(c.x + 2);
    expect([0, 2]).toContain(r);
  });

  test('the path is computed from the lead tile: a stack already on the target returns 4 and clears the AI dest', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 5);
    const o = f.t.aiOrders[f.recs[0]!]!;
    o.destX = c.x + 2; o.destY = c.y;
    const r = aiMoveStack(f.t, w, f.recs, c.x + 2, c.y, []);
    expect(r).toBe(4);
    expect(f.t.aiOrders[f.recs[0]!]!.destX).toBe(-1);
    expect(f.t.aiOrders[f.recs[0]!]!.destY).toBe(-1);
  });

  test('arrival on the target moves the whole stack there and returns 4', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 2, c.x + 2, c.y, 40);
    const r = aiMoveStack(f.t, w, f.recs, c.x + 2, c.y + 2, []);
    expect(r).toBe(4);
    for (const rec of f.recs) {
      expect(f.t.armies[rec]!.x).toBe(c.x + 2);
      expect(f.t.armies[rec]!.y).toBe(c.y + 2);
    }
  });

  test('no path at all returns 1 and moves nothing', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 9);
    // a ground stack cannot reach a mountain tile (cost 0 in the flag grid
    // blocks the search); the first one the search refuses is FUN_10017cb4's
    // no-path (1), and the pass moves nothing.
    const t = f.t;
    let mx = -1, my = -1;
    outer:
    for (let y = 0; y < 156; y++)
      for (let x = 0; x < 112; x++) {
        if (terrainAt(t, w, x, y) !== 6) continue;
        if (Math.abs(x - (c.x + 2)) + Math.abs(y - c.y) > 25) { mx = x; my = y; break outer; }
      }
    expect(mx).toBeGreaterThanOrEqual(0);
    const r = aiMoveStack(t, w, f.recs, mx, my, []);
    expect(r).toBe(1);
    expect(t.armies[f.recs[0]!]!.x).toBe(c.x + 2);
  });

  test('a foreign army one step along the path is fought (result 3: FUN_100180d0), with the battle engine and its event', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 9);
    addRecord(f.t, w, 0, c.x + 3, c.y, [2]);
    const ev: GameEvent[] = [];
    const calls = f.t.rngCalls;
    aiMoveStack(f.t, w, f.recs, c.x + 7, c.y, ev);
    const b = ev.find(e => e.type === 'battle');
    expect(b).toMatchObject({ type: 'battle', at: { x: c.x + 3, y: c.y }, attSide: 1, defSide: 0, city: -1 });
    expect(f.t.rngCalls).toBeGreaterThan(calls);         // the rounds roll
    const won = (b as { won: boolean }).won;
    // a win advances the survivors onto the tile (and the move goes on); a loss leaves no attacker
    if (won) expect(f.t.armies.some(a => a.owner === 1 && a.x >= c.x + 3 && a.y === c.y)).toBe(true);
    else expect(f.recs).toEqual([]);
  });

  test('a stack with no records returns 0; a bad destination returns 0', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 9);
    expect(aiMoveStack(f.t, w, [], c.x + 3, c.y, [])).toBe(0);
    expect(aiMoveStack(f.t, w, f.recs, -1, c.y, [])).toBe(0);
    expect(aiMoveStack(f.t, w, f.recs, 112, c.y, [])).toBe(0);
    expect(aiMoveStack(f.t, w, f.recs, c.x + 3, 156, [])).toBe(0);
  });

  test('the movers are the stack the path core builds: lead first, at most 8', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 3, c.x + 2, c.y, 9);
    const m = pathBuildStack(f.t, w, f.recs);
    expect(m.movers[0]).toBe(f.recs[0]);
    expect(m.movers.length).toBe(3);
    expect(m.mode).toBe(PMODE_GROUND);
    expect(moversMinMP(f.t, m)).toBe(9);
  });

  test('a full End Turn rolls nothing extra (the move itself rolls no dice)', () => {
    const { w, s } = turn1();
    const c = ownCity(s);
    const f = stackFixture(w, s, 1, c.x + 2, c.y, 3);
    const calls = f.t.rngCalls;
    aiMoveStack(f.t, w, f.recs, c.x + 5, c.y, []);
    expect(f.t.rngCalls).toBe(calls);
  });

  test('the human End Turn count is the computer turns\' ratchet', () => {
    const { w, s } = turn1();
    const r = apply(s, { type: 'endTurn' }, w);
    expect(r.state.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  });
});
