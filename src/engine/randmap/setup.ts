// The steps round the generator proper: loading "RANDOM" and applying the four choices
// (PPC FUN_100517f8), the scenario template (FUN_100a6298, reader FUN_1005668c), the blank map
// (FUN_100515f4) and the saved files (FUN_100a52b8 / FUN_100a6060).
import { Gen, Mem, MAP_W, MAP_H } from './gen';
import { SCN_LAYOUT } from './scnLayout';

/** The dialog's choices, 0..6 each. */
export type MapChoices = { water: number; hills: number; cities: number; forest: number };
export const DEFAULT_CHOICES: MapChoices = { water: 3, hills: 3, cities: 2, forest: 3 };

/** 'DAT ' 1010 is little-endian; the runs below are byte-swapped as shorts or copied as bytes,
 *  in file order. [to the parameter block offset, byte length, shorts?] */
const DAT_RUNS: [number, number, boolean][] = [
  [0, 0x264, true], [0x264, 0x200, false], [0x464, 0x300, true], [0x764, 0x320, false], [0xa84, 2, true],
  [0xa86, 0x44c, false], [0xed2, 2, true], [0xed4, 0x190, false], [0x1064, 4, true], [0x1068, 0x848, false],
  [0x18b0, 2, true], [0x18b2, 0x4b0, false], [0x1d62, 0x1f4, true], [0x1f56, 0x3e80, false],
];

export function loadRandom(g: Gen): void {
  const src = g.res.dat1010;
  let at = 0;
  const copy = (to: Mem, off: number, n: number, shorts: boolean) => {
    if (shorts) for (let i = 0; i < n; i += 2) to.set16(off + i, src[at + i]! | (src[at + i + 1]! << 8));
    else to.b.set(src.subarray(at, at + n), off);
    at += n;
  };
  for (const [off, n, shorts] of DAT_RUNS) copy(g.dat, off, n, shorts);
  copy(g.map, 0, 0x34a, true);
  copy(g.map, 0x34a, 0x4440, false);
}

/** FUN_100517f8: each choice adds its table entry to a generator parameter. */
export function applyChoices(g: Gen, c: MapChoices): void {
  const add = (to: number, table: number, i: number) => g.dat.set16(to, g.dat.s16(to) + g.dat.s16(table + i * 2));
  add(0x2a, 0x6e, c.cities);
  add(0x3c, 0x60, c.forest);
  add(0x36, 0x44, c.hills);
  add(0x34, 0x44, c.hills);
  add(0x38, 0x52, c.water);
  add(0x3a, 0x52, c.water);
}

/** The owner shorts of the eight sides at 0xa0 and 0xb0 are stored 0 <-> 0xff, 0xf <-> 0. */
const isOwner = (o: number) => o >= 0xa0 && o < 0xc0;

export function loadTemplate(g: Gen): void {
  const src = g.res.scn30000;
  let at = 0;
  for (const [kind, off, count] of SCN_LAYOUT) {
    if (kind !== 's') { g.gs.b.set(src.subarray(at, at + count), off); at += count; continue; }
    for (let i = 0; i < count; i++, at += 2) {
      const o = off + i * 2;
      let v = src[at]! | (src[at + 1]! << 8);
      if (isOwner(o)) v = v === 0 ? 0xff : v === 0xf ? 0 : v;
      g.gs.set16(o, v);
    }
  }
  g.gs.set16(0x162, 0);                    // the terrain set: Grasslands
}

export function clearMap(g: Gen): void {
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) g.setCls(x, y, 2);
}

export function writeScn(g: Gen): Uint8Array {
  const out: number[] = [];
  for (const [kind, off, count] of SCN_LAYOUT) {
    if (kind !== 's') { for (let i = 0; i < count; i++) out.push(g.gs.u8(off + i)); continue; }
    for (let i = 0; i < count; i++) {
      const o = off + i * 2;
      let v = g.gs.u16(o);
      if (isOwner(o)) v = v === 0 ? 0xf : v === 0xff ? 0 : v;
      out.push(v & 0xff, v >> 8);
    }
  }
  return Uint8Array.from(out);
}

/** The saved CTY and SPC resources: the description text the generator builds in the block. */
export const cityText = (g: Gen): Uint8Array => g.dat.b.slice(0x1f56, 0x1f56 + g.dat.s16(0x1064));
export const siteText = (g: Gen): Uint8Array => g.dat.b.slice(0x3e96, 0x3e96 + g.dat.s16(0x1066));
