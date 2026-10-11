import { describe, expect, test } from 'vitest';
import { turn1, END_TURN_T1_CALLS, turnEvents, stripTrace } from '../util/game';
import { apply } from '../../src/engine/commands';
import { playerIncome, playerUpkeep, processStartOfTurn } from '../../src/engine/turnstart';
import { stackLeadAt } from '../../src/engine/stack';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const MIREA = 1;
const end = (w: World, s: GameState) => apply(s, { type: 'endTurn' }, w);
const go = (w: World, s: GameState, armies: number[], x: number, y: number) => apply(s, { type: 'move', armies, to: { x, y } }, w).state;

/** The original's turn 1: the hero walks to (88,11) with 1 MP left. */
function walked() {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  let t = go(w, s, [hero], 86, 11);
  t = go(w, t, [hero], 87, 11); t = go(w, t, [hero], 88, 11);
  return { w, s: t, hero };
}

describe('end of turn 1', () => {
  const { w, s, hero } = walked();
  const r = end(w, s);
  test('seven AI turns, then the Sirians\' turn 2', () => {
    const te = turnEvents(r.events);
    expect(te.map(e => e.type).slice(0, 8)).toEqual([...Array(7).fill('aiTurn'), 'turnBegins']);
    expect(r.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(stripTrace(te)[7]).toEqual({ type: 'turnBegins', player: 0, turn: 2 });
    expect([r.state.turn, r.state.current]).toEqual([2, 0]);
  });
  test('treasury 268 = 234 + 38 - 4 (original turn-2 shot)', () => {
    expect(r.state.players[0]!.gold).toBe(268);
  });
  test('moves reset to base + min(left, 2): hero 14 + 1 = 15 (shot "15"), Heavy Cav. 16 + 2 = 18', () => {
    expect(r.state.armies[hero]!.mp).toBe(15);
    expect(r.state.armies.find(a => a.owner === 0 && a.types[0] === 4)!.mp).toBe(18);
  });
  test('Random() on End Turn: the seven computer turns, then the turn-2 cost roll (268 gold < 301: no offer)', () => {
    expect(r.state.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
    expect(r.events.some(e => e.type === 'heroOffer')).toBe(false);
  });
  test('AI income was collected on their turns', () => {
    expect(r.state.players[1]!.gold).toBeGreaterThan(75);
  });
  test('an open hero offer must be answered before the turn ends', () => {
    const { w: w0, s: s0 } = turn1();
    const open: GameState = { ...s0, pending: { player: 0, city: MIREA, name: 'X', female: false, cost: 500, initial: false } };
    expect(() => end(w0, open)).toThrow();
  });
});

describe('turns 2 and 3 as in the original\'s shots', () => {
  const { w, s, hero } = walked();
  const t2 = end(w, s).state;
  test('turn-2 drag to (90,13) ends there with 8 MP ("08", drag_test.armydrag_end)', () => {
    const t = go(w, t2, [hero], 90, 13);
    expect([t.armies[hero]!.x, t.armies[hero]!.y, t.armies[hero]!.mp]).toEqual([90, 13, 8]);
  });
  test('turn-2 map drag towards (81,15) goes round Myre and stops short at (89,15), orders kept', () => {
    const t = go(w, t2, [hero], 90, 13);
    const r = apply(t, { type: 'move', armies: [hero], to: { x: 81, y: 15 } }, w);
    expect(r.events.at(-1)).toEqual({ type: 'stoppedShort', armies: [hero] });
    const h = r.state.armies[hero]!;
    expect([h.x, h.y, h.orders, h.dest.x, h.dest.y]).toEqual([89, 15, 1, 81, 15]);
  });
  test('turn 3: 302 gold (screens2 turn-3 shot)', () => {
    const t3 = end(w, t2).state;
    expect([t3.turn, t3.players[0]!.gold]).toEqual([3, 302]);
  });
});


describe('paid hero offers (turn >= 2)', () => {
  test('with gold, some seed brings an offer of 1001..1600 (a hero is owned); hiring charges it and adds 1-3 allies of one ally type', () => {
    let found = false;
    for (let seed = 1; seed <= 300 && !found; seed++) {
      const { w, s } = turn1(seed);
      const rich: GameState = { ...s, players: s.players.map((p, i) => (i === 0 ? { ...p, gold: 5000 } : p)) };
      const r = end(w, rich);
      const offer = r.events.find(e => e.type === 'heroOffer');
      if (!offer || offer.type !== 'heroOffer') continue;
      found = true;
      expect(offer.offer.cost).toBeGreaterThanOrEqual(1001);    // a hero is already owned: 1001..1600
      expect(offer.offer.cost).toBeLessThanOrEqual(1600);
      expect(offer.offer.initial).toBe(false);
      expect(r.state.cities[offer.offer.city]!.owner).toBe(0);   // an own city
      const h = apply(r.state, { type: 'answerHero', hire: true, name: 'X', female: false }, w);
      expect(h.state.players[0]!.gold).toBe(r.state.players[0]!.gold - offer.offer.cost);
      const hired = h.events.find(e => e.type === 'heroHired');
      expect(hired && hired.type === 'heroHired' && hired.allies).toBeGreaterThanOrEqual(1);
      expect(hired && hired.type === 'heroHired' && hired.allies).toBeLessThanOrEqual(3);
      const heroRec = h.state.armies[(hired as { army: number }).army]!;
      expect(heroRec.types[0]).toBe(HERO);
      const c = h.state.cities[offer.offer.city]!;
      expect([heroRec.x, heroRec.y]).toEqual([c.x, c.y]);
      // the allies: units of one type with stat 13 (ally flag), upkeep 0
      const allyTypes = new Set<number>();
      for (const a of h.state.armies) a.types.forEach((t, k) => {
        if (t !== 0xff && w.units[t]!.stats[13] !== 0 && a.owner === 0) { allyTypes.add(t); expect(a.upkeep[k]).toBe(0); }
      });
      expect(allyTypes.size).toBe(1);
      // declining instead charges nothing
      const d = apply(r.state, { type: 'answerHero', hire: false, name: '', female: false }, w);
      expect(d.state.players[0]!.gold).toBe(r.state.players[0]!.gold);
      expect(d.state.pending).toBeNull();
    }
    expect(found).toBe(true);
  });
});

describe('embarked stacks in a city (FUN_1006616c)', () => {
  test('a stack standing in a city lands before income and the MP reset', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
    const a = t.armies[hero]!;
    a.status |= 0x10;
    a.mp = 1;
    const landed = structuredClone(t);
    landed.armies[hero]!.status &= ~0x10;
    const gold = t.players[0]!.gold + playerIncome(t, 0) - playerUpkeep(landed, 0);
    processStartOfTurn(t, w, 0);
    expect(t.armies[hero]!.status & 0x10).toBe(0);
    expect(t.armies[hero]!.mp).toBe(a.baseMove[0]! + 1);
    expect(t.players[0]!.gold).toBe(gold);
  });
  test('an embarked stack outside a city keeps the bit and ship movement', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
    Object.assign(t.armies[hero]!, { x: 86, y: 11, status: 0x10, mp: 1 });
    processStartOfTurn(t, w, 0);
    expect(t.armies[hero]!.status & 0x10).toBe(0x10);
    expect(t.armies[hero]!.mp).toBe(21);
  });
});
