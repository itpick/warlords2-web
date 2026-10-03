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

/** main.c:345 RND: (unsigned short)Random() % n (the define casts the result to short; n stays small) */
export function rnd(s: RngState, n: number): number {
  return (random(s) & 0xffff) % n;
}

/** main.c RollDie: 1..sides, no Random() call when sides < 1 (returns 1). */
export function rollDie(s: RngState, sides: number): number {
  return sides < 1 ? 1 : rnd(s, sides) + 1;
}
