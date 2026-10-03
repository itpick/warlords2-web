import { describe, expect, test } from 'vitest';
import { testAssets } from '../util/harness';
import { loadWorld } from '../../src/data/world';
import { scnCities, scnSides, scnSites, scnStandardNames, terrainType, roadTile, tileIndex, T } from '../../src/data/scenario';
import { HERO, S, parseItemDefs } from '../../src/data/units';

const w = loadWorld(testAssets(), 'Erythea Campaign');

describe('Erythea SCN', () => {
  test('sides, gold and capitals (SCN+0x185 player blocks)', () => {
    const s = scnSides(w.scenario.scn);
    expect(s.map(x => x.name)).toEqual(['Sirians', 'Stone Giants', 'White Dwarves', 'Ussyrian Orcs', 'Dark Elves', 'Kingdoms', 'Horse Tribes', 'Lich King']);
    expect(s.every(x => x.used)).toBe(true);
    expect(s.map(x => x.gold)).toEqual([200, 75, 150, 45, 125, 95, 35, 80]);
    expect(s.map(x => [x.capX, x.capY])).toEqual([[86, 8], [48, 121], [42, 86], [14, 137], [103, 64], [41, 48], [85, 70], [18, 20]]);
  });
  test('80 cities; #0 Kuuria, #1 Mirea with its SCN slots', () => {
    const c = scnCities(w.scenario.scn);
    expect(c).toHaveLength(80);
    expect(c[0]!.name).toBe('Kuuria');
    expect(c[1]).toMatchObject({ x: 86, y: 8, name: 'Mirea', owner: 0x0f, slots: [1, 4, 5, 10], income: 38 });
  });
  test('empty slots stay in place as -1, aligned with the per-slot arrays (P7)', () => {
    const c = scnCities(w.scenario.scn);
    expect(c[4]).toMatchObject({ name: 'Myre', slots: [2, 11, -1, -1], turns: [1, 1, 0, 0], strength: [3, 1, 0, 0] });
    expect(c.every(x => [x.slots, x.turns, x.strength, x.move, x.unk26].every(a => a.length === 4))).toBe(true);
  });
  test('sites start with the Lich Temple (type 1)', () => {
    expect(scnSites(w.scenario.scn)[0]).toEqual({ x: 32, y: 7, name: 'Lich Temple', type: 1 });
    expect(scnSites(w.scenario.scn)).toHaveLength(40);
  });
  test('standard names (SCN+0xCE9)', () => {
    const n = scnStandardNames(w.scenario.scn);
    expect(n).toHaveLength(8);
    expect(n[0]).toMatch(/Standard$/);
  });
  test('terrain types and roads around Mirea (SCN+0x710, RD)', () => {
    const sc = w.scenario;
    expect(tileIndex(sc, 86, 8)).toBe(96);
    expect(terrainType(sc, 86, 8)).toBe(T.CITY);
    expect(terrainType(sc, 86, 10)).toBe(T.PLAINS);
    expect(roadTile(sc, 86, 10)).toBe(4);
    expect(terrainType(sc, 86, 11)).toBe(T.MARSH);
    expect(roadTile(sc, 86, 11)).toBe(2);
    expect([87, 88, 89].map(x => [terrainType(sc, x, 11), roadTile(sc, x, 11)])).toEqual([[8, 0], [8, 0], [8, 0]]);
  });
});

describe('Grasslands unit table (DAT 30000, reindexed by sprite)', () => {
  test('standard ids and little-endian stats', () => {
    expect(w.units).toHaveLength(29);
    expect(w.units.every((u, i) => u.id === i)).toBe(true);
    expect(w.units[1]!.name).toBe('Heavy Inf.');
    expect(w.units[1]!.stats.slice(0, 5)).toEqual([3, 2, 5, 8, 300]);
    expect(w.units[4]!.name).toBe('Heavy Cav.');
    expect(w.units[4]!.stats.slice(0, 5)).toEqual([4, 3, 8, 16, 500]);
    expect(w.units[4]!.stats[S.COST]).toBe(8);
    expect(w.units[5]!.name).toBe('Navy');
    expect(w.units[5]!.stats[S.NAVAL]).toBe(1);
    expect(w.units[10]!.stats[S.PRICE]).toBe(500);
    expect(w.units[HERO]!.stats.slice(0, 4)).toEqual([5, 0, 0, 14]);
  });
  test('Sirian hero names (DAT 30010): Sir Gregor is the 4th, male', () => {
    expect(w.heroNames).toHaveLength(8);
    expect(w.heroNames[0]!.slice(0, 4)).toEqual([
      { name: 'Sir Nick', female: false }, { name: 'Sir Roger', female: false },
      { name: 'Sir Ian', female: false }, { name: 'Sir Gregor', female: false }]);
  });
  test('MAPCOLOR is 1200 bytes', () => {
    expect(w.mapColor.length).toBe(1200);
  });
  test('items: 39 ITM entries, underscores read as spaces (PPC FUN_10039180)', () => {
    expect(w.items).toHaveLength(39);
    expect(w.items[0]).toEqual({ name: 'Firesword', type: 1, value: 1 });
    expect(w.items[2]).toEqual({ name: 'Spear of Ank', type: 1, value: 1 });
    expect(w.items[38]).toEqual({ name: 'Horn of Plenty', type: 7, value: 6 });
  });
  test('item names stop at 19 bytes; a non-numeric count throws (PPC FUN_10039180)', () => {
    const line = (n: string) => n.padEnd(20, ' ') + ' 1 2\r\n';
    const enc = (t: string) => new Uint8Array([...t].map(c => c.charCodeAt(0)));
    expect(parseItemDefs(enc('01\r\n' + line('ABCDEFGHIJKLMNOPQRST')))).toEqual([{ name: 'ABCDEFGHIJKLMNOPQRS', type: 1, value: 2 }]);
    expect(() => parseItemDefs(enc('xx\r\n' + line('A')))).toThrow();
  });
});

test('Assets.bin throws on a path not in the manifest', () => {
  expect(() => testAssets().bin('nope.bin')).toThrow();
});

test('cursor 1000 loads with its hotspot', () => {
  const c = testAssets().cursor(1000);
  expect([c.image.width, c.image.height]).toEqual([16, 16]);
  expect(c.hotX).toBeGreaterThanOrEqual(0);
  expect(c.hotX).toBeLessThan(16);
});
