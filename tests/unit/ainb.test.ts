import { describe, expect, test } from 'vitest';
import { encodeSave, decodeSave } from '../../src/engine/save';
import { aiCityReachCost, aiFlood, aiNeighbourBuild, aiNeighbourEnsure, aiNeighbours, aiNeutralNeighbours, AI_NB, NB_ROWS } from '../../src/engine/aiNb';
import { buildFlagGrid, PMODE_GROUND } from '../../src/engine/move';
import { terrainAt } from '../../src/engine/terrain';
import { turn1 } from '../util/game';

describe('the neighbour-table state', () => {
  test('a new game carries 140x6 blanks and nbValid false', () => {
    const { s } = turn1();
    expect(s.nbIdx).toHaveLength(NB_ROWS * AI_NB);
    expect(s.nbDist).toHaveLength(NB_ROWS * AI_NB);
    expect(s.nbIdx.every(b => b === 0xff)).toBe(true);
    expect(s.nbDist.every(d => d === 0)).toBe(true);
    expect(s.nbValid).toBe(false);
  });

  test('a save from before the fields decodes as blanks', () => {
    const { w, s } = turn1();
    const doc = JSON.parse(encodeSave(s)) as { v: number; state: Record<string, unknown> };
    delete doc.state.nbIdx; delete doc.state.nbDist; delete doc.state.nbValid;
    const back = decodeSave(JSON.stringify(doc), w);
    expect(back.nbIdx).toHaveLength(NB_ROWS * AI_NB);
    expect(back.nbIdx.every(b => b === 0xff)).toBe(true);
    expect(back.nbValid).toBe(false);
  });
});

describe('aiCityReachCost (FUN_10020d88)', () => {
  test('the ring walk reads the 12 tiles around the corner; the minimum wins', () => {
    // 4x4 grid; the ring from (1,1) is N,E,E,S,S,S,W,W,W,N,N,N:
    // (1,0)(2,0)(3,0)(3,1)(3,2)(3,3)(2,3)(1,3)(0,3)(0,2)(0,1)(0,0) — the corner
    // itself is NOT on the ring. Every ring tile is 5 except (2,0) at 3.
    const f = new Int16Array(16).fill(5);
    f[1 * 4 + 1] = 0;
    f[0 * 4 + 2] = 3;                       // (2,0): the first E step
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.ok).toBe(true);
    expect(a.cost).toBe(3);
  });

  test('a fully unlabelled ring is not ok and costs the cap 100', () => {
    const f = new Int16Array(16).fill(-1);
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.ok).toBe(false);
    expect(a.cost).toBe(100);
  });

  test('an edge city reads a partial ring (the walk breaks at the map edge)', () => {
    // corner (0,0): N leaves the map at once, so the walk breaks before reading
    // anything — but E (1,0) is read first? No: the first step is N, which is off
    // the map, so ok is false. Place a label on (1,0), reachable by the E steps
    // after the S S S W W W N N N arc... simplest: a corner city reads nothing
    // when the first step leaves the map.
    const f = new Int16Array(16).fill(-1);
    f[0 * 4 + 1] = 7;                       // (1,0): off the first N step's path
    const a = aiCityReachCost(f, 0, 0, 4, 4);
    expect(a.ok).toBe(false);               // the walk broke at the first N step
  });

  test('blocked tiles (30001) are skipped, unlabelled too, and the cap holds', () => {
    const f = new Int16Array(16).fill(30001);
    f[0 * 4 + 1] = 99;                      // N of (1,1)
    f[1 * 4 + 2] = 100;                     // E of (1,1): equals the cap, replaces only on <
    f[2 * 4 + 1] = 101;                     // S of (1,1): above the cap
    const a = aiCityReachCost(f, 1, 1, 4, 4);
    expect(a.cost).toBe(99);
  });
});

