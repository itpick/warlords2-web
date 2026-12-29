// The tiles for the terrain classes, painted before the roads are laid (PPC FUN_100a49cc).
// Tile numbers come from the tables in dat.
import { Gen, MAP_W } from './gen';
import { scatterAround, terrainFlag } from './core';
import { checker, eachCell, neighbourMask, setTile, tileAt } from './roads-util';

/** PPC FUN_100a3acc: the tiles of every class but those 100a40bc shapes by neighbours. */
function baseTiles(g: Gen): void {
  eachCell((x, y) => {
    const f = checker(x, y), o = y * MAP_W + x, c = g.map.s8(0x34a + o), t = tileAt(x, y);
    if (c === 10 && g.map.s8(0x2da + o) !== 10 && g.map.s8(0x349 + o) !== 10 && x > 0 && y > 0) {
      const base = g.dat.s16(0x6e4);
      g.tiles.set8(t, base);
      g.tiles.set8(t + 2, base + 1);
      g.tiles.set8(t + 0xe0, base + 0x10);
      g.tiles.set8(t + 0xe2, base + 0x11);
    } else if (c === 11) {
      g.tiles.set8(t, g.dat.s16(0x724 + f * 2));
    } else if (c !== 10) {
      g.tiles.set8(t, g.dat.s16(0x464 + c * 64 + f * 2));
    }
  });
  // the 8 sites in the scenario record (+0x812, 32 bytes each)
  for (let i = 0; i < 8; i++) {
    setTile(g, g.gs.s16(0x812 + i * 32), g.gs.s16(0x814 + i * 32), g.dat.s16(0x728));
  }
}

/** PPC FUN_100a40bc: water, forest, hills, mountains and marsh shaped by their neighbours.
 *  A negative entry in the shape table is a neighbourhood with no edge tile. */
function shapeTiles(g: Gen): void {
  const flag = terrainFlag(g);
  const shape = (x: number, y: number, classes: number[]): number => {
    const mask = neighbourMask(g, x, y, (nx, ny) => classes.includes(g.cls(nx, ny)), true);
    return g.dat.s8(0x264 + mask);
  };
  const paint = (x: number, y: number, table: number): void => setTile(g, x, y, g.dat.s16(table + checker(x, y) * 2));
  // water (PPC 100a3d64)
  eachCell((x, y) => {
    const c = g.cls(x, y);
    if (c !== 2 && c !== 3) return;
    const v = shape(x, y, [1, 2, 3]);
    if (v < 0) {
      g.setCls(x, y, 8);
      paint(x, y, 0x664);
      scatterAround(g, x, y);
      const o = tileAt(x, y) + 1;
      g.tiles.set8(o, g.tiles.u8(o) & 0x7f);
    } else {
      g.setCls(x, y, 2);
      paint(x, y, 0x4e4 + v * 4);
    }
  });
  // class 4 (PPC 100a3e44)
  eachCell((x, y) => {
    if (g.cls(x, y) !== 4) return;
    const v = shape(x, y, [4]);
    if (v >= 0) { paint(x, y, 0x564 + v * 4); g.setCls(x, y, 4); }
    else if (g.dice(1, 10, 0) <= 5) { paint(x, y, 0x624); g.setCls(x, y, 7); }
    else paint(x, y, 0x598);
  });
  // class 6 (PPC 100a3f14)
  eachCell((x, y) => {
    if (g.cls(x, y) !== 6) return;
    const v = shape(x, y, [6]);
    if (v >= 0) { paint(x, y, 0x5e4 + v * 4); g.setCls(x, y, 6); }
    else if (flag) { paint(x, y, 0x5a4); g.setCls(x, y, 5); }
    else { paint(x, y, 0x624); g.setCls(x, y, 7); }
  });
  // class 5 (PPC 100a3fe4)
  eachCell((x, y) => {
    if (g.cls(x, y) !== 5) return;
    const v = shape(x, y, [5, 6]);
    if (v >= 0) { paint(x, y, 0x5a4 + v * 4); g.setCls(x, y, 5); }
    else if (g.dice(1, 10, 0) <= 5) { paint(x, y, 0x624); g.setCls(x, y, 7); }
    else { g.setCls(x, y, 5); paint(x, y, 0x498 + 5 * 64); }
  });
  // class 8
  eachCell((x, y) => {
    if (g.cls(x, y) !== 8) return;
    if (g.dice(1, 10, 0) <= 6) paint(x, y, 0x664);
    else setTile(g, x, y, g.dat.s16(0x664 + g.dice(1, 4, 0) * 4));
    g.setCls(x, y, 8);
  });
}

/** PPC FUN_100a49cc (the shaping runs twice). */
export function terrainTiles(g: Gen): void {
  baseTiles(g);
  shapeTiles(g);
  shapeTiles(g);
}
