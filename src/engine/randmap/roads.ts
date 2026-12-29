// Roads, bridges, road tiles and signposts (PPC FUN_100aafb8, 100a4ae8, 100a4e0c).
import { Gen, MAP_W, MAP_H } from './gen';
import { nextTo } from './core';
import { PathFinder, step } from './roads-path';
import { terrainTiles } from './roads-terrain';
import { checker, cityCount, cityX, cityY, distance, eachCell, kind, neighbourMask, road, setRoad, setTile, tileAt }
  from './roads-util';

const SITES = 50;

/** The phase's scratch record (a 0x2bc byte handle in the original). */
class Sites {
  readonly x = new Int16Array(SITES).fill(-1);
  readonly y = new Int16Array(SITES).fill(-1);
  readonly fix = new Int16Array(SITES).fill(-1);
  readonly placed = new Int16Array(SITES);
  /** distance to the nearest city, and to the nearest placed site */
  readonly toCity = new Int16Array(SITES).fill(-1);
  readonly toPlaced = new Int16Array(SITES).fill(-1);
  /** cities a road already serves */
  readonly linked = new Uint8Array(100);
}

/** PPC FUN_100a9d34 (bridges, n listed sites, 10 from any placed one) and 100aa3dc (every
 *  filled slot, no minimum): the next site to place, favouring ones near cities. */
function nextSite(g: Gen, s: Sites, n: number, minGap: number, filled: (i: number) => boolean): number {
  if (s.toCity[0] === -1) {
    for (let i = n - 1; i >= 0; i--) {
      if (!filled(i)) continue;
      let best = 10000;
      for (let c = cityCount(g) - 1; c >= 0; c--) best = Math.min(best, distance(s.x[i]!, s.y[i]!, cityX(g, c), cityY(g, c)));
      s.toCity[i] = best;
    }
  }
  for (let i = n - 1; i >= 0; i--) {
    if (s.placed[i] || !filled(i)) continue;
    let best = 10000;
    for (let j = n - 1; j >= 0; j--) {
      if (s.placed[j]) best = Math.min(best, distance(s.x[i]!, s.y[i]!, s.x[j]!, s.y[j]!));
    }
    s.toPlaced[i] = best;
  }
  let pick = -1, score = -1;
  for (let i = n - 1; i >= 0; i--) {
    if (s.placed[i] || !filled(i) || (minGap > 0 && s.toPlaced[i]! < minGap)) continue;
    const v = Math.max(0, 30 - s.toCity[i]!) + g.dice(1, 15, 1);
    if (v > score) { score = v; pick = i; }
  }
  return pick;
}

/** PPC FUN_100a9ce0. */
const isGround = (g: Gen, x: number, y: number): boolean => [7, 4, 5].includes(g.map.s8(0x34a + y * MAP_W + x));

/** PPC FUN_100a9f78: finds the straight river stretches and bridges some of them. */
function bridges(g: Gen, s: Sites): void {
  const tile = (x: number, y: number): number => g.tiles.u8(tileAt(x, y));
  let n = 0;
  for (let y = 1; y < 0x9a; y++) {
    for (let x = 1; x < 0x6e; x++) {
      const t = tile(x, y);
      const found = ((t === 0x26 || t === 0x16) && (tile(x + 1, y) === 0x28 || tile(x + 1, y) === 0x18))
        || ((t === 0x21 || t === 0x11) && (tile(x, y + 1) === 0x24 || tile(x, y + 1) === 0x14));
      // only tile 0x26 ever qualifies
      if (!found || t !== 0x26) continue;
      const ok = (isGround(g, x - 1, y) && isGround(g, x + 2, y)) || (isGround(g, x, y - 1) && isGround(g, x, y + 2));
      if (ok && n < SITES) { s.x[n] = x; s.y[n] = y; s.fix[n] = 1; n++; }
    }
  }
  if (n === 0) return;
  const setMap = (x: number, y: number): void => g.map.set8(0x34a + y * MAP_W + x, 1);
  for (let i = nextSite(g, s, n, 10, () => true); i !== -1; i = nextSite(g, s, n, 10, () => true)) {
    s.placed[i] = 1;
    const x = s.x[i]!, y = s.y[i]!;
    if (s.fix[i]) {
      setTile(g, x, y, 0x85);
      setTile(g, x + 1, y, 0x86);
      setMap(x + 1, y);
      setMap(x, y);
      setRoad(g, x + 2, y, 1);
      setRoad(g, x - 1, y, 1);
    } else {
      setTile(g, x, y, 0x84);
      setTile(g, x, y + 1, 0x94);
      setMap(x, y + 1);
      setMap(x, y);
      setRoad(g, x, y + 2, 1);
      setRoad(g, x, y - 1, 1);
    }
  }
}