describe('the flood (FUN_100448e4)', () => {
  test('labels the source 0 and expands within the radius through the grid costs', () => {
    const { w, s } = turn1();
    const g = buildFlagGrid(s, w, { mode: PMODE_GROUND, flags: 0, movers: [], owner: 0, forceAI: true });
    // an open plain tile with an open west neighbour, found by scanning (the
    // map around Myre is water and city tiles)
    let sx = -1, sy = 0;
    for (let y = 1; y < 60 && sx < 0; y++)
      for (let x = 1; x < 80 && sx < 0; x++) {
        const f = g[y * 112 + x]!;
        if (terrainAt(s, w, x, y) === 7 && (f & 7) === 1 && (g[y * 112 + x - 1]! & 7) === 1 &&
            terrainAt(s, w, x - 1, y) === 7) { sx = x; sy = y; }
      }
    expect(sx).toBeGreaterThan(0);
    const f = aiFlood(s, w, g, PMODE_GROUND, 0, 0, true, { x: sx, y: sy }, 45);
    expect(f[sy * 112 + sx]).toBe(0);
    expect(f[sy * 112 + sx - 1]).toBe(1);   // one step west over open ground
    // radius 0: the source is still expanded (the radius check caps expansion,
    // and the source itself is at Chebyshev 0), so its neighbours get labelled;
    // what radius 0 cannot do is propagate further. The west neighbour is 1,
    // but nothing beyond it: (sx-2, sy) is unlabelled.
    const f0 = aiFlood(s, w, g, PMODE_GROUND, 0, 0, true, { x: sx, y: sy }, 0);
    expect(f0[sy * 112 + sx - 1]).toBe(1);
    expect(f0[sy * 112 + sx - 2]).toBe(-1);
  });
});

