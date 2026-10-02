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
