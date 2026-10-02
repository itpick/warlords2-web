export type RGB = [number, number, number];
export const DISPLAY_GAMMA = 0.69;

export function rgb16(r16: number, g16: number, b16: number): RGB {
  return [r16 >> 8, g16 >> 8, b16 >> 8];
}

export function displayLut(): Uint8Array {
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, DISPLAY_GAMMA));
  return lut;
}

export class Clut {
  private readonly cache = new Map<number, number>();
  constructor(readonly entries: RGB[]) {}
  rgb(i: number): RGB { return this.entries[i] ?? [0, 0, 0]; }
  index(c: RGB): number {
    const key = (c[0] << 16) | (c[1] << 8) | c[2];
    const hit = this.cache.get(key);
    if (hit !== undefined) return hit;
    let best = 0, bestD = Infinity;
    this.entries.forEach((e, i) => {
      const d = (e[0] - c[0]) ** 2 + (e[1] - c[1]) ** 2 + (e[2] - c[2]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    });
    this.cache.set(key, best);
    return best;
  }
}