describe('aiNeighbourBuild (FUN_1001d66c / FUN_1001d27c): the table of a map without its own', () => {
  test('building rolls nothing and marks nbValid', () => {
    const { w, s } = turn1();
    const calls = s.rngCalls;
    aiNeighbourBuild(s, w);
    expect(s.nbValid).toBe(true);
    expect(s.rngCalls).toBe(calls);
  });

  test('every listed neighbour is a real city within the big flood radius', () => {
    const { w, s } = turn1();
    aiNeighbourBuild(s, w);
    const n = Math.min(s.cityCount, NB_ROWS);
    let filled = 0;
    for (let ci = 0; ci < n; ci++) {
      const c = s.cities[ci]!;
      if (c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
      for (let k = 0; k < AI_NB; k++) {
        const nb = s.nbIdx[ci * AI_NB + k]!;
        if (nb === 0xff) continue;
        filled++;
        expect(nb).toBeLessThan(n);
        const cn = s.cities[nb]!;
        expect(cn.sType).toBeLessThan(2);
        expect(terrainAt(s, w, cn.x, cn.y)).toBe(10);
        expect(Math.abs(cn.x - c.x)).toBeLessThanOrEqual(61);
        expect(Math.abs(cn.y - c.y)).toBeLessThanOrEqual(61);
        expect(s.nbDist[ci * AI_NB + k]!).toBeLessThanOrEqual(100);
      }
    }
    expect(filled).toBeGreaterThan(0);          // Erythea has dense city clusters
  });

  test('two close cities list each other; a rebuild is a no-op', () => {
    const { w: w0, s } = turn1();
    const w = { ...w0, aiNb: undefined };                // no 'AI  ' 10000: Ensure builds it
    aiNeighbourEnsure(s, w);
    let found = false;
    for (let ci = 0; ci < s.cityCount && !found; ci++) {
      for (let k = 0; k < AI_NB; k++) {
        const nb = s.nbIdx[ci * AI_NB + k]!;
        if (nb === 0xff) continue;
        const back = Array.from({ length: AI_NB }, (_, j) => s.nbIdx[nb * AI_NB + j]!);
        if (back.includes(ci)) { found = true; break; }
      }
    }
    expect(found).toBe(true);
    const before = s.nbIdx.slice();
    aiNeighbourEnsure(s, w);
    expect(s.nbIdx).toEqual(before);
  });

  test('the readers copy the row; the neutral reader keeps only neutral cities', () => {
    const { w, s } = turn1();
    aiNeighbourEnsure(s, w);
    const ci = s.cities.findIndex((c, i) => i < s.cityCount && c.sType < 2 && c.owner === 1 &&
      s.nbIdx.slice(i * AI_NB, i * AI_NB + AI_NB).some(b => b !== 0xff));
    expect(ci).toBeGreaterThanOrEqual(0);
    const all = aiNeighbours(s, ci);
    expect(all.idx.filter(b => b !== 0xff).length).toBeGreaterThan(0);
    const neu = aiNeutralNeighbours(s, w, 1, ci);
    let any = false;
    for (let k = 0; k < AI_NB; k++) {
      const nb = neu.idx[k]!;
      if (nb === 0xff) continue;
      any = true;
      const c = s.cities[nb]!;
      const owner = c.owner >= 0 && c.owner <= 7 ? c.owner : 0x0f;
      expect(owner).toBe(0x0f);
    }
    expect(any).toBe(true);
  });

  test('the keep rule: the first found, the first two slots, and distance < 20', () => {
    const { w, s } = turn1();
    // six real neutral cities as row contents; city 3 is the query
    const makeNeutral = (x: number, y: number, name: string) => {
      const c = { x, y, name, owner: 0x0f, defence: 0, income: 0, sType: 0,
        slots: [-1, -1, -1, -1], slotTurns: [0, 0, 0, 0], slotStrength: [0, 0, 0, 0], slotMove: [0, 0, 0, 0], slotCost: [0, 0, 0, 0],
        production: -1, progress: -1, flags: 0, attackedBy: 0, origin: 0x0f, site: {} } as typeof s.cities[number];
      s.cities.push(c);
      return s.cities.length - 1;
    };
    const ids = [0, 1, 2, 3, 4, 5, 6].map(k => {
      // reuse the first seven real cities if they are neutral, else append synthetic ones
      const c = s.cities[k]!;
      if (c && c.sType < 2 && (c.owner < 0 || c.owner > 7) && terrainAt(s, w, c.x, c.y) === 10) return k;
      return makeNeutral(10 + k * 2, 10 + (k % 2) * 2, `NB${k}`);
    });
    s.cityCount = s.cities.length;
    s.nbValid = true;
    s.nbIdx = blankRow(ids);
    s.nbDist = Array<number>(NB_ROWS * AI_NB).fill(0);
    const row = 3 * AI_NB;
    // slot 0: neutral, dist 30 — kept (found == 0)
    s.nbIdx[row + 0] = ids[0]!; s.nbDist[row + 0] = 30;
    // slot 1: enemy — dropped even though slot < 2
    s.nbIdx[row + 1] = ids[1]!; s.nbDist[row + 1] = 5;
    s.cities[ids[1]!]!.owner = 2;
    // slot 2: neutral, slot < 2? No, slot 2, dist 25 — dropped
    s.nbIdx[row + 2] = ids[2]!; s.nbDist[row + 2] = 25;
    // slot 3: neutral, dist 19 — kept (dist < 20)
    s.nbIdx[row + 3] = ids[4]!; s.nbDist[row + 3] = 19;
    // slot 4: neutral, dist 25 — dropped
    s.nbIdx[row + 4] = ids[5]!; s.nbDist[row + 4] = 25;
    // slot 5: the quest city — dropped
    s.nbIdx[row + 5] = ids[6]!; s.nbDist[row + 5] = 3;
    s.ai[1]!.questCity = ids[6]!;
    const neu = aiNeutralNeighbours(s, w, 1, 3);
    expect(neu.idx[0]!).toBe(ids[0]!);
    expect(neu.idx[1]!).toBe(0xff);
    expect(neu.idx[2]!).toBe(0xff);
    expect(neu.idx[3]!).toBe(ids[4]!);
    expect(neu.idx[4]!).toBe(0xff);
    expect(neu.idx[5]!).toBe(0xff);
    expect(neu.found).toBe(2);
  });
});

/** A row set pointing every slot of city 3 at the given ids (others 0xFF). */
function blankRow(ids: number[]): number[] {
  const out = Array<number>(NB_ROWS * AI_NB).fill(0xff);
  ids.forEach((id, k) => { out[3 * AI_NB + k] = id; });
  return out;
}
