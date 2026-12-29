// Cell accessors and small helpers the road phases share.
import { Gen, MAP_W, MAP_H } from './gen';
import { inBounds } from './core';

/** Byte offset of a cell's tile word; its first byte is the tile number. */
export const tileAt = (x: number, y: number): number => y * 0xe0 + x * 2;

/** The terrain kind (scenario table +0x711) of the tile at a byte offset of the tile buffer. */
export function kindAt(g: Gen, o: number): number {
  // the original can read just outside the buffer at the map's corner
  const t = o >= 0 && o < g.tiles.b.length ? g.tiles.u8(o) : 0;
  return g.gs.s8(0x711 + t);
}
export const kind = (g: Gen, x: number, y: number): number => kindAt(g, tileAt(x, y));

export const setTile = (g: Gen, x: number, y: number, t: number): void => g.tiles.set8(tileAt(x, y), t);

/** The road number: the low 5 bits of the RD byte. */
export const road = (g: Gen, x: number, y: number): number => g.rd.u8(y * MAP_W + x) & 0x1f;
export const setRoad = (g: Gen, x: number, y: number, n: number): void => {
  const o = y * MAP_W + x;
  g.rd.set8(o, (g.rd.u8(o) & 0xe0) | (n & 0x1f));
};

/** PPC FUN_1000a884: the truncated straight-line distance. */
export function distance(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x1 - x2, dy = y1 - y2;
  return Math.trunc(Math.sqrt(dx * dx + dy * dy));
}

export const cityCount = (g: Gen): number => g.gs.s16(0x1602);
export const cityX = (g: Gen, i: number): number => g.gs.s16(0x1604 + i * 0x42);
export const cityY = (g: Gen, i: number): number => g.gs.s16(0x1606 + i * 0x42);

/** 1 on the cells where x + y is even: picks between two looks of a tile. */
export const checker = (x: number, y: number): number => ((x + y) & 1 ? 0 : 1);

/** A mask of the 8 directions where `hit` holds; `table` is the dx/dy table's offset in dat. */
export function neighbourMask(g: Gen, x: number, y: number, hit: (x: number, y: number) => boolean,
  offMap: boolean, table = 0xbc): number {
  let m = 0;
  for (let d = 0; d < 8; d++) {
    const nx = x + g.dat.s16(table + d * 4), ny = y + g.dat.s16(table + 2 + d * 4);
    if (inBounds(nx, ny) ? hit(nx, ny) : offMap) m |= 1 << d;
  }
  return m;
}

export function eachCell(fn: (x: number, y: number) => void): void {
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) fn(x, y);
}
