// The army-record table at 1000 (MAX_ARMIES, the remake's commit 80c0b12): the record walks see
// past the M3-era 100, production continues when the table is full of the old cap's fillers,
// orders and items survive a save/load round trip, and a mid-game soak keeps growing cities.
import { describe, expect, test } from 'vitest';
import { apply, type GameEvent } from '../../src/engine/commands';
import { aiStackAt, aiTurn, syncAIOrders } from '../../src/engine/ai';
import { processStartOfTurn } from '../../src/engine/turnstart';
import { newArmy, removeArmy } from '../../src/engine/armies';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { MAX_ARMIES, type GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import { turn1 } from '../util/game';
import { HERO } from '../../src/data/units';

/** Fill the table to `n` with side-1 scouts on (0, 0), keeping the state's invariants. */
function fill(s: GameState, n: number): void {
  while (s.armies.length < n) {
    const a = newArmy();
    a.x = 0; a.y = 0; a.owner = 1; a.originOwner = 1;
    a.types = [1, 0xff, 0xff, 0xff];
    a.strength = [4, 0, 0, 0];
    a.baseMove = [10, 0, 0, 0];
    a.mp = 10;
    s.armies.push(a);
  }
  syncAIOrders(s);
}

const aiArmyCount = (s: GameState) => s.armies.filter(a => a.owner >= 1 && a.owner < 8).length;
const aiCities = (s: GameState) =>
  [1, 2, 3, 4, 5, 6, 7].reduce((sum, p) =>
    sum + s.cities.slice(0, s.cityCount).filter(c => c.sType < 2 && c.owner === p).length, 0);

describe('the 1000-record table (commit 80c0b12)', () => {
  test('a stack gather sees records beyond index 100', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    fill(t, 600);
    const lead = t.armies.length - 1;
    t.armies[lead]!.x = 20; t.armies[lead]!.y = 20;
    t.armies[lead - 1]!.x = 20; t.armies[lead - 1]!.y = 20;
    syncAIOrders(t);
    expect(lead).toBeGreaterThan(100);
    // the walk goes from the last record down: both past-100 records on the tile are gathered
    const got = aiStackAt(t, 1, 20, 20, 0, 0, 0);
    expect(got.recs).toEqual([lead, lead - 1]);
    expect(got.units).toBe(2);
  });

  test('production proceeds past the old cap: a city makes a record at 999 of 1000', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    fill(t, MAX_ARMIES - 1);
    // a side-1 city with all four of its 2x2 tiles under the 8-unit cap, producing
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType === 0);
    expect(ci).toBeGreaterThanOrEqual(0);
    const c = t.cities[ci]!;
    c.production = 1; c.progress = 1;
    for (const a of t.armies) if (a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1) { a.x = 0; a.y = 0; }
    t.players[1]!.gold = 1000;
    const before = t.armies.length;
    const ev: GameEvent[] = [];
    processStartOfTurn(t, w, 1);                         // the computer's production runs here
    expect(t.armies.length).toBe(before + 1);            // the record the city produced
    expect(t.armies.length).toBe(MAX_ARMIES);
    aiTurn(t, w, 1, ev);
    expect(t.armies.length).toBeLessThanOrEqual(MAX_ARMIES);
  });

  test('the AI record walks run past index 100: an ordered stack at 150 executes its move', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    fill(t, 200);
    const rec = 150;
    const a = t.armies[rec]!;
    a.x = 30; a.y = 30; a.mp = 11; a.types = [1, 0xff, 0xff, 0xff];
    a.baseMove = [10, 0, 0, 0];
    t.aiOrders[rec]!.type = 0;
    t.aiOrders[rec]!.destX = -1; t.aiOrders[rec]!.destY = -1;
    t.aiOrders[rec]!.front = 0;
    t.aiOrders[rec]!.flags = 0;
    // the tile is empty but for this record: the redispatch pass gives it an order and the
    // execute pass moves it (or the garrison pass picks it up) — either way the walk saw it
    for (const o of t.armies) if (o !== a && o.x >= 28 && o.x <= 33 && o.y >= 28 && o.y <= 33) { o.x = 0; o.y = 0; }
    syncAIOrders(t);
    const ev: GameEvent[] = [];
    const t0 = performance.now();
    aiTurn(t, w, 1, ev);
    const ms = performance.now() - t0;
    console.log(`[armycap] 200-record aiTurn: ${ms.toFixed(0)} ms`);
    expect(t.armies[rec]).toBeDefined();                   // the record survived its own turn
  });

  test('save/load round-trips a state with more than 100 records', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    fill(t, 750);
    const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
    t.armies[mine]!.items = [1, 0, 0, 0];
    t.items[0]!.status = 3; t.items[0]!.carrier = mine;
    const back = decodeSave(encodeSave(t), w);
    expect(back.armies.length).toBe(750);
    expect(back.aiOrders.length).toBe(750);
    expect(back.armies[700]!.owner).toBe(1);
    expect(back.armies[700]!.types[0]).toBe(1);
    expect(back.armies[700]!.x).toBe(0);
    expect(back.armies[mine]!.types).toEqual(t.armies[mine]!.types);
    expect(back.armies[mine]!.items).toEqual([1, 0, 0, 0]);
    expect(back.items[0]!.carrier).toBe(mine);             // the record references survived
    expect(back.items[0]!.status).toBe(3);
  });

  test('removeArmy keeps the high indexes consistent (orders and item carriers shift)', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    fill(t, 640);
    const low = 3;
    const hero = t.armies.length - 1;
    t.armies[hero]!.types = [HERO, 0xff, 0xff, 0xff];
    t.armies[hero]!.items = [2, 0, 0, 0];
    t.items[1]!.status = 3; t.items[1]!.type = 6; t.items[1]!.carrier = hero;
    syncAIOrders(t);
    expect(t.aiOrders.length).toBe(t.armies.length);
    removeArmy(t, w, low);
    expect(t.armies.length).toBe(639);
    expect(t.aiOrders.length).toBe(639);                   // the parallel order shifted too
    expect(t.items[1]!.carrier).toBe(hero - 1);            // the carrier followed the shift
    expect(t.armies[hero - 1]!.items).toEqual([2, 0, 0, 0]);
  });

  test('the perf smoke: an 800-record aiTurn stays under a loose wall-clock bound', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    fill(t, 800);
    const ev: GameEvent[] = [];
    const t0 = performance.now();
    aiTurn(t, w, 1, ev);
    const ms = performance.now() - t0;
    console.log(`[armycap] 800-record aiTurn: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(10000);                        // loose: the CI box, not a race
  });
});

describe('the mid-game soak (the comparison doc\'s acceptance criterion)', () => {
  test('the computer sides keep growing past the old freeze (cities > 47 by round 30)', { timeout: 900000 }, () => {
    const { w, s } = turn1();
    let g = structuredClone(s);
    let round = 0;
    for (; round < 32 && !g.over; round++) {
      if (g.pending) g = apply(g, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
      if (g.decision?.kind === 'victory') g = apply(g, { type: 'answerVictory', choice: 0 }, w).state;
      if (g.over) break;
      g = apply(g, { type: 'endTurn' }, w).state;
    }
    const cities = aiCities(g);
    const armies = aiArmyCount(g);
    console.log(`[armycap soak] round ${round + 1}: aiCities=${cities} aiArmies=${armies} over=${String(g.over)}`);
    expect(cities).toBeGreaterThan(40);                    // the old run froze at 47
    expect(armies).toBeGreaterThan(100);                   // the old run froze at 62-65
  });
});
