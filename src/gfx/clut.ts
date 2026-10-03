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

const dist = (a: RGB, b: RGB) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const cell4 = (c: RGB) => ((c[0] >> 4) << 8) | ((c[1] >> 4) << 4) | (c[2] >> 4);

export class Clut {
  private readonly cache = new Map<number, number>();
  private readonly c2iCache = new Map<number, number>();
  private cells: Map<number, number[]> | null = null;
  private inv: Uint8Array | null = null;
  constructor(readonly entries: RGB[]) {}
  /** Color Manager Color2Index through the device's inverse table, as CopyBits and DrawPicture
   *  map a source colour to the screen (Inside Macintosh: Advanced Color Imaging, "Inverse
   *  Tables"): the 8-bit device's table has 4-bit resolution; each cell holds the entry whose own
   *  cell (its channels' top 4 bits) is nearest in city-block distance, the lowest index on a
   *  tie (MakeITable grows every entry's region outward cell by cell); then the colours hidden in
   *  the source's cell and in the found entry's own cell (entries that quantise to them) are
   *  searched: the nearest of those to the source wins (PICT 3100's (255,235,223) lands on the
   *  (255,223,223) entry hidden behind the lower (255,223,211) one, banner_t1_full.png). Measured on the original: PICT 3000's 0x3F3F red lands on the 0x37 entry, not
   *  the nearer 0x43 one (picker_full.png, 5.7k pixels of the crystal ball); PICT 3300's
   *  (175,55,7) lands on (163,81,0), not the nearer (178,67,4), and the model gives 16382 of its
   *  16384 pixels (cityprod_t1_full.png). */
  color2Index(c: RGB): number {
    const key = (c[0] << 16) | (c[1] << 8) | c[2];
    const hit = this.c2iCache.get(key);
    if (hit !== undefined) return hit;
    if (!this.cells) {
      this.cells = new Map();
      this.entries.forEach((e, i) => { const k = cell4(e); this.cells!.set(k, [...(this.cells!.get(k) ?? []), i]); });
    }
    const k = cell4(c);
    let best = this.itable()[k]!, bestD = dist(this.rgb(best), c);
    const wk = cell4(this.rgb(best));
    for (const i of [...(this.cells.get(k) ?? []), ...(wk !== k ? this.cells.get(wk) ?? [] : [])]) {
      const d = dist(this.rgb(i), c);
      if (d < bestD) { bestD = d; best = i; }
    }
    this.c2iCache.set(key, best);
    return best;
  }
  /** The 4096-cell inverse table: per cell, the entry whose cell is nearest (city-block), the
   *  lowest index on a tie. */
  private itable(): Uint8Array {
    if (this.inv) return this.inv;
    const inv = new Uint8Array(4096);
    const q = this.entries.map(e => [e[0] >> 4, e[1] >> 4, e[2] >> 4] as const);
    for (let k = 0; k < 4096; k++) {
      const r = k >> 8, g = (k >> 4) & 15, b = k & 15;
      let best = 0, bd = Infinity;
      for (let i = 0; i < q.length; i++) {
        const e = q[i]!, d = Math.abs(e[0] - r) + Math.abs(e[1] - g) + Math.abs(e[2] - b);
        if (d < bd) { bd = d; best = i; }
      }
      inv[k] = best;
    }
    return (this.inv = inv);
  }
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
