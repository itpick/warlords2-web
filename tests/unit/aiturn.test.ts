// The computer sides play: the Erythea Campaign run for several rounds of End Turn, the
// computer's armies move, take neutral cities and fight, and nothing throws.
import { describe, expect, test } from 'vitest';
import { apply, type GameEvent } from '../../src/engine/commands';
import { newGame } from '../../src/engine/init';
import { PRESETS, type Level } from '../../src/engine/setup';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import { erythea, turn1 } from '../util/game';
import { MAX_ARMIES } from '../../src/engine/state';

function play(w: World, s: GameState, rounds: number): { s: GameState; events: GameEvent[][] } {
  const events: GameEvent[][] = [];
  for (let i = 0; i < rounds && !s.over; i++) {
    if (s.pending) s = apply(s, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
    if (s.decision?.kind === 'victory') s = apply(s, { type: 'answerVictory', choice: 0 }, w).state;
    const r = apply(s, { type: 'endTurn' }, w);
    s = r.state;
    events.push(r.events);
  }
  return { s, events };
}

const where = (s: GameState) => s.armies.filter(a => a.owner >= 1 && a.owner < 8).map(a => `${a.owner}:${a.x},${a.y}:${a.types.join('/')}`).sort();
const citiesOf = (s: GameState, p: number) => s.cities.slice(0, s.cityCount).filter(c => c.sType < 2 && c.owner === p).length;

describe('Erythea Campaign, Beginner (seven Knights): ten rounds of End Turn', () => {
  const { w, s } = turn1();
  const r = play(w, s, 10);

  test('the computer sides\' armies move', () => {
    expect(where(r.s)).not.toEqual(where(s));
    const steps = r.events.flat().filter(e => e.type === 'aiStep');
    expect(steps.length).toBeGreaterThan(20);
    expect(new Set(steps.map(e => (e as { player: number }).player)).size).toBeGreaterThanOrEqual(4);
  });

  test('they take neutral cities over the rounds, with battles', () => {
    let gained = 0;
    for (let p = 1; p < 8; p++) gained += citiesOf(r.s, p) - citiesOf(s, p);
    expect(gained).toBeGreaterThan(3);
    expect(citiesOf(r.s, 0x0f)).toBeLessThan(citiesOf(s, 0x0f));
    const battles = r.events.flat().filter(e => e.type === 'battle' && (e as { attSide: number }).attSide >= 1);
    expect(battles.length).toBeGreaterThan(3);
  });

  test('every computer turn is aiTurn .. aiProgress x17 .. aiTurnEnd, and the human\'s turn follows', () => {
    for (const evs of r.events) {
      const starts = evs.filter(e => e.type === 'aiTurn').length, ends = evs.filter(e => e.type === 'aiTurnEnd').length;
      expect(starts).toBe(ends);
      expect(evs.filter(e => e.type === 'aiProgress').length).toBe(17 * starts);
      expect(evs.filter(e => e.type === 'turnBegins').at(-1)).toMatchObject({ player: 0 });
    }
    expect(r.s.turn).toBe(11);
  });

  test('the state stays consistent: the orders follow the records, the shown stacks are on the map', () => {
    expect(r.s.aiOrders.length).toBeGreaterThanOrEqual(Math.min(r.s.armies.length, MAX_ARMIES) - 30);
    expect(r.s.armies.length).toBeLessThanOrEqual(MAX_ARMIES);
    for (const a of r.s.armies) if (a.types[0] !== 0xff) expect(a.x >= 0 && a.x < 112 && a.y >= 0 && a.y < 156).toBe(true);
    for (const e of r.events.flat()) if (e.type === 'aiShow') expect(e.armies[e.lead]).toBeDefined();
  });
});

describe('Erythea Campaign, Intermediate (Lords and Warlords, Diplomacy on): the other branches run', () => {
  test('fifteen rounds with fronts, raids and diplomacy do not throw and keep moving', () => {
    const { w, setup } = erythea();
    const q = structuredClone(setup);
    q.options = { ...PRESETS.intermediate };
    q.sides.forEach((sd, i) => { if (sd.used && i > 0) sd.level = (i % 2 ? 'lord' : 'warlord') as Level; });
    const g = newGame(w, q, 7);
    let s = g.state;
    if (s.pending) s = apply(s, { type: 'answerHero', hire: true, name: 'Sir Test', female: false }, w).state;
    const r = play(w, s, 15);
    expect(where(r.s)).not.toEqual(where(s));
    let gained = 0;
    for (let p = 1; p < 8; p++) gained += citiesOf(r.s, p) - citiesOf(s, p);
    expect(gained).toBeGreaterThan(0);
  });

  test('Advanced (Hidden Map): the computer turn shows nothing and still moves', () => {
    const { w, setup } = erythea();
    const q = structuredClone(setup);
    q.options = { ...PRESETS.advanced };
    const g = newGame(w, q, 3);
    let s = g.state;
    if (s.pending) s = apply(s, { type: 'answerHero', hire: true, name: 'Sir Test', female: false }, w).state;
    const r = play(w, s, 8);
    expect(r.events.flat().some(e => e.type === 'aiShow' || e.type === 'aiStep')).toBe(false);
    expect(where(r.s)).not.toEqual(where(s));
  });
});
