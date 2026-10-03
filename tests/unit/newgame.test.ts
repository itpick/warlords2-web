import { describe, expect, test } from 'vitest';
import { erythea, turn1, TEST_SEED } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import { armiesAt } from '../../src/engine/armies';
import { fogBit } from '../../src/engine/fog';
import { pickHeroName } from '../../src/engine/heroes';
import { HERO, SCOUTS } from '../../src/data/units';
import { dice } from '../../src/engine/rng';
import { applySetup } from '../../src/engine/setup';

const MIREA = 1;

describe('newGame (Erythea, Sirians, Beginner)', () => {
  const { w, setup } = erythea();
  const g = newGame(w, setup, TEST_SEED), s = g.state;

  test('turn 1, Sirians first, the banner then the free hero offer', () => {
    expect([s.turn, s.current]).toEqual([1, 0]);
    expect(g.events[0]).toEqual({ type: 'turnBegins', player: 0, turn: 1 });
    expect(g.events[1]).toMatchObject({ type: 'heroOffer', offer: { player: 0, city: MIREA, cost: 0, initial: true } });
    expect(s.pending?.initial).toBe(true);
  });
  test('the offered name is one of the first 8 Sirian names (turn 1 caps the pick at 8)', () => {
    expect(w.heroNames[0]!.slice(0, 8).map(h => h.name)).toContain(s.pending!.name);
  });
  test('treasury 234 = 200 + Mirea income 38 - Heavy Cav. upkeep 8/2 (original turn-1 shot)', () => {
    expect(s.players[0]!.gold).toBe(234);
    expect(s.players.slice(1).map(p => p.gold)).toEqual([75, 150, 45, 125, 95, 35, 80]);
  });
  test('Mirea: Sirian capital, slots Heavy Inf., Heavy Cav., Catapults (Navy stripped, sorted by price)', () => {
    const m = s.cities[MIREA]!;
    expect([m.name, m.owner, m.x, m.y]).toEqual(['Mirea', 0, 86, 8]);
    expect(m.slots.filter(t => t >= 0)).toEqual([1, 4, 10]);
    expect(m.production).toBe(-1);
  });
  test('slot stats start from the unit table (jitter aside)', () => {
    const m = s.cities[MIREA]!;
    // Heavy Inf. base: strength 3, turns 2, cost 5, move 8; jitter moves each by a small step at most
    expect(Math.abs(m.slotStrength[0]! - 3)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.slotTurns[0]! - 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(m.slotMove[0]! - 8)).toBeLessThanOrEqual(4);
  });
  test('one starting unit per capital: Sirians Heavy Cav. with its full 16 moves after the turn-1 reset', () => {
    const at = armiesAt(s, 86, 8).map(i => s.armies[i]!);
    expect(at).toHaveLength(1);
    expect([at[0]!.types[0], at[0]!.owner, at[0]!.mp]).toEqual([4, 0, 16]);
  });
  test('the other capitals get the remake\'s picks (docs/RE_starting_armies.md; Starfire differs from the original)', () => {
    const caps: [number, number, number][] = [[48, 121, 22], [42, 86, 9], [14, 137, 7], [103, 64, 26], [41, 48, 4], [85, 70, 4], [18, 20, 24]];
    for (const [x, y, t] of caps) expect(s.armies[armiesAt(s, x, y)[0]!]!.types[0]).toBe(t);
  });
  test('72 neutral garrisons of Scouts, fortified', () => {
    const neutral = s.armies.filter(a => a.owner === 0x0f);
    expect(neutral).toHaveLength(72);
    expect(neutral.every(a => a.types[0] === SCOUTS && a.fortify === 3)).toBe(true);
  });
  test('fog: without Hidden Map every tile is known (68k CODE_067 FUN_00002ab4 fills 0xFF)', () => {
    expect(fogBit(s.fogExplored, 0, 0, 0)).toBe(true);
    expect(fogBit(s.fogVisible, 3, 111, 155)).toBe(true);
  });
  test('fog with Hidden Map: turn-start sight is 6x6 around each own army ([-2,+3])', () => {
    const h = newGame(w, { ...setup, options: { ...setup.options, hiddenMap: true } }, TEST_SEED).state;
    expect(fogBit(h.fogVisible, 0, 86 + 3, 8 + 3)).toBe(true);
    expect(fogBit(h.fogVisible, 0, 86 + 4, 8)).toBe(false);
    expect(fogBit(h.fogVisible, 0, 84, 6)).toBe(true);
  });
  test('the same seed gives the same game; Random() was used', () => {
    const again = newGame(w, setup, TEST_SEED).state;
    expect(again).toEqual(s);
    expect(s.rngCalls).toBeGreaterThan(80);   // ruins/items, slot jitter, notoriety, hero name
  });
});

