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
  constructor(readonly entries: RGB[]) {}
  /** Color Manager Color2Index through the device's inverse table, as CopyBits and DrawPicture
   *  map a source colour to the screen (Inside Macintosh: Advanced Color Imaging, "Inverse
   *  Tables"): the 8-bit device's table has 4-bit resolution, each cell holding the entry
   *  nearest the cell's own colour (channel q -> q*0x11), and the colours hidden in a cell
   *  (entries that quantise to it) are searched too; the nearest of those to the source wins.
   *  Measured on PICT 3000 against the original (tests/golden/picker_full.png): its 0x3F3F red
   *  lands on the 0x37 entry, not the nearer 0x43 one (5.7k pixels of the crystal ball). */
  color2Index(c: RGB): number {
    const key = (c[0] << 16) | (c[1] << 8) | c[2];
    const hit = this.c2iCache.get(key);
    if (hit !== undefined) return hit;
    if (!this.cells) {
      this.cells = new Map();
      this.entries.forEach((e, i) => { const k = cell4(e); this.cells!.set(k, [...(this.cells!.get(k) ?? []), i]); });
    }
    const rep: RGB = [(c[0] >> 4) * 0x11, (c[1] >> 4) * 0x11, (c[2] >> 4) * 0x11];
    let best = this.index(rep), bestD = dist(this.rgb(best), c);
    for (const i of this.cells.get(cell4(c)) ?? []) {
      const d = dist(this.rgb(i), c);
      if (d < bestD) { bestD = d; best = i; }
    }
    this.c2iCache.set(key, best);
    return best;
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