/** PPC FUN_100aa60c: up to 10 crossing marks (tile word bit 0x800000) on straight shores. */
function crossings(g: Gen, s: Sites): void {
  const sea = (x: number, y: number): boolean => x < 0 || y < 0 || x >= MAP_W || y >= MAP_H || g.cls(x, y) === 2;
  // the direction that must be open water, by shore tile 0x20..0x25
  const out: [number, number][] = [[-1, 0], [0, -1], [1, 0], [-1, 0], [0, 1], [1, 0]];
  for (let y = 1; y < 0x9a; y++) {
    for (let x = 1; x < 0x6e; x++) {
      if (g.dice(1, 2, -1) !== 0) continue;
      const d = out[g.tiles.u8(tileAt(x, y)) - 0x20];
      if (!d || ![1, 2, 3].every(k => sea(x + d[0] * k, y + d[1] * k))) continue;
      // PPC 100aa344: at least 15 from every listed site
      let near = 10000;
      for (let i = SITES - 1; i >= 0; i--) {
        if (s.x[i] !== -1) near = Math.min(near, distance(x, y, s.x[i]!, s.y[i]!));
      }
      const free = s.x.indexOf(-1);
      if (near >= 15 && free !== -1) { s.x[free] = x; s.y[free] = y; }
    }
  }
  s.toCity[0] = -1;
  const filled = (i: number): boolean => s.x[i] !== -1;
  let i = nextSite(g, s, SITES, 0, filled);
  for (let n = 0; i !== -1 && n < 10; n++) {
    s.placed[i] = 1;
    const o = tileAt(s.x[i]!, s.y[i]!) + 1;
    g.tiles.set8(o, g.tiles.u8(o) | 0x80);
    i = nextSite(g, s, SITES, 0, filled);
  }
}

/** PPC FUN_100aa938. */
function placeSites(g: Gen, s: Sites): void {
  bridges(g, s);
  for (let i = 0; i < SITES; i++) {
    if (!s.placed[i]) for (const a of [s.x, s.y, s.fix, s.toCity, s.toPlaced]) a[i] = -1;
  }
  crossings(g, s);
}

/** PPC FUN_100aa9f4: a random city no road serves and a partner 30 to 70 away. */
function pickPair(g: Gen, s: Sites): [number, number] | null {
  for (;;) {
    let a = -1;
    for (let tries = 0; tries < 80; tries++) {
      const c = g.dice(1, cityCount(g), -1);
      if (!s.linked[c]) { a = c; break; }
    }
    if (a === -1) return null;
    s.linked[a] = 1;
    let b = -1, score = -1;
    for (let c = cityCount(g) - 1; c >= 0; c--) {
      if (s.linked[c]) continue;
      const d = distance(cityX(g, a), cityY(g, a), cityX(g, c), cityY(g, c));
      if (d < 30 || d > 70) continue;
      const v = g.dice(1, 1000, 0);
      if (v > score) { score = v; b = c; }
    }
    if (b !== -1) { s.linked[b] = 1; return [a, b]; }
  }
}

/** 0x2002c550: the 12 cells round a city's 2x2 block. */
const BESIDE: [number, number][] = [[-1, -1], [0, -1], [1, -1], [2, -1], [2, 0], [2, 1], [2, 2], [1, 2], [0, 2], [-1, 2], [-1, 1], [-1, 0]];

/** PPC FUN_100aab7c: a random ground cell beside the city (8 tries). */
function beside(g: Gen, city: number): [number, number] | null {
  for (let tries = 0; tries < 8; tries++) {
    const [dx, dy] = BESIDE[g.dice(1, 12, -1)]!;
    const x = cityX(g, city) + dx, y = cityY(g, city) + dy;
    if (isGround(g, x, y)) return [x, y];
  }
  return null;
}

/** PPC FUN_100aaed8 and 100aad1c: a road between two cities along the path finder's route. */
function connect(g: Gen, s: Sites, paths: PathFinder, a: number, b: number): void {
  const from = beside(g, a);
  if (!from) return;
  const to = beside(g, b);
  if (!to || (from[0] === to[0] && from[1] === to[1])) return;
  const req = { sx: from[0], sy: from[1], ex: to[0], ey: to[1], path: new Uint8Array(200) };
  if (!paths.find(req)) return;
  const p: [number, number] = [from[0], from[1]];
  for (let k = 0, since = 0; k < 200; k++) {
    since++;
    if (p[0] === to[0] && p[1] === to[1]) break;
    const d = req.path[k]!;
    if (d === 0xff || !step(p, d)) break;
    const [x, y] = p;
    if (![1, 2, 3].includes(g.cls(x, y))) setRoad(g, x, y, 1);
    if (since > 5) {
      // PPC 100aac68: cities the road passes near need no road of their own
      for (let i = cityCount(g) - 1; i >= 0; i--) {
        if (distance(x, y, cityX(g, i), cityY(g, i)) < 10) s.linked[i] = 1;
      }
      since = 0;
    }
  }
}