describe('turn-1 decisions', () => {
  test('hiring the free hero: at Mirea, no cost, 14 moves; AI heroes at the 7 AI capitals', () => {
    const { w, setup } = erythea();
    const g = newGame(w, setup, TEST_SEED);
    const calls = g.state.rngCalls;
    const r = apply(g.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w);
    const s = r.state, hero = s.armies.find(a => a.owner === 0 && a.types[0] === HERO)!;
    expect([hero.x, hero.y, hero.name, hero.mp, hero.strength[0]]).toEqual([86, 8, 'Sir Gregor', 14, 5]);
    expect(s.players[0]!.gold).toBe(234);
    expect(s.pending).toBe(null);
    expect(s.armies.filter(a => a.owner >= 1 && a.owner <= 7 && a.types[0] === HERO)).toHaveLength(7);
    expect(s.rngCalls - calls).toBe(7);    // AIGiveInitialHero: one Dice(1,8) name pick per AI side (FUN_1003302c)
    expect(r.events.map(e => e.type)).toEqual(['heroHired', 'cityProduction']);
    expect(r.events[1]).toEqual({ type: 'cityProduction', city: MIREA });
  });
  test('setProduction costs nothing and starts the countdown at the slot turns', () => {
    const { w, s } = turn1();
    const m = s.cities[MIREA]!;
    const r = apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state.cities[MIREA]!;
    expect([r.production, r.progress]).toEqual([1, m.slotTurns[0]]);
    expect(apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state.players[0]!.gold).toBe(234);
    expect(apply(s, { type: 'setProduction', city: MIREA, unitType: -1 }, w).state.cities[MIREA]!.production).toBe(-1);
  });
  test('answering without a pending offer throws', () => {
    const { w, s } = turn1();
    expect(() => apply(s, { type: 'answerHero', hire: true, name: 'x', female: false }, w)).toThrow(/no pending/);
  });
});

describe('where the web follows the original over the remake', () => {
  const { w, setup } = erythea();
  test('fight order is the scenario table at SCN+0x60B (gs+0x60C), not 0..28: Scouts fight first, Navy last', () => {
    const s = newGame(w, setup, TEST_SEED).state;
    expect(s.fightOrder).toHaveLength(9 * 29);
    expect(s.fightOrder.slice(0, 6)).toEqual([8, 3, 1, 6, 12, 28]);
    expect(s.fightOrder[SCOUTS]).toBe(0);
  });
  test('the hero offer name is one Dice(1,8) roll (PPC FUN_1003302c), not Random()%20 then Random()%count', () => {
    const s = structuredClone(newGame(w, setup, TEST_SEED).state);
    const calls = s.rngCalls;
    const pick = pickHeroName(s, w, 0);
    expect(s.rngCalls - calls).toBe(1);
    expect(w.heroNames[0]!.slice(0, 8)).toContainEqual(pick);
  });
  test('the starting unit pays its slot upkeep (cost / 2); garrisons pay none', () => {
    const s = newGame(w, setup, TEST_SEED).state;
    const cav = s.armies[armiesAt(s, 86, 8)[0]!]!;
    expect(cav.upkeep[0]).toBe(Math.trunc(s.cities[MIREA]!.slotCost[1]! / 2));
    expect(s.armies.filter(a => a.owner === 0x0f).every(a => a.upkeep[0] === 0)).toBe(true);
  });
});

describe('the overview hill pool (PPC FUN_10063af8, scenario load before Begin Game)', () => {
  const { w, setup } = erythea();
  test('the first 256 Random() calls are the pool: 256 x Dice(1,3,1), before the turn-order swaps', () => {
    const q = { ...setup, options: { ...setup.options, randomTurns: true } };
    const s = newGame(w, q, TEST_SEED).state;
    const r = { rng: TEST_SEED, rngCalls: 0 };
    const pool = Array.from({ length: 256 }, () => dice(r, 1, 3, 1));
    expect(r.rngCalls).toBe(256);
    expect(s.hillPool).toEqual(pool);
    expect(pool.every(v => v >= 2 && v <= 4)).toBe(true);
    // FUN_1003c838's 20 swaps continue from call 257
    const order = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let k = 0; k < 20; k++) {
      const a = dice(r, 1, 8, -1), b = dice(r, 1, 8, -1);
      const t = order[b]!; order[b] = order[a]!; order[a] = t;
    }
    expect(s.order).toEqual(order);
  });
});

