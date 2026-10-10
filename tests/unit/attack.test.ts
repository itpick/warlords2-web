import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { MYRE, addRecord, cityNamed, heroAt } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const myre = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') };
};

describe('attack (FUN_1002da54)', () => {
  test('Myre: fought where the hero stands, then he advances and pays 2; no gold, no medal', () => {
    const { w, s, hero, to, ci } = myre();
    const calls = s.rngCalls, gold = s.players[0]!.gold;
    const r = apply(s, { type: 'move', armies: [hero], to }, w);
    const h = r.state.armies.find(a => a.types[0] === 0x1c)!;
    expect(s.armies[hero]!.x).toBe(88);                 // the input is not mutated
    expect([h.x, h.y, h.mp]).toEqual([88, 15, 8]);      // cost max(2, city 1) = 2, paid on the advance
    expect(r.state.armies.some(a => a.types.includes(11) && a.x === 88 && a.y === 15)).toBe(false);
    expect(r.state.cities[ci]!.owner).toBe(0);
    expect(r.state.cities[ci]!.attackedBy & 1).toBe(1);
    expect(r.state.cities[ci]!.production).toBe(-1);
    expect(r.state.players[0]!.gold).toBe(gold);        // a neutral pays nothing
    expect(r.state.decision).toMatchObject({
      kind: 'victory', city: ci, def: 0, enabled: [true, true, true, true],
    });
    expect(r.state.rngCalls - calls).toBe(10);          // 8 round dice (4 before the Begin Game blocks moved the stream, 10 before the zone dice), no fled roll, no medal, two Victory lines
    expect(r.events.some(e => e.type === 'battle')).toBe(true);
  });

  test('no MP left: nothing, and no beep', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.mp = 0;
    const calls = s.rngCalls;
    const r = apply(s, { type: 'step', armies: [hero], dir: 0 }, w);   // north, onto Myre
    expect(r.state.armies[hero]!.mp).toBe(0);
    expect(r.state.rngCalls).toBe(calls);
    expect(r.events).toEqual([]);
  });

  test('a mountain with no road: the chord beep, and nobody moves', () => {
    const { w, s, hero } = myre();
    const a = s.armies[hero]!;
    // a foreign army on the cost-0 tile east of him, and no road there
    const x = a.x + 1, y = a.y;
    s.tiles[y * 112 + x] = 6;
    addRecord(s, w, 1, x, y, [2]);
    const r = apply(s, { type: 'step', armies: [hero], dir: 2 }, w);   // east
    expect(r.events).toEqual([{ type: 'moveRefused', reason: 'noPath' }]);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([a.x, a.y]);
  });
});

/** A side's city next to the hero: owner stamped on the city and the 2x2 nibble, diplomacy Peace. */
function sideCity(owner: number, diplomacy: boolean): { w: World; s: GameState; hero: number; to: { x: number; y: number }; ci: number } {
  const r = heroAt(88, 16, 10);
  const ci = cityNamed(r.s, 'Myre');
  const c = r.s.cities[ci]!;
  c.owner = owner;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
    const o = (c.y + dy!) * 112 + (c.x + dx!);
    r.s.tileFlags[o] = (r.s.tileFlags[o]! & 0xf0) | owner;
  }
  r.s.armies.forEach(a => { if (a.types.includes(11) && a.x === c.x && a.y === c.y) a.owner = owner; });
  r.s.options.diplomacy = diplomacy;
  const st = diplomacy ? 0 : 2;
  r.s.diplomacy.fill(((st & 3) << 2) | (st & 3));
  return { ...r, to: { x: 88, y: 15 }, ci };
}