/** PPC FUN_100aafb8: paints the terrain tiles, places bridges and crossings, lays the roads. */
export function roads(g: Gen): void {
  terrainTiles(g);
  eachCell((x, y) => {
    const o = tileAt(x, y) + 1;
    g.tiles.set8(o, g.tiles.u8(o) & 0x7f);
    setRoad(g, x, y, 0);
  });
  const s = new Sites(), paths = new PathFinder(g);
  placeSites(g, s);
  s.linked.fill(0);
  let steps = 4;
  for (let pair = pickPair(g, s); pair; pair = pickPair(g, s)) {
    // a progress bar tick in the original, but its roll counts
    if (steps < 10 && g.dice(1, 3, -1) === 0) steps++;
    paths.build();
    connect(g, s, paths, pair[0], pair[1]);
  }
  eachCell((x, y) => {
    const c = g.cls(x, y);
    if (c === 10 || c === 11) setRoad(g, x, y, 0);
  });
}

/** PPC FUN_100a4ae8: gives each road cell the shape that fits its neighbours, then adds a few
 *  decorations on straight stretches. */
export function roadShapes(g: Gen): void {
  eachCell((x, y) => {
    if (!road(g, x, y)) return;
    // PPC 100a4a00: neighbours with a road or of kind 1 (a bridge)
    const mask = neighbourMask(g, x, y, (nx, ny) => road(g, nx, ny) !== 0 || kind(g, nx, ny) === 1, false, 0xdc);
    const shape = g.dat.s8(0x364 + mask);
    if (shape >= 0) { setRoad(g, x, y, shape + 1); return; }
    const f = checker(x, y) * 2;
    if (g.dice(1, 10, 0) <= 5) {
      setTile(g, x, y, g.dat.s16(0x624 + f));
      g.setCls(x, y, 7);
    } else setTile(g, x, y, g.dat.s16(0x5d8 + f));
  });
  for (const [from, to] of [[2, 0x11], [1, 0x10]] as const) {
    const n = g.dice(1, 10, 10);
    for (let i = 0; i < n; i++) {
      for (let tries = 0; tries < 10000; tries++) {
        const x = g.dice(1, MAP_W, -1), y = g.dice(1, MAP_H, -1);
        if (road(g, x, y) === from) { setRoad(g, x, y, to); break; }
      }
    }
  }
}

/** 0x2000b0d0. */
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** PPC FUN_1002c970: the compass direction from (x, y) to (tx, ty). */
function bearing(x: number, y: number, tx: number, ty: number): number {
  if (x === tx) return y < ty ? 4 : 0;
  if (y === ty) return x < tx ? 2 : 6;
  return x > tx ? (y > ty ? 7 : 5) : y > ty ? 1 : 3;
}

/** A NUL terminated string's bytes. */
function cstr(b: Uint8Array, o: number): number[] {
  const out: number[] = [];
  while (b[o]) out.push(b[o++]!);
  return out;
}

/** sprintf for the two signpost formats (%s and %d). */
function format(f: number[], args: number[][]): number[] {
  const out: number[] = [];
  let a = 0;
  for (let i = 0; i < f.length; i++) {
    if (f[i] === 0x25 && (f[i + 1] === 0x73 || f[i + 1] === 0x64)) { out.push(...args[a++]!); i++; }
    else out.push(f[i]!);
  }
  return out;
}
const ascii = (s: string): number[] => Array.from(s, c => c.charCodeAt(0));

/** PPC FUN_100a4e0c: puts up 41 to 70 signposts. Returns them as the original saves them,
 *  resource 'SGN ' 10000: a count, then 0x68 byte records of x, y and two lines of text. */
export function signposts(g: Gen): Uint8Array {
  const count = g.dice(1, 30, 40);
  const res = new Uint8Array(count * 0x68 + 2);
  const view = new DataView(res.buffer);
  view.setUint16(0, count, true);
  const dat = g.dat.b;
  let fixed = 0;
  for (let i = 0; i < count; i++) {
    let x: number, y: number;
    do {
      x = g.dice(1, MAP_W, -1);
      y = g.dice(1, MAP_H, -1);
    } while (kind(g, x, y) !== 7 || nextTo(g, x, y, 10) || nextTo(g, x, y, 9) || road(g, x, y));
    g.tiles.set8(tileAt(x, y), 0);
    const e = 2 + i * 0x68;
    view.setUint16(e, x, true);
    view.setUint16(e + 2, y, true);
    if (g.dice(1, 10, 0) <= 3 && fixed < g.dat.s16(0x18b0)) {
      res.set(cstr(dat, 0x18b2 + fixed * 0x3c), e + 4);
      res.set(cstr(dat, 0x18d0 + fixed * 0x3c), e + 0x36);
      fixed++;
      continue;
    }
    // PPC 1002bf64: the nearest city of any kind
    let city = -1, best = 1000;
    for (let c = 0; c < cityCount(g); c++) {
      const d = distance(x, y, cityX(g, c), cityY(g, c));
      if (d < best) { best = d; city = c; }
    }
    const leagues = distance(x, y, cityX(g, city), cityY(g, city)) * 2;
    const dir = bearing(x, y, cityX(g, city), cityY(g, city));
    res.set(format(cstr(dat, 0x1888), [cstr(g.gs.b, 0x1608 + city * 0x42)]), e + 4);
    res.set(format(cstr(dat, 0x189c), [ascii(String(leagues)), ascii(COMPASS[dir]!)]), e + 0x36);
  }
  return res;
}
