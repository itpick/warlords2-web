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