describe('the treaty (FUN_100300e8)', () => {
  test('Peace with diplomacy on: the question, no dice, the hero stays', () => {
    const { w, s, hero, to } = sideCity(1, true);
    const calls = s.rngCalls;
    const r = apply(s, { type: 'move', armies: [hero], to }, w);
    expect(r.state.decision).toEqual({ kind: 'treaty', armies: [hero], to, owner: 1 });
    expect(r.events).toEqual([{ type: 'treaty' }]);
    expect(r.state.rngCalls).toBe(calls);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([88, 16]);
  });

  test('answerTreaty no: the decision clears and nothing is rolled', () => {
    const { w, s, hero, to } = sideCity(1, true);
    const asked = apply(s, { type: 'move', armies: [hero], to }, w).state;
    const calls = asked.rngCalls;
    const r = apply(asked, { type: 'answerTreaty', yes: false }, w);
    expect(r.state.decision).toBeNull();
    expect(r.state.rngCalls).toBe(calls);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([88, 16]);
  });

  test('answerTreaty yes from Peace: the notoriety, both bytes to War, then the fight', () => {
    const { w, s, hero, to } = sideCity(1, true);
    const asked = apply(s, { type: 'move', armies: [hero], to }, w).state;
    const calls = asked.rngCalls;
    const r = apply(asked, { type: 'answerTreaty', yes: true }, w);
    expect(r.state.players[0]!.notoriety).toBeGreaterThanOrEqual(101);
    expect(r.state.players[0]!.notoriety).toBeLessThanOrEqual(200);
    expect(r.state.diplomacy[0 * 8 + 1]! & 0x0f).toBe((2 << 2) | 2);
    expect(r.state.diplomacy[1 * 8 + 0]! & 0x0f).toBe((2 << 2) | 2);
    expect(r.state.rngCalls - calls).toBeGreaterThan(1);     // the notoriety roll, then the fight
    expect(r.events.some(e => e.type === 'battle')).toBe(true);
    expect(r.state.decision?.kind).not.toBe('treaty');
  });

  test('Hostile asks only for a city other than city 0; city 0 and a neutral never ask', () => {
    const hostile = sideCity(1, true);
    hostile.s.diplomacy[1] = (hostile.s.diplomacy[1]! & 0xf0) | (1 << 2) | 1;
    hostile.s.diplomacy[8] = (hostile.s.diplomacy[8]! & 0xf0) | (1 << 2) | 1;
    const asked = apply(hostile.s, { type: 'move', armies: [hostile.hero], to: hostile.to }, hostile.w);
    expect(asked.state.decision?.kind).toBe('treaty');
    expect(asked.state.rngCalls).toBe(hostile.s.rngCalls);

    const city0 = sideCity(1, true);
    const c0 = city0.s.cities[0]!, here = city0.s.cities[city0.ci]!;
    [c0.x, c0.y, here.x, here.y] = [here.x, here.y, c0.x, c0.y];
    city0.s.diplomacy[1] = (city0.s.diplomacy[1]! & 0xf0) | (1 << 2) | 1;
    city0.s.diplomacy[8] = (city0.s.diplomacy[8]! & 0xf0) | (1 << 2) | 1;
    const fought = apply(city0.s, { type: 'move', armies: [city0.hero], to: city0.to }, city0.w);
    expect(fought.state.decision?.kind).not.toBe('treaty');
    expect(fought.events.some(e => e.type === 'battle')).toBe(true);

    const neu = myre();
    neu.s.options.diplomacy = true;
    neu.s.diplomacy.fill(0);
    const n = apply(neu.s, { type: 'move', armies: [neu.hero], to: neu.to }, neu.w);
    expect(n.state.decision?.kind).not.toBe('treaty');
    expect(n.events.some(e => e.type === 'battle')).toBe(true);
  });
});

describe('capture gold', () => {
  test('two cities: (gold / cities) / 2 to the winner, twice that off the loser', () => {
    const { w, s, hero, to, ci } = sideCity(1, false);
    // the side already holds its capital; every other city of it is handed back first
    for (const c of s.cities) if (c.sType < 2 && c.owner === 1) c.owner = 0x0f;
    s.cities[ci]!.owner = 1;
    const other = s.cities.findIndex((c, i) => i !== ci && c.sType < 2);
    s.cities[other]!.owner = 1;
    s.players[1]!.gold = 1000;
    const before = s.players[0]!.gold;
    const r = apply(s, { type: 'move', armies: [hero], to }, w);
    const loot = Math.trunc(Math.trunc(1000 / 2) / 2);
    expect(r.state.players[0]!.gold).toBe(before + loot);
    expect(r.state.players[1]!.gold).toBe(1000 - 2 * loot);
    expect(r.state.cities[ci]!.owner).toBe(0);
  });

  test('one city: the whole gold, then / 2; the loser is floored at 0 and the winner capped at 30000', () => {
    const only = (g: ReturnType<typeof sideCity>) => {
      for (const c of g.s.cities) if (c.sType < 2 && c.owner === 1) c.owner = 0x0f;
      g.s.cities[g.ci]!.owner = 1;
    };
    const { w, s, hero, to, ci } = sideCity(1, false);
    only({ w, s, hero, to, ci });
    s.players[1]!.gold = 5;                                  // one city: the whole gold, then / 2
    const before = s.players[0]!.gold;
    const r = apply(s, { type: 'move', armies: [hero], to }, w);
    expect(r.state.players[0]!.gold).toBe(before + 2);      // trunc(5 / 2)
    expect(r.state.players[1]!.gold).toBe(1);               // 5 - 2*2

    const cap = sideCity(1, false);
    only(cap);
    cap.s.players[0]!.gold = 29990;
    cap.s.players[1]!.gold = 40;                             // loot 20; the loser pays 40 and hits 0
    const c = apply(cap.s, { type: 'move', armies: [cap.hero], to: cap.to }, cap.w);
    expect(c.state.players[0]!.gold).toBe(30000);           // 29990 + 20, capped
    expect(c.state.players[1]!.gold).toBe(0);
  });
});
