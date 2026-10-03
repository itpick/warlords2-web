import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { cityNamed, heroAt } from '../util/game';
import type { GameState } from '../../src/engine/state';

const myre = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') };
};

/** The Myre fixture after the Task 5 attack (`apply` of the move, then its state). */
const attacked = () => {
  const r = myre();
  const a = apply(r.s, { type: 'move', armies: [r.hero], to: r.to }, r.w);
  return { ...r, s: a.state };
};

const filled = (s: GameState, ci: number): number[] => {
  const out: number[] = [];
  for (const t of s.cities[ci]!.slots) { if (t < 0) break; out.push(t); }
  return out;
};

describe('answerVictory', () => {
  test('Pillage takes half the last slot, clears it, and rolls 1..5', () => {
    const { w, s, hero, to, ci } = attacked();
    const gold = s.players[0]!.gold, calls = s.rngCalls, note = s.players[0]!.notoriety;
    const r = apply(s, { type: 'answerVictory', choice: 1 }, w);
    expect(r.state.players[0]!.gold).toBe(gold + 25);          // abs(50) / 2
    expect(r.state.cities[ci]!.slots).toEqual([11, -1, -1, -1]);
    expect(r.state.cities[ci]!.defence).toBe(1);               // one slot left
    const rolled = r.state.players[0]!.notoriety - note;      // newGame already rolled dice(1,8,0)
    expect(rolled).toBeGreaterThanOrEqual(1);
    expect(rolled).toBeLessThanOrEqual(5);
    expect(r.state.rngCalls - calls).toBe(1);
    expect(r.state.decision).toBeNull();
    expect(r.events[0]).toMatchObject({ type: 'pillageReport', sack: false, gold: 25, kept: 1 });
    expect(s.decision).not.toBeNull();                         // the input is not mutated
    void hero; void to;
  });

  test('Sack clears every slot but the first, pays the same half, and rolls 6..15', () => {
    const { w, s, ci } = attacked();
    const before = filled(s, ci);
    const gold = s.players[0]!.gold, calls = s.rngCalls, note = s.players[0]!.notoriety;
    const r = apply(s, { type: 'answerVictory', choice: 2 }, w);
    expect(before.length).toBe(2);
    expect(r.state.players[0]!.gold).toBe(gold + 25);          // only one slot after the first
    expect(r.state.cities[ci]!.slots).toEqual([11, -1, -1, -1]);
    expect(r.state.cities[ci]!.defence).toBe(1);
    const rolled = r.state.players[0]!.notoriety - note;
    expect(rolled).toBeGreaterThanOrEqual(6);
    expect(rolled).toBeLessThanOrEqual(15);
    expect(r.state.rngCalls - calls).toBe(1);
    expect(r.state.decision).toBeNull();
    expect(r.events[0]).toMatchObject({
      type: 'pillageReport', sack: true, gold: 25, types: before.slice(1), kept: 1,
    });
  });

  test('Raze writes the four ruin tiles, the owner nibble, and rolls 11..25', () => {
    const { w, s, ci } = attacked();
    const c = s.cities[ci]!;
    const calls = s.rngCalls;
    const flags = [];
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      flags.push(s.tileFlags[(c.y + dy) * 112 + (c.x + dx)]! & 0xf0);
    }
    const r = apply(s, { type: 'answerVictory', choice: 3 }, w);
    expect(r.state.cities[ci]!.owner).toBe(0x0f);
    let k = 0;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
      const o = (c.y + dy) * 112 + (c.x + dx);
      expect(r.state.tiles[o]).toBe(0xa0 + 2 * 0 + dx + dy * 0x10);
      expect(r.state.tileFlags[o]! & 0x0f).toBe(0x0f);
      expect(r.state.tileFlags[o]! & 0xf0).toBe(flags[k]!);
      k++;
    }
    const note = s.players[0]!.notoriety;
    const rolled = r.state.players[0]!.notoriety - note;
    expect(rolled).toBeGreaterThanOrEqual(11);
    expect(rolled).toBeLessThanOrEqual(25);
    expect(r.state.rngCalls - calls).toBe(1);
    expect(r.state.decision).toBeNull();
    expect(r.events).toEqual([{ type: 'razed', city: ci }]);
    expect(s.cities[ci]!.owner).not.toBe(0x0f);
  });

  test('Occupy emits occupy, leaves the slots, and does not roll', () => {
    const { w, s, ci } = attacked();
    const slots = [...s.cities[ci]!.slots];
    const calls = s.rngCalls, gold = s.players[0]!.gold, note = s.players[0]!.notoriety;
    const r = apply(s, { type: 'answerVictory', choice: 0 }, w);
    expect(r.events).toEqual([{ type: 'occupy', city: ci }]);
    expect(r.state.cities[ci]!.slots).toEqual(slots);
    expect(r.state.cities[ci]!.owner).toBe(0);
    expect(r.state.rngCalls).toBe(calls);
    expect(r.state.players[0]!.gold).toBe(gold);
    expect(r.state.players[0]!.notoriety).toBe(note);
    expect(r.state.decision).toBeNull();
  });

  test('a disabled choice throws, and so does a command with no Victory decision', () => {
    const { w, s } = attacked();
    const d = s.decision;
    if (!d || d.kind !== 'victory') throw new Error('fixture');
    d.enabled[3] = false;
    const calls = s.rngCalls;
    expect(() => apply(s, { type: 'answerVictory', choice: 3 }, w)).toThrow();
    expect(s.rngCalls).toBe(calls);
    expect(s.decision).toBe(d);

    const fresh = myre();
    expect(fresh.s.decision).toBeNull();
    expect(() => apply(fresh.s, { type: 'answerVictory', choice: 0 }, fresh.w)).toThrow();
    expect(fresh.s.rngCalls).toBe(fresh.s.rngCalls);
  });

  test('gold caps at 30000', () => {
    const { w, s } = attacked();
    s.players[0]!.gold = 29990;
    const r = apply(s, { type: 'answerVictory', choice: 1 }, w);
    expect(r.state.players[0]!.gold).toBe(30000);
  });
});
