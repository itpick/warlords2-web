import { describe, expect, test } from 'vitest';
import { encodeSave, decodeSave } from '../../src/engine/save';
import { aiCityReachCost, aiFlood, AI_NB, NB_ROWS } from '../../src/engine/aiNb';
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
