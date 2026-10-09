// The free roamer's target and ruin visit, and the site search's searched test, as the PPC
// reads them (FUN_10019174, FUN_10019a40 / FUN_10016bc0, FUN_10013a10).
import { describe, expect, test } from 'vitest';
import { roamTarget, roamRuin, aiSearchSite } from '../../src/engine/aiRoam';
import { initAIBlock, syncAIOrders, aiStep0, aiStep7 } from '../../src/engine/ai';
import { terrainAt } from '../../src/engine/terrain';
import { MAP_W } from '../../src/data/scenario';
import { S } from '../../src/data/units';
import { turn1, addRecord } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const FOG = 2184;

function ready(w: World, s: GameState, p: number): GameState {
  const t = structuredClone(s);
  t.players[p]!.human = false;
  initAIBlock(t, p);
  syncAIOrders(t);
  aiStep0(t, w, p);
  aiStep7(t, w, p);
  return t;
}

/** A copy of the world whose road map the test may edit. */
const withRoads = (w: World): World => ({ ...w, scenario: { ...w.scenario, roads: w.scenario.roads.slice() } });

/** A land walker that neither flies nor climbs hills. */
function walker(w: World): number {
  for (let t = 0; t < 28; t++) {
    const st = w.units[t]?.stats;
    if (st && st[S.FLY] === 0 && st[S.HILLS] === 0 && st[S.NAVAL] === 0 && (st[S.MOVE]! & 0xff) > 0) return t;
  }
  throw new Error('no walker');
}

/** A hills tile (terrain 5) with no road, its 11x11 surround on the map, no city or ruin in it. */
function hillsSpot(w: World, s: GameState): { x: number; y: number } {
  for (let y = 8; y < 148; y++)
    for (let x = 8; x < 104; x++) {
      if (terrainAt(s, w, x, y) !== 5 || (w.scenario.roads[y * MAP_W + x]! & 0x1f)) continue;
      let clean = true;
      for (let dy = -6; dy <= 6 && clean; dy++)
        for (let dx = -6; dx <= 6; dx++) {
          const t = terrainAt(s, w, x + dx, y + dy);
          if (t === 10 || t === 11) { clean = false; break; }
        }
      if (clean) return { x, y };
    }
  throw new Error('no hills tile');
}

describe('AIRoamTarget (PPC FUN_10019174): the frontier tile', () => {
  test('a hills tile with a road is open to a walker and scores the road\'s +200: it is the target', () => {
    const { w: w0, s } = turn1();
    const w = withRoads(w0);
    const t = ready(w, s, 1);
    t.options.hiddenMap = true;
    t.fogExplored.fill(0, FOG, 2 * FOG);              // side 1 has seen nothing
    const h = hillsSpot(w, t);
    const rec = addRecord(t, w, 1, h.x - 3, h.y - 2, [walker(w)]);
    syncAIOrders(t);
    // without the road the hills tile is closed to a walker
    const before = structuredClone(t);
    const r0 = roamTarget(before, w, 1, rec);
    expect(r0.t).not.toEqual({ x: h.x, y: h.y });
    // with a road it opens and the +200 makes it the best: every other frontier tile here scores
    // at most 10 + 2*7 + 7 + 90 + 100 = 221, the road tile at least 90 + 200 = 290
    w.scenario.roads[h.y * MAP_W + h.x] = 1;
    const r1 = roamTarget(t, w, 1, rec);
    expect(r1.t).toEqual({ x: h.x, y: h.y });
  });
});

describe('AIRoamRuin (PPC FUN_10019a40)', () => {
  function ruinWithHero(): { w: World; t: GameState; si: number; h: number } {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const si = t.cities.findIndex((c, i) => c.sType >= 3 && c.site.kind !== 0 && c.site.searchable && !c.site.guardian &&
      terrainAt(t, w, c.x, c.y) === 11 && ![5, 6, 2, 10, 11].includes(terrainAt(t, w, c.x - 1, c.y)) &&
      !t.armies.some(a => (a.x === c.x - 1 || a.x === c.x) && a.y === c.y) && i >= 0);
    const site = t.cities[si]!;
    const h = addRecord(t, w, 1, site.x - 1, site.y, [0x1c]);
    t.armies[h]!.mp = 10;
    syncAIOrders(t);
    return { w, t, si, h };
  }
  test('another side\'s owner nibble on the ruin tile (no army there) keeps the roamer away', () => {
    const { w, t, si, h } = ruinWithHero();
    const c = t.cities[si]!;
    t.tileFlags[c.y * MAP_W + c.x] = (t.tileFlags[c.y * MAP_W + c.x]! & 0xf0) | 3;
    expect(roamRuin(t, w, 1, h, c.x, c.y, [])).toBe(false);
    expect([t.armies[h]!.x, t.armies[h]!.y]).toEqual([c.x - 1, c.y]);
  });
  test('the neutral nibble lets the hero go: it reaches the ruin and searches it', () => {
    const { w, t, si, h } = ruinWithHero();
    const c = t.cities[si]!;
    t.tileFlags[c.y * MAP_W + c.x] = (t.tileFlags[c.y * MAP_W + c.x]! & 0xf0) | 0x0f;
    expect(roamRuin(t, w, 1, h, c.x, c.y, [])).toBe(true);
    expect(t.tileFlags[c.y * MAP_W + c.x]! & 0x40).toBe(0x40);
  });
  test('a ruin whose tile carries the searched bit is no target (FUN_10016bc0), whatever its record says', () => {
    const { w, t, si, h } = ruinWithHero();
    const c = t.cities[si]!;
    t.tileFlags[c.y * MAP_W + c.x] = t.tileFlags[c.y * MAP_W + c.x]! | 0x40;
    expect(c.site.searchable).toBeTruthy();
    expect(roamRuin(t, w, 1, h, c.x, c.y, [])).toBe(false);
  });
});

describe('AISearchSite (PPC FUN_10013a10): the searched test is the tile\'s bit', () => {
  test('a hero on a ruin whose tile is marked searched does nothing (2, no XP)', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const si = t.cities.findIndex(c => c.sType >= 3 && c.site.kind !== 0 && c.site.searchable && terrainAt(t, w, c.x, c.y) === 11);
    const site = t.cities[si]!;
    t.tileFlags[site.y * MAP_W + site.x] = t.tileFlags[site.y * MAP_W + site.x]! | 0x40;
    const h = addRecord(t, w, 1, site.x, site.y, [0x1c]);
    t.armies[h]!.mp = 10;
    syncAIOrders(t);
    expect(aiSearchSite(t, w, 1, h, si, [])).toBe(2);
    expect(t.armies[h]!.xp[0]).toBe(0);
    expect(site.site.searchable).toBeTruthy();
  });
});
