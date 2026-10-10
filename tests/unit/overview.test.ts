import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { buildOverviewBase, drawOverview, isHillTile } from '../../src/ui/game/overview';
import { OVERVIEW } from '../../src/ui/game/layout';
import { testAssets } from '../util/harness';
import { floatFrame } from '../../src/gfx/chrome';
import { rect } from '../../src/gfx/bitmap';
import { Clut } from '../../src/gfx/clut';
import { dice } from '../../src/engine/rng';

test('the base is 224x312 (2 px per tile of the 112x156 map)', () => {
  const { w, s } = turn1();
  expect(buildOverviewBase(testAssets(), w, s.hillPool).length).toBe(224 * 312);
});

test('a shipped scenario draws its own PICT 10001 (FUN_1002869c): no pool is rolled and none is read', () => {
  const { w, s } = turn1();
  const a = testAssets();
  expect(w.overview).toHaveLength(224 * 312);
  expect(s.hillPool).toEqual([]);
  const clut = new Clut(a.pal);
  const base = buildOverviewBase(a, w, s.hillPool);
  for (let i = 0; i < 224 * 312; i += 97) expect(base[i]).toBe(clut.color2Index(a.pal[w.overview![i]!]!));
  expect(buildOverviewBase(a, w, Array(256).fill(3))).toEqual(base);
});

test('Erythea\'s PICT 10001 is the built overview with the pool rolled from randSeed 0x2AA0D649 (decompile docs/2026-10-09-same-seed-ai.md, fix 1)', () => {
  const { w } = turn1();
  const a = testAssets();
  const r = { rng: 0x2aa0d649, rngCalls: 0 };
  const pool = Array.from({ length: 256 }, () => dice(r, 1, 3, 1));
  const built = buildOverviewBase(a, { ...w, overview: undefined }, pool);
  const pict = buildOverviewBase(a, w, []);
  let diff = 0;   // compared as colours: pltt 1000 repeats some (the build keeps MAPCOLOR's index)
  for (let i = 0; i < 224 * 312; i++) if (a.pal[built[i]!]!.join() !== a.pal[pict[i]!]!.join()) diff++;
  expect(diff).toBe(0);
});

test('a map without its own overview builds one: only hill pixels follow the pool; drawing rolls nothing', () => {
  const { w: w0, s } = turn1();
  const w = { ...w0, overview: undefined };
  const a = testAssets();
  const r = { rng: 1, rngCalls: 0 };
  const pool = Array.from({ length: 256 }, () => dice(r, 1, 3, 1));
  const one = buildOverviewBase(a, w, pool), again = buildOverviewBase(a, w, [...pool]);
  expect(again).toEqual(one);
  const other = buildOverviewBase(a, w, pool.map(v => (v === 4 ? 2 : v + 1)));
  let hillDiffs = 0;
  for (let y = 0; y < 312; y++) for (let x = 0; x < 224; x++) {
    if (one[y * 224 + x] === other[y * 224 + x]) continue;
    expect(isHillTile(w, x >> 1, y >> 1)).toBe(true);
    hillDiffs++;
  }
  expect(hillDiffs).toBeGreaterThan(1000);
  const g = gameScreen(w0, s, 'map_t1_full.png');
  const before = { rng: g.ctl.state.rng, calls: g.ctl.state.rngCalls };
  g.draw();
  expect({ rng: g.ctl.state.rng, calls: g.ctl.state.rngCalls }).toEqual(before);
});

// No mask for the hill and mountain pixels any more: the overview is Erythea's own PICT 10001, as
// the original draws it (FUN_1002869c), so the floater matches the shot exactly (0 pixels; with
// the replica's own pool roll 6.6% of the overview differed outside the mask).
test('overview window on turn 1 matches the original (map_t1_full.png), hills included', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  expect(g.diff(OVERVIEW, [cursorBox(718, 455)])).toBe(0);
});

test('the whole floater: frame, title bar and content (map_t1_full.png)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  expect(g.diff(floatFrame(OVERVIEW))).toBeLessThanOrEqual(0.005);
  // the viewport frame is clipped to the content: the title bar's bottom rows stay (x 948-992)
  expect(g.diff(rect(948, 32, 993, 34))).toBe(0);
});

test('city shields draw over the ruins (Old Marspray, Morphius\' Tomb, Grimhold)', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  for (const [x, y] of [[99, 14], [28, 74], [17, 150]] as const) {
    const sx = OVERVIEW.left + 2 * x, sy = OVERVIEW.top + 2 * y;
    expect(g.diff(rect(sx - 2, sy - 2, sx + 4, sy + 4))).toBe(0);
  }
});

test('dialog mode has no viewport frame; cityPane marks only the current side\'s cities', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  const p = g.port, L = OVERVIEW.left, T = OVERVIEW.top;
  const snap = (r: ReturnType<typeof rect>) => { const o: number[] = []; for (let y = r.top; y < r.bottom; y++) for (let x = r.left; x < r.right; x++) o.push(p.getPixel(x, y)); return o; };
  const own = s.cities.find(c => c.sType < 2 && c.owner === s.current)!;
  const other = s.cities.find(c => c.sType < 2 && c.owner !== s.current)!;
  const box = (c: { x: number; y: number }) => rect(L + 2 * c.x - 2, T + 2 * c.y - 1, L + 2 * c.x + 8, T + 2 * c.y + 9);
  drawOverview(p, g.ctl, L, T, 'window');
  const win = snap(OVERVIEW);
  drawOverview(p, g.ctl, L, T, 'dialog');
  const dlg = snap(OVERVIEW);
  expect(dlg).not.toEqual(win);   // the frame is gone
  const ownDlg = snap(box(own)), otherDlg = snap(box(other));
  drawOverview(p, g.ctl, L, T, 'cityPane');
  expect(snap(box(own))).not.toEqual(ownDlg);
  expect(snap(box(other))).not.toEqual(otherDlg);   // the side's shield is gone (base only)...
  const base = buildOverviewBase(testAssets(), w, s.hillPool);
  const ob = box(other); let same = true;
  for (let y = ob.top; y < ob.bottom; y++) for (let x = ob.left; x < ob.right; x++)
    if (p.getPixel(x, y) !== base[(y - T) * 224 + x - L]) same = false;
  expect(same).toBe(true);   // ...and nothing replaces it
});
