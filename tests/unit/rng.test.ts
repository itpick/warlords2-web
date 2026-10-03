import { expect, test } from 'vitest';
import { MacRandom, random, rnd, dice } from '../../src/engine/rng';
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
test('random() on a state matches MacRandom and counts calls', () => {
  const s = { rng: 1, rngCalls: 0 }, m = new MacRandom(1);
  for (let i = 0; i < 5; i++) expect(random(s)).toBe(m.next());
  expect(s.rngCalls).toBe(5);
  expect(s.rng).toBe(m.seed);
});
test('rnd follows main.c:345', () => {
  expect(rnd({ rng: 1, rngCalls: 0 }, 100)).toBe(7);   // 16807 % 100
});
test('dice follows FUN_1005f230 (main.c Dice)', () => {
  // the seed-1 stream: 16807, 15089, -21287, ...
  const fresh = () => ({ rng: 1, rngCalls: 0 });
  expect(dice(fresh(), 1, 100)).toBe(52);
  expect(dice(fresh(), 1, 6)).toBe(4);
  expect(dice(fresh(), 3, 6, 2)).toBe(13);
  const neg = fresh(); random(neg); random(neg);
  expect(dice(neg, 1, 100)).toBe(65);
  const z = fresh();
  expect(dice(z, 2, 0, 7)).toBe(7);
  expect(z.rngCalls).toBe(0);           // sides 0: no Random() call
});
