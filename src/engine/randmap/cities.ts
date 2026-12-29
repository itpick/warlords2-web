// City sites, ruins, city records and capitals of the random map generator.
// City records are 66 bytes from gs +0x1604 (count at +0x1602); ruins are 32 bytes from
// gs +0x812 (count at +0x810); the 8 sides are 20 bytes from gs +0x00.
import { Gen, MAP_W, MAP_H } from './gen';
import { nextTo } from './core';
import { cstr, sprintf, strcpy } from './citiesUnits';

export { cityDefenceAndProduction } from './citiesDefence';

/** PPC FUN_100a6708: the cities already on the map (class 10, top left cell) become records. */
function collectCities(g: Gen): void {
  const { dat, gs } = g;
  for (let x = 0; x < MAP_W; x++) {
    for (let y = 0; y < MAP_H; y++) {
      const o = 0x34a + y * MAP_W + x;
      if (g.map.s8(o) !== 10 || g.map.s8(o - MAP_W) === 10 || g.map.s8(o - 1) === 10) continue;
      dat.set16(0xa84, dat.s16(0xa84) + 1);
      const n = gs.s16(0x1602);
      gs.set16(0x1604 + n * 66, x);
      gs.set16(0x1606 + n * 66, y);
      gs.set16(0x1602, n + 1);
    }
  }
}

/** The four cells of a city (the tables at 0x2002c480 and 0x2002c488). */
const CITY_DX = [0, 1, 0, 1], CITY_DY = [0, 0, 1, 1];

/** PPC FUN_100a67e0: one more 2x2 city at a random free place. The first four free places found
 *  that are not on the shore (next to class 3) are passed over. */
function placeCity(g: Gen): void {
  let inland = 0, x: number, y: number;
  for (;;) {
    x = g.dice(1, 0x66, 5);
    y = g.dice(1, 0x92, 5);
    let free = true;
    for (let i = 0; i < 4; i++) {
      const cx = x + CITY_DX[i]!, cy = y + CITY_DY[i]!;
      if ([3, 2, 10, 6, 5].includes(g.cls(cx, cy))) free = false;
      if (nextTo(g, cx, cy, 10)) free = false;
      if (nextTo(g, cx + 1, cy + 1, 10)) free = false;
      if (nextTo(g, cx - 1, cy - 1, 10)) free = false;
    }
    if (!free) continue;
    if (inland >= 4) break;
    if (nextTo(g, x, y, 3) || nextTo(g, x + 1, y, 3) || nextTo(g, x, y + 1, 3) || nextTo(g, x + 1, y + 1, 3)) break;
    inland++;
  }
  const n = g.gs.s16(0x1602);
  g.gs.set16(0x1604 + n * 66, x);
  g.gs.set16(0x1606 + n * 66, y);
  g.gs.set16(0x1602, n + 1);
  for (let i = 0; i < 4; i++) g.setCls(x + CITY_DX[i]!, y + CITY_DY[i]!, 10);
}

/** PPC FUN_100a6ae8: place city sites until there are dat +0x2a of them. */
export function citySites(g: Gen): void {
  g.gs.set16(0x1602, 0);
  collectCities(g);
  // The original also (re)loads the army type summary here (FUN_10025f98); we derive it from
  // the resource where it is used.
  for (let i = g.dat.s16(0xa84); i < g.dat.s16(0x2a); i++) placeCity(g);
}

/** PPC FUN_100a6b68: a random free cell of class `cls`, taking the 16 sectors of the map in turn.
 *  `turn` is the original's global at 0x2002c490 (-1 = not started). */
function ruinSite(g: Gen, cls: number, turn: { n: number }): [number, number] {
  if (turn.n === -1) turn.n = g.dice(1, 16, -1);
  const x0 = Math.trunc(((turn.n % 4) * 112) / 4) + 4, x1 = x0 + 20;
  const y0 = Math.trunc((Math.trunc(turn.n / 4) * 156) / 4) + 4, y1 = y0 + 31;
  const clear = (x: number, y: number): boolean =>
    g.cls(x, y) === cls && !nextTo(g, x, y, 10) && !nextTo(g, x, y, 11);
  let x = 0, y = 0, found = false;
  for (let i = 0; i < 50 && !found; i++) {
    x = g.dice(1, x1 - x0, x0 - 1);
    y = g.dice(1, y1 - y0, y0 - 1);
    found = clear(x, y) && !nextTo(g, x - 3, y, 11) && !nextTo(g, x + 3, y, 11)
      && !nextTo(g, x, y - 3, 11) && !nextTo(g, x, y + 3, 11);
  }
  const anywhere = (): void => { x = g.dice(1, 0x66, 5); y = g.dice(1, 0x92, 5); };
  for (let i = 0; i < 50 && !found; i++) { anywhere(); found = clear(x, y); }
  if (!found) {
    anywhere();   // drawn and thrown away
    for (let i = 0; i < 50 && !found; i++) { anywhere(); found = g.cls(x, y) !== 10 && g.cls(x, y) !== 11; }
  }
  turn.n = (turn.n + 1) % 16;
  return [x, y];
}

