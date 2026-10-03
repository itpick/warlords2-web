import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { tileAt, terrainAt, scenarioTiles } from '../../src/engine/terrain';
import { terrainType, tileIndex } from '../../src/data/scenario';
import { previewPath } from '../../src/engine/move';
import { stackLeadAt } from '../../src/engine/stack';
import { newArmy } from '../../src/engine/armies';
import { buildOverviewBase } from '../../src/ui/game/overview';
import { testAssets } from '../util/harness';

test('newGame copies MAP byte 0 into the state; terrainAt reads it through SCN+0x710', () => {
  const { w, s } = turn1();
  expect(s.tiles).toHaveLength(112 * 156);
  expect(s.tiles).toEqual(scenarioTiles(w.scenario));
  for (const [x, y] of [[86, 8], [87, 14], [0, 0], [111, 155]] as const) {
    expect(tileAt(s, x, y)).toBe(tileIndex(w.scenario, x, y));
    expect(terrainAt(s, w, x, y)).toBe(terrainType(w.scenario, x, y));
  }
});

/** A plains tile without a road near Mirea (a road overrides the terrain cost and the overview colour). */
function plainsNearMirea(w: ReturnType<typeof turn1>['w']): { x: number; y: number } {
  for (let y = 10; y < 14; y++) for (let x = 84; x < 92; x++)
    if ((w.scenario.roads[y * 112 + x]! & 0x1f) === 0 && terrainType(w.scenario, x, y) === 7) return { x, y };
  throw new Error('no plains tile near Mirea');
}

test('the engine moves on the state\'s terrain, not the scenario\'s', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0), f = plainsNearMirea(w);
  expect(previewPath(s, w, [hero], f)).not.toBeNull();
  const t = structuredClone(s);
  let mountain = 0;
  while (w.scenario.scn[0x710 + mountain] !== 6) mountain++;           // a tile index of terrain 6
  t.tiles[f.y * 112 + f.x] = mountain;
  expect(terrainAt(t, w, f.x, f.y)).toBe(6);
  expect(previewPath(t, w, [hero], f)).toBeNull();                     // mountains: cost 0 on foot
});

test('the overview base follows the layer', () => {
  const { w, s } = turn1();
  const a = testAssets(), t = structuredClone(s.tiles), f = plainsNearMirea(w);
  let other = 0;
  while (w.scenario.scn[0x710 + other] !== 2) other++;                 // a water tile index
  t[f.y * 112 + f.x] = other;
  const one = buildOverviewBase(a, w, s.hillPool), two = buildOverviewBase(a, w, s.hillPool, t);
  const px = (b: Uint8Array) => [0, 1, 224, 225].map(d => b[(f.y * 2) * 224 + f.x * 2 + d]);
  expect(px(two)).not.toEqual(px(one));
});

test('new fields: medals, the attacked-by mask, no decision, the last attackers\' types', () => {
  const { s } = turn1();
  expect(newArmy().medals).toEqual([0, 0, 0, 0]);
  expect(s.armies.every(a => a.medals.length === 4)).toBe(true);
  expect(s.cities.every(c => c.attackedBy === 0)).toBe(true);
  expect(s.decision).toBeNull();
  expect(s.lastAttTypes).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
});
