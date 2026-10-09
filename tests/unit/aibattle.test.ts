import { describe, expect, test } from 'vitest';
import { computerAttack, aiBattleMemory, breakTreaty } from '../../src/engine/attack';
import { aiBattleGather, aiFloodForStack, aiReach, aiWinEstimate } from '../../src/engine/aiBattle';
import { initAIBlock, syncAIOrders } from '../../src/engine/ai';
import { apply, type GameEvent } from '../../src/engine/commands';
import { terrainAt } from '../../src/engine/terrain';
import { turn1, addRecord } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

/** A neutral city and a walkable tile west of it, with a side-1 stack of `types` there. */
function besiege(w: World, s: GameState, types: number[], str?: number[]) {
  const t = structuredClone(s);
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 0x0f &&
    terrainAt(t, w, c.x - 1, c.y) !== 6 && terrainAt(t, w, c.x - 1, c.y) !== 2 && terrainAt(t, w, c.x - 1, c.y) !== 10 &&
    !t.armies.some(a => a.x === c.x - 1 && a.y === c.y));
  const c = t.cities[ci]!;
  const rec = addRecord(t, w, 1, c.x - 1, c.y, types, str);
  t.armies[rec]!.mp = 20;
  initAIBlock(t, 1);
  syncAIOrders(t);
  return { t, ci, rec, at: { x: c.x, y: c.y } };
}

describe('the computer\'s battle (FUN_10030490 through PathAttack)', () => {
  test('a strong stack takes a neutral city: the battle event, the city its own, no Victory question, the attackers on the city', () => {
    const { w, s } = turn1();
    const { t, ci, rec, at } = besiege(w, s, [4, 4, 4, 4], [9, 9, 9, 9]);
    const ev: GameEvent[] = [];
    const won = computerAttack(t, w, [rec], at, ev);
    expect(won).toBe(true);
    expect(t.cities[ci]!.owner).toBe(1);
    expect(t.decision).toBeNull();
    const b = ev.find(e => e.type === 'battle')!;
    expect(b).toMatchObject({ type: 'battle', at, city: ci, won: true, attSide: 1, defSide: 8 });
    expect((b as { lines: unknown[] }).lines[0]).toEqual({ dat: 756, name: t.players[1]!.name });   // "%s, you are victorious!"
    expect(t.cities[ci]!.attackedBy & 2).toBe(2);
    const a = t.armies.find(x => x.owner === 1 && x.types[0] === 4)!;
    expect([a.x, a.y]).toEqual([at.x, at.y]);
  });

  test('a lost battle says "you have lost" and leaves no attacker; the human\'s Victory path is untouched', () => {
    const { w, s } = turn1();
    const { t, rec, at } = besiege(w, s, [2], [1]);
    const ev: GameEvent[] = [];
    let won = true;
    for (let k = 0; k < 20 && won; k++) {      // a weak unit loses in nearly every seed
      const u = structuredClone(t); u.rng = 1000 + k;
      const e2: GameEvent[] = [];
      won = computerAttack(u, w, [rec], at, e2);
      if (!won) { ev.push(...e2); expect(u.armies.some(a => a.owner === 1 && a.x === at.x - 1 && a.y === at.y)).toBe(false); }
    }
    expect(won).toBe(false);
    expect((ev.find(e => e.type === 'battle') as { lines: unknown[] }).lines[0]).toEqual({ dat: 758, name: t.players[1]!.name });
  });

  test('a computer\'s battle at a city of a side below War breaks the treaty (Diplomacy on); the open field never does', () => {
    const { w, s } = turn1();
    const { t, ci, rec, at } = besiege(w, s, [4, 4, 4, 4], [9, 9, 9, 9]);
    t.options.diplomacy = true;
    t.cities[ci]!.owner = 2;
    t.diplomacy[1 * 8 + 2] = 0x01; t.diplomacy[2 * 8 + 1] = 0x01;    // Hostile
    const not = t.players[1]!.notoriety;
    computerAttack(t, w, [rec], at, []);
    expect(t.diplomacy[1 * 8 + 2]! & 3).toBe(2);
    expect(t.diplomacy[2 * 8 + 1]! & 3).toBe(2);
    expect(t.players[1]!.notoriety).toBeGreaterThanOrEqual(not + 11);   // Dice(1,15)+10 from Hostile
  });

  test('breakTreaty: Peace costs 1d100+100, both directions War', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.diplomacy[3 * 8 + 4] = 0; t.diplomacy[4 * 8 + 3] = 0;
    breakTreaty(t, 3, 4);
    expect(t.players[3]!.notoriety).toBeGreaterThanOrEqual(101);
    expect([t.diplomacy[3 * 8 + 4]! & 0x0f, t.diplomacy[4 * 8 + 3]! & 0x0f]).toEqual([0x0a, 0x0a]);
  });

  test('the defending computer remembers the attack (FUN_1000dc4c): heroes and units kept, battles, clean wins, city fights', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    initAIBlock(t, 2);
    aiBattleMemory(t, 2, 0, 1, 3, 3, true);
    aiBattleMemory(t, 2, 0, 0, 1, 2, false);
    const m = t.ai[2]!.battleMem;
    expect([m[0]![0], m[1]![0], m[2]![0], m[3]![0], m[4]![0], m[5]![0]]).toEqual([1, 4, 2, 1, 1, 1]);
    t.ai[5]!.inited = false;                           // (every block is set up at Begin Game)
    aiBattleMemory(t, 5, 0, 1, 1, 1, true);            // an uninited block remembers nothing
    expect(t.ai[5]!.battleMem.flat().every(v => v === 0)).toBe(true);
  });
});

