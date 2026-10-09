// The computer's fronts against the PPC (FUN_1001fcc0 classes, FUN_1001bbf0 / FUN_1001f5e8 the
// city after a raze): what main.c had differently.
import { describe, expect, test } from 'vitest';
import { aiClassifyCities, aiRaze } from '../../src/engine/aiFront';
import { initAIBlock, syncAIOrders, aiStep0, aiStep7, aiTypeFlag } from '../../src/engine/ai';
import type { GameEvent } from '../../src/engine/commands';
import { turn1, addRecord } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

function ready(w: World, s: GameState, p: number): GameState {
  const t = structuredClone(s);
  t.players[p]!.human = false;
  initAIBlock(t, p);
  syncAIOrders(t);
  aiStep0(t, w, p);
  aiStep7(t, w, p);
  return t;
}

describe('AIClassifyCities (PPC FUN_1001fcc0)', () => {
  test('class B reads the city\'s own slot moves (+0x1626 + slot), not the army set\'s', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const b = t.ai[1]!;
    b.frontCount = 4;
    for (let f = 0; f < 3; f++) Object.assign(b.fronts[f]!, { active: 1, staging: -1 });   // three fronts: class B runs
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
    const slow = w.units.findIndex((u, i) => i < 28 && i !== 0x1c && (u.stats[3]! & 0xff) < 12 && aiTypeFlag(w, i, 0) === 0 && aiTypeFlag(w, i, 5) !== 1);
    expect(slow).toBeGreaterThanOrEqual(0);
    const c = t.cities[ci]!;
    b.role[ci] = 8;
    c.slots = [slow, -1, -1, -1];
    c.slotStrength = [9, 0, 0, 0]; c.slotMove = [16, 0, 0, 0];
    aiClassifyCities(t, w, 1);
    const fast = b.clsBcnt;
    // the same slot with the army set's moves (blank city bytes fall back to them) is not fast
    // (the class-C pass may take the B bit back off with its budget, so the count is compared)
    c.slotStrength = [0, 0, 0, 0]; c.slotMove = [0, 0, 0, 0];
    aiClassifyCities(t, w, 1);
    expect(fast).toBe(b.clsBcnt + 1);
  });
});

describe('AIRaze (PPC FUN_1001bbf0 -> FUN_1001f5e8 -> FUN_1001f220(x, y, 1))', () => {
  test('the city to carry on to is never one of the side\'s own (main.c scored them +20 / 15 %)', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = t.cities.findIndex((x, i) => i < t.cityCount && x.owner === 0x0f && x.sType < 2);
    // every other city is the side's: only its own are left to carry on to
    for (let i = 0; i < t.cityCount; i++) if (t.cities[i]!.sType < 2) t.cities[i]!.owner = 1;
    const c = t.cities[ci]!;
    const weak = w.units.findIndex((u, i) => i < 28 && i !== 0x1c);
    const rec = addRecord(t, w, 1, c.x, c.y, [weak], [1]);
    t.armies[rec]!.mp = 30;
    syncAIOrders(t);
    const ev: GameEvent[] = [];
    const next = aiRaze(t, w, 1, ci, [rec], true, ev);     // forced: the own neighbours do not refuse it
    expect(ev).toEqual([{ type: 'razed', city: ci }]);
    expect(next).toBe(-1);
  });
});