/** PPC FUN_100a6f38: the 40 ruins and temples, with their names and descriptions. */
export function ruins(g: Gen): void {
  const { dat, gs } = g;
  const turn = { n: -1 };
  gs.set16(0x810, 40);
  for (let i = 0; i < 40; i++) {
    gs.set16(0x814 + i * 32, -1);
    gs.set16(0x812 + i * 32, -1);
  }
  for (let i = 0; i < gs.s16(0x810); i++) {
    const [x, y] = ruinSite(g, 7, turn);
    const r = 0x812 + i * 32;
    gs.set16(r, x);
    gs.set16(r + 2, y);
    g.setCls(x, y, 11);
    let text: Uint8Array;
    if (gs.s8(r + 0x18) !== 1) {
      const a = g.dice(1, dat.s16(0xed2), -1), b = g.dice(1, 10, -1), c = g.dice(1, 10, -1);
      const word = sprintf('%s%s', cstr(dat.b, 0xf38 + c * 10), cstr(dat.b, 0xf9c + b * 10));
      // the name template is itself the format string
      const template = String.fromCharCode(...cstr(dat.b, 0xed4 + a * 20));
      strcpy(gs, r + 4, sprintf(template, word));
      text = sprintf('#%03d|%s is|inhabited by monsters and|full of treasure!|\r', i, cstr(gs.b, r + 4));
    } else {
      const a = g.dice(1, 10, -1);
      strcpy(gs, r + 4, sprintf('%s Temple', cstr(dat.b, 0x1000 + a * 10)));
      text = sprintf('#%03d|The %s can bless your|armies or give you|quests|\r', i, cstr(gs.b, r + 4));
    }
    strcpy(dat, 0x3e96 + dat.s16(0x1066), text);
    dat.set16(0x1066, dat.s16(0x1066) + text.length);
  }
}

/** PPC FUN_100a7248: a city record for every city corner tile (tile byte 0x60) on the map. */
export function cityRecords(g: Gen): void {
  const { gs } = g;
  let n = 0;
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (g.tiles.u8(y * 0xe0 + x * 2) !== 0x60) continue;
      const c = n * 66;
      gs.set16(0x1604 + c, x);
      gs.set16(0x1606 + c, y);
      gs.set8(0x1619 + c, 15);
      gs.set8(0x1618 + c, g.dice(1, 3, 2));
      n++;
    }
  }
  gs.set16(0x1602, n);
}

/** PPC FUN_100a7344: a random city in side `k`'s eighth of the map (the last draw after 202). */
function cityInSector(g: Gen, k: number): number {
  const left = (k % 4) * 28, top = Math.trunc(k / 4) * 78;
  let c = 0;
  for (let i = 0; i < 202; i++) {
    c = g.dice(1, g.gs.s16(0x1602), -1);
    const x = g.gs.s16(0x1604 + c * 66), y = g.gs.s16(0x1606 + c * 66);
    if (x >= left && x < left + 28 && y >= top && y < top + 78) break;
  }
  return c;
}

/** PPC FUN_1002be50: the city whose 2x2 squares cover (x, y), or -1. */
export function cityAt(g: Gen, x: number, y: number): number {
  for (let i = 0; i < g.gs.s16(0x1602); i++) {
    const cx = g.gs.s16(0x1604 + i * 66), cy = g.gs.s16(0x1606 + i * 66);
    if ((cx === x || cx === x - 1) && (cy === y || cy === y - 1)) return i;
  }
  return -1;
}

/** PPC FUN_100a7480: the capital's tiles get its side's colours. */
function capitalTiles(g: Gen, x: number, y: number, side: number): void {
  const t = side < 6 ? 0x62 + side * 2 : 0x80 + side * 2 - 12;
  const o = y * 0xe0 + x * 2;
  g.tiles.set8(o, t);
  g.tiles.set8(o + 2, t + 1);
  g.tiles.set8(o + 0xe0, t + 0x10);
  g.tiles.set8(o + 0xe2, t + 0x11);
}

/** PPC FUN_100a7544: a capital for each side, in a random order of map eighths. The original's
 *  test for a well spaced capital (x >= 64 and x <= 48) can never pass, so nine rounds of 100
 *  draws are thrown away and the tenth takes whatever comes last. */
function capitals(g: Gen): void {
  const { dat, gs } = g;
  let round = 0;
  const taken = new Array<boolean>(8);
  let placed = 0;
  do {
    round++;
    taken.fill(false);
    for (let i = 0; i < 8; i++) {
      gs.set16(0x18a + i * 20, -100);
      gs.set16(0x18c + i * 20, -100);
    }
    for (placed = 0; placed < 8; placed++) {
      let k: number;
      do { k = g.dice(1, 8, -1); } while (taken[k]);
      taken[k] = true;
      let c = 0;
      for (let i = 0; i < 100; i++) c = cityInSector(g, k);
      if (round < 10) break;
      dat.set16(0x1d72 + k * 2, dat.s16(0x1d62 + placed * 2));
      gs.set16(0x18a + placed * 20, gs.s16(0x1604 + c * 66));
      gs.set16(0x18c + placed * 20, gs.s16(0x1606 + c * 66));
    }
  } while (placed < 8);
  for (let side = 0; side < 8; side++) {
    const c = cityAt(g, gs.s16(0x18a + side * 20), gs.s16(0x18c + side * 20));
    gs.set8(0x1619 + c * 66, side);
    capitalTiles(g, gs.s16(0x1604 + c * 66), gs.s16(0x1606 + c * 66), side);
  }
}

/** PPC FUN_100ab22c: one of five names for each side. */
function factionNames(g: Gen): void {
  for (let side = 0; side < 8; side++) {
    const r = g.dice(1, 5, -1);
    strcpy(g.gs, side * 20, cstr(g.dat.b, 0x764 + side * 100 + r * 20));
  }
}

/** PPC FUN_100ab2c4: each side's starting gold. */
function startingGold(g: Gen): void {
  for (let side = 0; side < 8; side++) g.gs.set16(0x186 + side * 20, g.dice(3, 50, 20));
}

/** PPC FUN_100ab334: capitals (FUN_100a7544), faction names (FUN_100ab22c), gold (FUN_100ab2c4). */
export function capitalsNamesGold(g: Gen): void {
  capitals(g);
  factionNames(g);
  startingGold(g);
}

