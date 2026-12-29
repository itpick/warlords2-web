// The random map generator (PPC FUN_100517f8 and what it calls), ported function by function.
// The original works on five big-endian memory blocks; they keep its layout here so that every
// phase can be compared byte for byte with the original run in an emulator
// (warlords2-decompile/tools/random_map_oracle).
import { dice, random, type RngState } from '../rng';

export const MAP_W = 112, MAP_H = 156;

/** A big-endian memory block, read and written at the original's byte offsets. */
export class Mem {
  readonly v: DataView;
  constructor(readonly b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength); }
  static alloc(n: number): Mem { return new Mem(new Uint8Array(n)); }
  u8(o: number): number { return this.v.getUint8(o); }
  s8(o: number): number { return this.v.getInt8(o); }
  s16(o: number): number { return this.v.getInt16(o); }
  u16(o: number): number { return this.v.getUint16(o); }
  s32(o: number): number { return this.v.getInt32(o); }
  u32(o: number): number { return this.v.getUint32(o); }
  set8(o: number, n: number): void { this.v.setUint8(o, n & 0xff); }
  set16(o: number, n: number): void { this.v.setUint16(o, n & 0xffff); }
  set32(o: number, n: number): void { this.v.setUint32(o, n >>> 0); }
}

/** The game files the generator reads. */
export type GenResources = {
  dat1010: Uint8Array;     // 'DAT ' 1010 "RANDOM": the parameter block followed by the map work area
  scn30000: Uint8Array;    // the terrain set's 'SCN ' 30000 scenario template
  armytype: Uint8Array; terrinfo: Uint8Array; string: Uint8Array; error: Uint8Array; file: Uint8Array;
};

export const SIZE = { dat: 0x5dd6, map: 0x478a, tiles: 0x8880, rd: 0x4440, gs: 0x2fcc };

export class Gen {
  /** *TOC-0x2ac: sizes, counts, direction offsets (first part of DAT 1010). */
  readonly dat: Mem;
  /** *TOC-0x2b0: the work map; terrain class bytes at 0x34a + y*112 + x. */
  readonly map: Mem;
  /** *TOC-0x548: the MAP tile words, 0xe0 bytes a row. */
  readonly tiles = Mem.alloc(SIZE.tiles);
  /** *TOC-0x54c: the RD (road) bytes, 0x70 a row. */
  readonly rd = Mem.alloc(SIZE.rd);
  /** *TOC-0x544: the scenario record. */
  readonly gs = Mem.alloc(SIZE.gs);
  readonly rng: RngState;

  constructor(readonly res: GenResources, seed: number) {
    this.dat = Mem.alloc(SIZE.dat);      // filled by loadRandom (setup.ts)
    this.map = Mem.alloc(SIZE.map);
    this.rng = { rng: seed, rngCalls: 0 };
  }

  /** PPC FUN_1005f230. */
  dice(n: number, sides: number, add = 0): number { return dice(this.rng, n, sides, add); }
  /** Toolbox Random(). */
  random(): number { return random(this.rng); }

  /** The work map's terrain class (signed byte). */
  cls(x: number, y: number): number { return this.map.s8(0x34a + y * MAP_W + x); }
  setCls(x: number, y: number, c: number): void { this.map.set8(0x34a + y * MAP_W + x, c); }
  /** The 8 neighbour offsets (dat +0xbc: dx, dy shorts). */
  dx(d: number): number { return this.dat.s16(0xbc + d * 4); }
  dy(d: number): number { return this.dat.s16(0xbe + d * 4); }
}