describe('structure, not seed coincidence', () => {
  const { w, setup } = erythea();
  const HEAVY_CAV = 4, CAV_SLOT = 1;
  const check = (seed: number) => {
    const s = newGame(w, setup, seed).state, m = s.cities[MIREA]!;
    const cav = s.armies[armiesAt(s, 86, 8)[0]!]!;
    expect(m.slots[CAV_SLOT]).toBe(HEAVY_CAV);
    // turn-1 reset of a 0-move starting unit = its base moves = the slot's jittered moves
    expect([cav.types[0], cav.baseMove[0], cav.mp]).toEqual([HEAVY_CAV, m.slotMove[CAV_SLOT], m.slotMove[CAV_SLOT]]);
    expect(cav.strength[0]).toBe(m.slotStrength[CAV_SLOT]);
    // gold = SCN gold + Mirea's income - the unit's upkeep (slot cost / 2, toward zero)
    expect(s.players[0]!.gold).toBe(200 + m.income - Math.trunc(m.slotCost[CAV_SLOT]! / 2));
    return { s, m };
  };
  test('seed 1 (Heavy Cav. slot not jittered): regression pins', () => {
    const { s, m } = check(TEST_SEED);
    expect(m.income).toBe(38);
    // 1370 calls: the 256-roll overview hill pool comes first (PPC FUN_10063af8, scenario load),
    // so every later roll moved; was 1123 (+247, not +256: how many rolls follow depends on the
    // values drawn)
    expect(s.rngCalls).toBe(1370);
    expect([m.slotStrength, m.slotTurns, m.slotMove, m.slotCost]).toEqual([[3, 4, 2, 0], [2, 3, 4, 0], [6, 16, 16, 0], [5, 8, 20, 0]]);
  });
  // seed 69 (was 14 before the hill pool moved the stream): cost and moves both jittered
  test('seed 69: the Heavy Cav. slot is jittered (cost 6, moves 18) and the unit and the gold follow it', () => {
    const { s, m } = check(69);
    expect([m.slotCost[CAV_SLOT], m.slotMove[CAV_SLOT]]).toEqual([6, 18]);
    expect(s.players[0]!.gold).toBe(235);
    expect(s.armies[armiesAt(s, 86, 8)[0]!]!.mp).toBe(18);
  });
  test('Quick Start: one pass from the last city to the first (PPC FUN_1002cbbc), each with its Dice(1,4) count', () => {
    const q = { ...setup, options: { ...setup.options, quickStart: true } };
    const s = newGame(w, q, TEST_SEED).state;
    const cityOf = (a: { x: number; y: number }) => s.cities.findIndex((c, i) => i < s.cityCount && c.x === a.x && c.y === a.y);
    const idx = s.armies.filter(a => a.types[0] !== 0x1c).map(cityOf);
    expect(idx[0]).toBe(s.cityCount - 1);                                  // the last city first
    expect(idx.every((v, i) => i === 0 || v < idx[i - 1]!)).toBe(true);     // strictly descending
    expect(s.armies.slice(0, 6).map(a => a.types.filter(t => t !== 0xff).length)).toEqual([3, 4, 2, 4, 1, 3]);
    expect(s.rngCalls).toBe(1515);   // 256 of them the overview hill pool (was 1277 before it)
  });
});

describe('the start side (PPC FUN_1003d4dc, main.c BeginNewGame): the first living side in the order', () => {
  const { w, setup } = erythea();
  test('human = side 3: sides 0-2 play their turn 1 first, then the human\'s banner and free hero', () => {
    const q = applySetup(setup, { type: 'setupSide', side: 3 });
    const g = newGame(w, q, TEST_SEED), s = g.state;
    expect(g.events.map(e => e.type)).toEqual(['aiTurn', 'aiTurn', 'aiTurn', 'turnBegins', 'heroOffer']);
    expect(g.events.slice(0, 3)).toEqual([0, 1, 2].map(player => ({ type: 'aiTurn', player })));
    expect(g.events[3]).toEqual({ type: 'turnBegins', player: 3, turn: 1 });
    expect(g.events[4]).toMatchObject({ type: 'heroOffer', offer: { player: 3, cost: 0, initial: true } });
    expect([s.turn, s.current, s.orderIndex]).toEqual([1, 3, 4]);
    // the human's turn-1 production windows follow the hire
    const r = apply(s, { type: 'answerHero', hire: true, name: 'X', female: false }, w);
    expect(r.events.map(e => e.type)).toEqual(['heroHired', 'cityProduction']);
    expect(s.cities[(r.events[1] as { city: number }).city]!.owner).toBe(3);
    // End Turn plays sides 4-7, then the round boundary and turn 2 from side 0 up to the human
    const t = apply(r.state, { type: 'endTurn' }, w);
    expect(t.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player)).toEqual([4, 5, 6, 7, 0, 1, 2]);
    expect([t.state.turn, t.state.current]).toEqual([2, 3]);
  });
  test('with Random Turns the start follows the shuffled order', () => {
    // a seed whose shuffled order does not put the human (side 0) first
    let seed = 1, g = newGame(w, { ...setup, options: { ...setup.options, randomTurns: true } }, seed);
    while (g.state.order[0] === 0) g = newGame(w, { ...setup, options: { ...setup.options, randomTurns: true } }, ++seed);
    const s = g.state, k = s.order.indexOf(0);
    const ai = g.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player);
    expect(ai).toEqual(s.order.slice(0, k).filter(p => s.players[p]!.alive));
    expect(g.events[ai.length]).toEqual({ type: 'turnBegins', player: 0, turn: 1 });
    expect([s.current, s.orderIndex]).toEqual([0, k + 1]);
  });
});