describe('the win estimate (FUN_1001eff8) and the stack flood (FUN_100448e4)', () => {
  test('the estimate fights winSamples copies and changes nothing but the dice', () => {
    const { w, s } = turn1();
    const { t, rec, at } = besiege(w, s, [4, 4, 4, 4], [9, 9, 9, 9]);
    const before = JSON.stringify({ a: t.armies, c: t.cities });
    const calls = t.rngCalls;
    const e = aiWinEstimate(t, w, 1, [rec], at.x, at.y);
    expect(e).toBeGreaterThan(50);
    expect(e % 10).toBe(0);                            // 10 samples
    expect(JSON.stringify({ a: t.armies, c: t.cities })).toBe(before);
    expect(t.rngCalls).toBeGreaterThan(calls);
    expect(aiWinEstimate(t, w, 1, [], at.x, at.y)).toBe(0);
  });
  test('the gather: the whole stack attacks, everything not ours in the city 2x2 defends', () => {
    const { w, s } = turn1();
    const { t, rec, at } = besiege(w, s, [4, 4], [9, 9]);
    const b = aiBattleGather(t, w, 1, [rec], at.x, at.y);
    expect(b.att).toHaveLength(2);
    const inCity = t.armies.filter(a => a.owner !== 1 && a.x >= at.x && a.x <= at.x + 1 && a.y >= at.y && a.y <= at.y + 1)
      .reduce((n, a) => n + a.types.filter((u, k) => u !== 0xff && a.strength[k]! > 0).length, 0);
    expect(b.def).toHaveLength(inCity);
    expect(b.defOwner).toBe(0x0f);
  });
  test('the flood labels the stack\'s tile 0 and reaches the city next to it', () => {
    const { w, s } = turn1();
    const { t, ci, rec } = besiege(w, s, [2]);
    const f = aiFloodForStack(t, w, 1, [rec], 15);
    const a = t.armies[rec]!;
    expect(f[a.y * 112 + a.x]).toBe(0);
    const r = aiReach(t, f, ci);
    expect(r.ok).toBe(true);
    expect(r.cost).toBeLessThan(10);
  });
});

test('the human\'s battle feeds the defending computer\'s memory too', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === 0x1c);
  const h = t.armies[hero]!;
  addRecord(t, w, 1, h.x + 1, h.y, [2], [1]);
  const r = apply(t, { type: 'move', armies: [hero], to: { x: h.x + 1, y: h.y } }, w);
  expect(r.events.some(e => e.type === 'battle')).toBe(true);
  expect(r.state.ai[1]!.battleMem[2]![0]).toBe(1);
});

test('the battle units follow the records the dead leave (the medal reads the survivor, not its neighbour)', async () => {
  const { applyBattle, gatherBattle } = await import('../../src/engine/battle');
  const { w, s } = turn1();
  const t = structuredClone(s);
  const def = addRecord(t, w, 2, 10, 10, [2]);
  const att = addRecord(t, w, 1, 11, 10, [4]);
  const b = gatherBattle(t, w, att, { x: 10, y: 10 });
  expect(b.att[0]!.rec).toBe(att);
  b.def.forEach(u => { u.hp = -1; });
  const movers = applyBattle(t, w, b, [att]);
  expect(movers).toEqual([att - 1]);
  expect(b.att[0]!.rec).toBe(att - 1);
  expect(t.armies[b.att[0]!.rec]!.owner).toBe(1);
  expect(b.def[0]!.rec).toBe(-1);
});
