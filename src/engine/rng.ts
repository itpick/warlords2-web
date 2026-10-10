// Mac Toolbox Random(): Park-Miller minimal standard (randSeed = randSeed * 16807 mod (2^31 - 1)),
// result = low word as a signed short; -32768 is returned as 0 (Inside Macintosh: QuickDraw, Random).
// main.c:345 RND uses (unsigned short)Random() % n.
export class MacRandom {
  constructor(public seed: number) {}
  next(): number {
    this.seed = Number((BigInt(this.seed) * 16807n) % 2147483647n);
    const v = ((this.seed & 0xffff) << 16) >> 16;
    return v === -32768 ? 0 : v;
  }
  /** main.c:345 RND(n): (unsigned short)Random() % n */
  rnd(n: number): number {
    return (this.next() & 0xffff) % n;
  }
}

/** A Random() seed kept in the game state, with a count of the calls made (for replay checks). */
export type RngState = { rng: number; rngCalls: number };

/** Toolbox Random() on s.rng (signed short; -32768 -> 0). */
export function random(s: RngState): number {
  s.rng = Number((BigInt(s.rng) * 16807n) % 2147483647n);
  s.rngCalls++;
  const v = ((s.rng & 0xffff) << 16) >> 16;
  return v === -32768 ? 0 : v;
}

/** main.c:345 RND: (unsigned short)Random() % n. Use only where the original truly uses
 *  Random() % n; dice rolls go through dice(). */
export function rnd(s: RngState, n: number): number {
  return (random(s) & 0xffff) % n;
}

/** A tap on every dice() call (n, sides, add, the call count before it): same-seed comparisons
 *  against the original's Random() log (tests/unit/samegame.test.ts). Null in play. */
export const diceTrace: { log: ((n: number, sides: number, add: number, calls: number) => void) | null } = { log: null };

/** PPC FUN_1005f230 (main.c Dice): n dice of `sides`, each trunc(|Random()| / 32767 * sides + 1),
 *  summed plus `add` and clamped to [add + n, add + n * sides]; sides 0 returns `add` with no
 *  Random() call. Plain double maths equals the original's fused multiply-add for every
 *  |r| <= 32767 and sides 1..1000 (verified by the reviewer). */
export function dice(s: RngState, n: number, sides: number, add = 0): number {
  if (sides === 0) return add;
  diceTrace.log?.(n, sides, add, s.rngCalls);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += Math.trunc((Math.abs(random(s)) / 32767) * sides + 1);
  sum += add;
  if (sum < add + n) return add + n;
  if (sum > n * sides + add) return n * sides + add;
  return sum;
}
