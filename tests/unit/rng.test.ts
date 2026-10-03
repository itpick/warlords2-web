import { expect, test } from 'vitest';
import { MacRandom } from '../../src/engine/rng';
test('Park–Miller sequence from seed 1', () => {
  const r = new MacRandom(1);
  const s16 = (v: number) => ((v & 0xffff) << 16) >> 16;
  expect(r.next()).toBe(s16(16807));
  expect(r.next()).toBe(s16(282475249));
  expect(r.next()).toBe(s16(1622650073));
});
test('-32768 maps to 0', () => {
  // find a seed whose successor has low word 0x8000
  const r = new MacRandom(1);
  let found = false;
  for (let i = 0; i < 200000 && !found; i++) {
    const v = r.next();
    if ((r.seed & 0xffff) === 0x8000) { expect(v).toBe(0); found = true; }
  }
  expect(found).toBe(true);
});
test('rnd(n) uses the unsigned word of a negative next()', () => {
  const r = new MacRandom(1);
  // 3rd value of the sequence from seed 1 is s16(1622650073) = negative; unsigned word = v & 0xffff
  r.next(); r.next();
  const r2 = new MacRandom(1);
  r2.next(); r2.next();
  const v = r2.next();
  expect(v).toBeLessThan(0);
  expect(r.rnd(1000)).toBe((v & 0xffff) % 1000);
  expect(r.seed).toBe(r2.seed);
});
import { random, rnd, rollDie } from '../../src/engine/rng';
test('random() on a state matches MacRandom and counts calls', () => {
  const s = { rng: 1, rngCalls: 0 }, m = new MacRandom(1);
  for (let i = 0; i < 5; i++) expect(random(s)).toBe(m.next());
  expect(s.rngCalls).toBe(5);
  expect(s.rng).toBe(m.seed);
});
test('rnd and rollDie follow main.c:345 and :895', () => {
  const s = { rng: 1, rngCalls: 0 };
  expect(rnd(s, 100)).toBe(7);          // 16807 % 100
  expect(rollDie({ rng: 1, rngCalls: 0 }, 100)).toBe(8);
  const z = { rng: 1, rngCalls: 0 };
  expect(rollDie(z, 0)).toBe(1);
  expect(z.rngCalls).toBe(0);           // sides < 1: no Random() call
});
