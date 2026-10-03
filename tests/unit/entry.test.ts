import { describe, expect, test } from 'vitest';
import { erythea, turn1 } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import { addAlliesToStack } from '../../src/engine/heroes';
import { processStartOfTurn } from '../../src/engine/turnstart';
import { HERO } from '../../src/data/units';
import { EMPTY } from '../../src/engine/armies';
import type { GameState } from '../../src/engine/state';

const heroesOf = (s: GameState, p: number) => s.armies.filter(a => a.owner === p && a.types[0] === HERO);
const MIREA = 1;

describe('computer sides get their free hero on their own turn 1 (PPC FUN_100651cc -> FUN_10032a24 -> FUN_10033548)', () => {
  test('the human\'s hire makes no computer hero and rolls nothing', () => {
    const { w, setup } = erythea();
    const g = newGame(w, setup, 1);
    const r = apply(g.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w);
    for (let p = 1; p < 8; p++) expect(heroesOf(r.state, p)).toHaveLength(0);
    expect(r.state.rngCalls).toBe(g.state.rngCalls);
    expect(r.events.map(e => e.type)).toEqual(['heroHired', 'cityProduction']);
  });
  test('End Turn: each computer side\'s hero at its capital, made before its MP reset (14 + 2 = 16), one Dice(1,8) name each', () => {
    const { w, s } = turn1();
    const r = apply(s, { type: 'endTurn' }, w);
    for (let p = 1; p < 8; p++) {
      const h = heroesOf(r.state, p);
      expect(h).toHaveLength(1);
      expect([h[0]!.x, h[0]!.y]).toEqual([r.state.players[p]!.home.x, r.state.players[p]!.home.y]);
      expect(h[0]!.mp).toBe(16);
      expect(w.heroNames[p]!.slice(0, 8).map(n => n.name)).toContain(h[0]!.name);
    }
    expect(r.state.rngCalls - s.rngCalls).toBe(8);   // 7 names, then the Sirians' turn-2 hero cost roll
  });
  test('two humans (sides 0 and 3): the second human\'s turn-1 hire makes no computer hero', () => {
    const { w, setup } = erythea();
    const q = structuredClone(setup);
    q.sides[3]!.level = 'human';
    let s = apply(newGame(w, q, 1).state, { type: 'answerHero', hire: true, name: 'A', female: false }, w).state;
    const t = apply(s, { type: 'endTurn' }, w);                                   // sides 1, 2, then human 3
    expect(t.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player)).toEqual([1, 2]);
    expect(t.state.pending?.player).toBe(3);
    s = apply(t.state, { type: 'answerHero', hire: true, name: 'B', female: false }, w).state;
    expect([1, 2, 4, 5, 6, 7].map(p => heroesOf(s, p).length)).toEqual([1, 1, 0, 0, 0, 0]);
    s = apply(s, { type: 'endTurn' }, w).state;                                   // sides 4-7, round, then human 0
    expect([1, 2, 4, 5, 6, 7].map(p => heroesOf(s, p).length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('production: one record per unit (PPC FUN_1004a350 / FUN_1004a5f0)', () => {
  test('the unit is a new record on the first city tile with fewer than 8 units', () => {
    const { w, s } = turn1();
    const m = s.cities[MIREA]!;
    let t = apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state;
    const records = t.armies.length;
    for (let i = 0; i < m.slotTurns[m.slots.indexOf(1)]!; i++) t = apply(t, { type: 'endTurn' }, w).state;
    const made = t.armies.slice(records).filter(a => a.owner === 0 && a.types[0] === 1);
    expect(made).toHaveLength(1);
    expect(made[0]!.types.slice(1)).toEqual([EMPTY, EMPTY, EMPTY]);
    expect([made[0]!.x, made[0]!.y]).toEqual([86, 8]);                            // (86,8) holds 2 units
  });
  test('a city whose four tiles hold 8 units each makes nothing; its countdown stays 0', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), m = t.cities[MIREA]!;
    m.production = 1; m.progress = 1;
    for (let k = 0; k < 4; k++) {
      const tx = m.x + (k & 1), ty = m.y + (k >> 1);
      const have = t.armies.filter(a => a.x === tx && a.y === ty).reduce((n, a) => n + a.types.filter(u => u !== EMPTY).length, 0);
      for (let j = have; j < 8; j++) {
        const a = structuredClone(t.armies[0]!);
        Object.assign(a, { x: tx, y: ty, owner: 0, types: [2, EMPTY, EMPTY, EMPTY], strength: [2, 0, 0, 0], items: [0, 0, 0, 0] });
        t.armies.push(a);
      }
    }
    const n = t.armies.length;
    processStartOfTurn(t, w, 0);
    expect(t.armies.length).toBe(n);
    expect(t.cities[MIREA]!.progress).toBe(0);
  });
});

describe('hero allies: one record each, each walks on its own (PPC FUN_10032e2c -> FUN_10053838)', () => {
  test('three allies on a free tile: three new records with MP = moves', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), hero = t.armies.findIndex(a => a.types[0] === HERO && a.owner === 0);
    Object.assign(t.armies[hero]!, { x: 89, y: 11 });
    const before = t.armies.length;
    expect(addAlliesToStack(t, w, hero, 2, 3)).toBe(3);
    const made = t.armies.slice(before);
    expect(made.map(a => [a.x, a.y, a.types[0], a.types[1], a.mp])).toEqual([[89, 11, 2, EMPTY, 12], [89, 11, 2, EMPTY, 12], [89, 11, 2, EMPTY, 12]]);
    expect(t.rngCalls).toBe(s.rngCalls);                                         // no walk, no roll
  });
  test('a failed walk loses that ally only: the next one walks again', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), hero = t.armies.findIndex(a => a.types[0] === HERO && a.owner === 0);
    // the hero's tile holds 9 units: every ally has to walk off it
    const tile = { x: t.armies[hero]!.x, y: t.armies[hero]!.y };
    for (let j = 0; j < 7; j++) t.armies.push(Object.assign(structuredClone(t.armies[hero]!), { name: '', types: [2, EMPTY, EMPTY, EMPTY], items: [0, 0, 0, 0] }));
    const calls = t.rngCalls, before = t.armies.length;
    const added = addAlliesToStack(t, w, hero, 2, 2);
    // every walk starts at the hero's full tile: each ally rolls at least one step (2 dice)
    expect(t.rngCalls - calls).toBeGreaterThanOrEqual(4);
    expect(t.armies.length - before).toBe(added);
    expect(t.armies.slice(before).every(a => !(a.x === tile.x && a.y === tile.y))).toBe(true);
  });
});
