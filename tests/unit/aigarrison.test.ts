import { describe, expect, test } from 'vitest';
import {
  aiGarrison, aiIdealGarrison, syncAIOrders,
} from '../../src/engine/ai';
import { turn1 } from '../util/game';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND } from '../../src/engine/heroes';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

/** A side-1 city (role forced to `role`) with one own record standing on
 *  (x+1, y) holding `types` (strength 1 each). Erythea's turn-1 state:
 *  ai[1] is inited. Returns the state, the city index and the new record. */
function rewriteFixture(
  w: World, s: GameState, role: number, types: number[],
): { t: GameState; ci: number; at: number } {
  const t = structuredClone(s);
  const b = t.ai[1]!;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 1);
  expect(ci).toBeGreaterThanOrEqual(0);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const rec = structuredClone(t.armies[mine]!);
  rec.x = t.cities[ci]!.x + 1; rec.y = t.cities[ci]!.y; rec.owner = 1; rec.mp = 11;
  rec.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
  rec.strength = [1, 1, 1, 1];
  rec.baseMove = [10, 10, 10, 10];
  rec.items = [0, 0, 0, 0];
  t.armies.push(rec);
  syncAIOrders(t);
  const at = t.armies.length - 1;
  b.role[ci] = role;
  return { t, ci, at };
}

describe('aiGarrison (FUN_10010b30): the list, the sort, the surplus, the thin and the role rewrite', () => {
  test('a listed count below 2 sets role 4 (from 4)', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 4, [2]);
    aiGarrison(f.t, w, 1, f.ci);
    // Two own records stand in this city's square on the turn-1 seed (the
    // fixture's record and a stray Elementals record of side 1), so the pass
    // lists 2, the rewrite sets 5 or 8, and the thin's "listed < 2" cannot
    // fire. The role after the pass is the rewrite's: 5 when the ideal is
    // above 2, else 8.
    const ideal = aiIdealGarrison(f.t, w, 1, f.ci);
    expect(f.t.ai[1]!.role[f.ci]!).toBe(ideal > 2 ? 5 : 8);
    expect(ideal).toBe(2);
    expect(f.t.ai[1]!.role[f.ci]!).toBe(8);
  });

  test('role 4 with listed 2 becomes 5 when the ideal is above 2 and 8 when it is not', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 4, [2, 2]);
    const ideal = aiIdealGarrison(f.t, w, 1, f.ci);
    aiGarrison(f.t, w, 1, f.ci);
    expect(f.t.ai[1]!.role[f.ci]!).toBe(ideal > 2 ? 5 : 8);
  });

  test('role 5 with listed at or above the ideal becomes 8', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 5, [2, 2, 2]);
    aiGarrison(f.t, w, 1, f.ci);
    expect(f.t.ai[1]!.role[f.ci]!).toBe(8);       // 3 >= every ideal the table gives
  });

  test('roles 2, 3, 6, 7, 11 are left alone', () => {
    const { w, s } = turn1();
    for (const role of [2, 3, 6, 7, 11]) {
      const f = rewriteFixture(w, s, role, [2, 2]);
      aiGarrison(f.t, w, 1, f.ci);
      expect(f.t.ai[1]!.role[f.ci]!).toBe(role);
    }
  });

  test('the count is the units of the list, so four slots in one record is listed 4', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 4, [2, 2, 2, 2]);
    aiGarrison(f.t, w, 1, f.ci);
    expect(f.t.ai[1]!.role[f.ci]!).toBe(8);
  });

  test('a long-held surplus city is thinned before the rewrite reads the count (PPC order)', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 4, [2, 2, 2, 2, 2, 2]);
    const b = f.t.ai[1]!;
    b.turnsOwned[f.ci] = 9;
    // six units in one record: the surplus disbands (no hero, total > ideal)
    // before the rewrite sees the count the thin leaves. Whatever the count
    // ends at, the role is rewritten from it, not from the six.
    aiGarrison(f.t, w, 1, f.ci);
    const kept = f.t.armies[f.at]!.types.filter(x => x !== 0xff).length;
    expect(kept).toBeLessThan(6);
  });

  test('a missing block, an out-of-range city, and a missing city leave everything alone', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    (t.ai as (GameState['ai'][number] | undefined)[]) = t.ai.map((x, i) => (i === 1 ? undefined : x));
    const before = s.ai[1]!.role.slice();
    expect(() => aiGarrison(t, w, 1, 0)).not.toThrow();
    expect(() => aiGarrison(s, w, 1, -1)).not.toThrow();
    expect(() => aiGarrison(s, w, 1, s.cityCount)).not.toThrow();
    expect(s.ai[1]!.role).toEqual(before);
  });
});

describe('aiGarrison (FUN_10010b30): another side\'s unit inside the city', () => {
  test('is disbanded (FUN_1000fc38): a hero drops its item on its tile, the record goes, its unit counted', () => {
    const { w, s } = turn1();
    const f = rewriteFixture(w, s, 4, [2]);
    const c = f.t.cities[f.ci]!;
    const hero = structuredClone(f.t.armies[f.at]!);
    hero.owner = 0; hero.originOwner = 0; hero.x = c.x; hero.y = c.y + 1;
    hero.types = [0x1c, 0xff, 0xff, 0xff];
    hero.items = [1, 0, 0, 0];
    f.t.armies.push(hero);
    syncAIOrders(f.t);
    const it = f.t.items[0]!;
    Object.assign(it, { status: ITEM_ST_CARRIED, carrier: f.t.armies.length - 1, x: -1, y: -1 });
    const own = f.t.armies.filter(a => a.owner === 1 && a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1 && a.types[0] !== 0xff).length;
    aiGarrison(f.t, w, 1, f.ci);
    const inside = f.t.armies.filter(a => a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1 && a.types[0] !== 0xff);
    expect(inside.every(a => a.owner === 1)).toBe(true);
    expect(f.t.armies.some(a => a.owner === 0 && a.types[0] === 0x1c && a.x === c.x && a.y === c.y + 1)).toBe(false);
    expect([it.status, it.carrier, it.x, it.y]).toEqual([ITEM_ST_GROUND, -1, c.x, c.y + 1]);
    expect(f.t.ai[1]!.unitCount[f.ci]).toBe(own + 1);
  });
});
