import { describe, expect, test } from 'vitest';
import { erythea, turn1, TEST_SEED, turnEvents } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import { armiesAt } from '../../src/engine/armies';
import { fogBit } from '../../src/engine/fog';
import { pickHeroName } from '../../src/engine/heroes';
import { HERO, SCOUTS } from '../../src/data/units';
import { applySetup } from '../../src/engine/setup';

const MIREA = 1;

describe('newGame (Erythea, Sirians, Beginner)', () => {
  const { w, setup } = erythea();
  const g = newGame(w, setup, TEST_SEED), s = g.state;

  test('turn 1, Sirians first, the banner then the free hero offer', () => {
    expect([s.turn, s.current]).toEqual([1, 0]);
    expect(g.events[0]).toEqual({ type: 'turnBegins', player: 0, turn: 1 });
    // the offer's hero tune (FUN_10065d24 phase 0: FUN_10092484(4), no roll) goes before it
    expect(g.events[1]).toEqual({ type: 'music', state: 4, tune: 1011 });
    expect(g.events[2]).toMatchObject({ type: 'heroOffer', offer: { player: 0, city: MIREA, cost: 0, initial: true } });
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
  test('the other capitals: the best of the city\'s own (jittered) slots, FUN_1001e794 set 3 (Starfire: Pegasi; the SCN\'s stats picked Heavy Cav.)', () => {
    const caps: [number, number, number][] = [[48, 121, 22], [42, 86, 9], [14, 137, 7], [103, 64, 26], [41, 48, 4], [85, 70, 8], [18, 20, 24]];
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
  test('hiring the free hero: at Mirea, no cost, 14 moves; no computer hero yet', () => {
    const { w, setup } = erythea();
    const g = newGame(w, setup, TEST_SEED);
    const calls = g.state.rngCalls;
    const r = apply(g.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w);
    const s = r.state, hero = s.armies.find(a => a.owner === 0 && a.types[0] === HERO)!;
    expect([hero.x, hero.y, hero.name, hero.mp, hero.strength[0]]).toEqual([86, 8, 'Sir Gregor', 14, 5]);
    expect(s.players[0]!.gold).toBe(234);
    expect(s.pending).toBe(null);
    expect(s.armies.filter(a => a.owner >= 1 && a.owner <= 7 && a.types[0] === HERO)).toHaveLength(0);
    expect(s.rngCalls - calls).toBe(0);    // the computer heroes come on their own turn 1 (Task 1)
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
    // 1210 calls: the vbegin helmet die (Dice(1,30,10)) and the 24 personality dice of Begin
    // Game's computer blocks come first (no overview hill pool: Erythea has its PICT 10001); was
    // 1434 with the pool and without the blocks, 1370 before the helmet (Task 2), 1362 before the
    // zones' 72 Dice(1,10,-1) (PPC FUN_1001db60). How many rolls follow depends on the values drawn.
    expect(s.rngCalls).toBe(1210);
    expect([m.slotStrength, m.slotTurns, m.slotMove, m.slotCost]).toEqual([[3, 4, 2, 0], [2, 3, 4, 0], [8, 16, 16, 0], [6, 8, 16, 0]]);
  });
  // seed 7 (69 before the Begin Game blocks and the PICT overview moved the stream, 14 before the
  // hill pool): cost and moves both jittered
  test('seed 7: the Heavy Cav. slot is jittered (cost 6, moves 18) and the unit and the gold follow it', () => {
    const { s, m } = check(7);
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
    expect(s.armies.slice(0, 6).map(a => a.types.filter(t => t !== 0xff).length)).toEqual([1, 2, 2, 1, 4, 4]);
    // helmet die + 24 personality dice + 72 zone dice (1578 with the 256-roll pool and without
    // the blocks, 1515 before the helmet, 1506 before the zones)
    expect(s.rngCalls).toBe(1362);
  });
});

describe('the start side (PPC FUN_1003d4dc, main.c BeginNewGame): the first living side in the order', () => {
  const { w, setup } = erythea();
  test('human = side 3: sides 0-2 play their turn 1 first, then the human\'s banner and free hero', () => {
    const q = applySetup(setup, { type: 'setupSide', side: 3 });
    const g = newGame(w, q, TEST_SEED), s = g.state;
    const ge = turnEvents(g.events);
    expect(ge.map(e => e.type)).toEqual(['aiTurn', 'aiTurn', 'aiTurn', 'turnBegins', 'heroOffer']);
    // the computer turns' tune first (one pick for the three), then the offer's hero tune
    expect(g.events.filter(e => e.type === 'music').map(e => (e as { state: number }).state)).toEqual([2, 4]);
    expect(ge.slice(0, 3)).toEqual([0, 1, 2].map(player => ({ type: 'aiTurn', player })));
    expect(ge[3]).toEqual({ type: 'turnBegins', player: 3, turn: 1 });
    expect(ge[4]).toMatchObject({ type: 'heroOffer', offer: { player: 3, cost: 0, initial: true } });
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
    expect(turnEvents(g.events)[ai.length]).toEqual({ type: 'turnBegins', player: 0, turn: 1 });
    expect([s.current, s.orderIndex]).toEqual([0, k + 1]);
  });
});
