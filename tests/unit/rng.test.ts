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
    const before = r.seed;
    const v = r.next();
    if ((r.seed & 0xffff) === 0x8000) { expect(v).toBe(0); found = true; }
    void before;
  }
  expect(found).toBe(true);
});
