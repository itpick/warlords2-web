import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { dice } from '../../src/engine/rng';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { cityNamed, heroAt } from '../util/game';

const myre = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') };
};

/** The Myre fixture after the attack, with a Victory decision waiting. */
const attacked = () => {
  const r = myre();
  const a = apply(r.s, { type: 'move', armies: [r.hero], to: r.to }, r.w);
  return { ...r, s: a.state };
};

describe('the save document', () => {
  test('a round trip keeps the RNG, and the command clears the path cache', () => {
    const { w, s } = attacked();                     // a Victory decision is waiting
    s.pathCache[0]!.state = 1;
    expect(() => apply(s, { type: 'save' }, w)).toThrow(/decision/);
    expect(s.pathCache[0]!.state).toBe(1);           // the input is not mutated
    const occupied = apply(s, { type: 'answerVictory', choice: 0 }, w).state;   // Occupy
    dice(occupied, 1, 6, 0);                         // one roll before the save
    const r = apply(occupied, { type: 'save' }, w);
    expect(r.state.pathCache.every(e => e.state === 0)).toBe(true);
    expect(r.events).toEqual([{ type: 'saved' }]);
    const next = dice(structuredClone(r.state), 1, 6, 0);
    const back = decodeSave(encodeSave(r.state), w);
    const mp = (st: typeof r.state) => st.armies.find(a => a.types[0] === 0x1c)!.mp;
    expect(back.rng).toBe(r.state.rng);
    expect(back.rngCalls).toBe(r.state.rngCalls);
    expect(mp(back)).toBe(mp(r.state));
    expect(back.pathCache.every(e => e.state === 0)).toBe(true);
    expect(back.tiles).toBeInstanceOf(Uint8Array);
    expect(back.tileFlags).toBeInstanceOf(Uint8Array);
    expect(back.roadFlags).toBeInstanceOf(Uint8Array);
    expect(back.fogExplored).toBeInstanceOf(Uint8Array);
    expect(back.fogVisible).toBeInstanceOf(Uint8Array);
    expect(back.diplomacy).toBeInstanceOf(Uint8Array);
    expect(dice(back, 1, 6, 0)).toBe(next);
    expect(() => decodeSave('{"v":2}', w)).toThrow(/version/);
  });

  test('pending and over refuse the command, and the input is not mutated', () => {
    const { w, s } = attacked();
    const occupied = apply(s, { type: 'answerVictory', choice: 0 }, w).state;
    occupied.pathCache[0]!.state = 1;
    occupied.pending = { player: 0, city: 0, name: 'Sir Gregor', female: false, cost: 0, initial: false };
    expect(() => apply(occupied, { type: 'save' }, w)).toThrow(/decision/);
    expect(occupied.pathCache[0]!.state).toBe(1);
    occupied.pending = null;
    occupied.over = 'noHuman';
    expect(() => apply(occupied, { type: 'save' }, w)).toThrow(/over/);
    expect(occupied.pathCache[0]!.state).toBe(1);
  });
});
