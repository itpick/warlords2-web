import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { rect } from '../../src/gfx/bitmap';
import { HERO } from '../../src/data/units';
import { buildStack } from '../../src/engine/stack';
import { previewPath } from '../../src/engine/move';
import { MAP_CONTENT, MAP_VIEW_W, MAP_VIEW_H, TURN_VIEW_W, OVERVIEW, INFO } from '../../src/ui/game/layout';

const VIEW = rect(MAP_CONTENT.left, MAP_CONTENT.top, MAP_CONTENT.left + MAP_VIEW_W, MAP_CONTENT.top + MAP_VIEW_H);

describe('viewport', () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'map_t1_full.png');
  test('turn 1 centres on Mirea (86,8): origin (3072,0), as measured on the original', () => {
    expect(g.ctl.view).toEqual({ x: 3072, y: 0 });
  });
  test('screen to tile: the script\'s clicks', () => {
    expect(g.ctl.tileAt(398, 380)).toEqual({ x: 86, y: 8 });
    expect(g.ctl.tileAt(398, 500)).toEqual({ x: 86, y: 11 });
    expect(g.ctl.tileAt(518, 500)).toEqual({ x: 89, y: 11 });
    expect(g.ctl.tileAt(5, 500)).toBe(null);
  });
  test('reveal() does not scroll when the 280px box is visible', () => {
    g.ctl.reveal(89, 11);
    expect(g.ctl.view).toEqual({ x: 3072, y: 0 });
  });
});

describe('map window vs the original', () => {
  test('turn 1 map view (map_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png');
    expect(g.diff(VIEW, [cursorBox(718, 455)])).toBeLessThanOrEqual(0.005);
  });
  // The turn strip is 195 px wide: the h scroll bar's left line is at window x 195 (screen 205)
  // in both goldens (Task 5), not main.c's old TURN_VIEW_W 199. In this shot the city window is
  // up, so the map window and its h bar are inactive; the strip itself is the same either way.
  test('turn strip: "Turn 1", eight shields, Sirians boxed (cityprod_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'cityprod_t1_full.png');
    const strip = rect(MAP_CONTENT.left, MAP_CONTENT.bottom - 15, MAP_CONTENT.left + TURN_VIEW_W, MAP_CONTENT.bottom);
    expect(g.diff(strip, [rect(0, 744, 17, 768)])).toBeLessThanOrEqual(0.005);   // the collapsed Control Strip tab, (0,744)-(16,767) in the shot
  });
  // The v bar's right columns (x 796-801) lie under the floating windows down to their shadow
  // (row 622). The overview floater (Task 12) draws, so the whole bar is compared down to the
  // overview's shadow and gap (row 348); the control and info floaters are Task 13's, so below
  // that the bar is compared where the map window shows: left of x 796, and below the info window.
  test('scroll bars and grow box, active (map_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png');
    const floatLeft = OVERVIEW.left - 1, belowOverview = OVERVIEW.bottom + 3, belowFloats = INFO.bottom + 2;
    expect(g.diff(rect(MAP_CONTENT.left + TURN_VIEW_W, MAP_CONTENT.bottom - 15, MAP_CONTENT.right, MAP_CONTENT.bottom + 1))).toBeLessThanOrEqual(0.005);
    expect(g.diff(rect(MAP_CONTENT.right - 15, MAP_CONTENT.top - 1, MAP_CONTENT.right + 1, belowOverview))).toBeLessThanOrEqual(0.005);
    expect(g.diff(rect(MAP_CONTENT.right - 15, belowOverview, floatLeft, MAP_CONTENT.bottom - 14))).toBeLessThanOrEqual(0.005);
    expect(g.diff(rect(floatLeft, belowFloats, MAP_CONTENT.right + 1, MAP_CONTENT.bottom + 2))).toBeLessThanOrEqual(0.005);
  });
});

describe('selection and path preview', () => {
  test('the halo and the selected sprite at (+8,+7), rings at (+17,+13), the ghost on the last step', () => {
    const { w, s } = turn1();
    const hero = s.armies.findIndex(a => a.types[0] === HERO && a.owner === s.current);
    const g = gameScreen(w, s, 'map_t1_full.png', c => {
      c.selection = { lead: hero, slots: buildStack(c.state, w, hero) };
      c.preview = previewPath(c.state, w, c.selectedArmies(), { x: 89, y: 11 });
    });
    const pv = g.ctl.preview!;
    expect(pv.steps.length).toBeGreaterThan(1);
    expect(g.ctl.selectedArmies()[0]).toBe(hero);
    g.draw();
    const black = g.port.clut.color2Index([0, 0, 0]);
    const scr = (t: { x: number; y: number }) => ({ x: MAP_CONTENT.left + t.x * 40 - g.ctl.view.x, y: MAP_CONTENT.top + t.y * 40 - g.ctl.view.y });
    // ring row 0 is '....######....': (+17+4, +13) is ink, (+17, +13) is not
    const st = scr(pv.steps[0]!);
    expect(g.port.getPixel(st.x + 21, st.y + 13)).toBe(black);
    expect(g.port.getPixel(st.x + 17, st.y + 13)).not.toBe(black);
    // the halo frame differs from the unselected map around the hero's tile
    const plain = gameScreen(w, s, 'map_t1_full.png');
    const h = scr(s.armies[hero]!);
    let changed = 0;
    for (let y = h.y + 7; y < h.y + 37; y++) for (let x = h.x + 8; x < h.x + 39; x++)
      if (g.port.getPixel(x, y) !== plain.port.getPixel(x, y)) changed++;
    expect(changed).toBeGreaterThan(20);
  });
});

describe('ghost checkerboard', () => {
  // main.c draws the map with SetOrigin(sViewPixX, sViewPixY) (main.c:8479), so DrawArmyGhostAt's
  // (x+i+y+j)&1 is anchored to map pixels: its white pixels sit where the MAP pixel's x+y is even,
  // whatever the view origin. Centring on (89,11) gives view.y = 105 (odd).
  test('white ghost pixels sit on even map-pixel parity with an odd view origin', () => {
    const { w, s } = turn1();
    const hero = s.armies.findIndex(a => a.types[0] === HERO && a.owner === s.current);
    const prep = (sel: boolean) => (c: import('../../src/ui/game/controller').GameController) => {
      if (sel) {
        c.selection = { lead: hero, slots: buildStack(c.state, w, hero) };
        c.preview = previewPath(c.state, w, c.selectedArmies(), { x: 89, y: 11 });
      }
      c.centerOn(89, 11);
    };
    const g = gameScreen(w, s, 'map_t1_full.png', prep(true)), plain = gameScreen(w, s, 'map_t1_full.png', prep(false));
    expect((g.ctl.view.x + g.ctl.view.y) & 1).toBe(1);
    const white = g.port.clut.color2Index([255, 255, 255]);
    const L = MAP_CONTENT.left + 89 * 40 - g.ctl.view.x + 8, T = MAP_CONTENT.top + 11 * 40 - g.ctl.view.y + 7;
    let even = 0, odd = 0;
    for (let y = T; y < T + 29; y++) for (let x = L; x < L + 32; x++) {
      if (g.port.getPixel(x, y) !== white || plain.port.getPixel(x, y) === white) continue;
      const mx = x - MAP_CONTENT.left + g.ctl.view.x, my = y - MAP_CONTENT.top + g.ctl.view.y;
      if ((mx + my) & 1) odd++; else even++;
    }
    expect(even).toBeGreaterThan(20);
    expect(odd).toBe(0);
  });
});
