import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { cursorBox } from '../util/masks';
import { rect } from '../../src/gfx/bitmap';
import { HERO } from '../../src/data/units';
import { buildStack } from '../../src/engine/stack';
import { previewPath } from '../../src/engine/move';
import { apply } from '../../src/engine/commands';
import { MAP_CONTENT, MAP_VIEW_W, MAP_VIEW_H, TURN_VIEW_W, VBAR } from '../../src/ui/game/layout';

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
  // The v bar's right columns (x 796-801) lie under the floating windows; all three floaters
  // draw (Tasks 12-13), so the whole bar (786,39)-(802,751) is compared.
  test('scroll bars and grow box, active (map_t1_full.png)', () => {
    const { w, s } = turn1();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    expect(g.diff(rect(MAP_CONTENT.left + TURN_VIEW_W, MAP_CONTENT.bottom - 15, MAP_CONTENT.right, MAP_CONTENT.bottom + 1))).toBeLessThanOrEqual(0.005);
    expect(g.diff(VBAR)).toBeLessThanOrEqual(0.005);
    expect(g.diff(rect(MAP_CONTENT.right - 15, MAP_CONTENT.bottom - 15, MAP_CONTENT.right + 1, MAP_CONTENT.bottom + 1))).toBeLessThanOrEqual(0.005);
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

describe('the destination ghost (PICT 30009)', () => {
  // hover_t2_full.png: the hero at (88,11) selected with its turn-1 order to (89,11); the ghost's
  // cell at (506,487) = tile (89,11) at view (3072,0) + (8,7).
  test('the ghost of a pending order matches the original pixel for pixel', () => {
    const { w, s } = turn1();
    const hero = s.armies.findIndex(a => a.types[0] === HERO && a.owner === s.current);
    const t = apply(apply(s, { type: 'move', armies: [hero], to: { x: 88, y: 11 } }, w).state, { type: 'setPath', armies: [hero], to: { x: 89, y: 11 } }, w).state;
    const g = gameScreen(w, t, 'hover_t2_full.png', c => { c.controlsLive = true; c.selection = { lead: hero, slots: buildStack(c.state, w, hero) }; });
    expect(g.ctl.view).toEqual({ x: 3072, y: 0 });
    expect(g.diff(rect(506, 487, 538, 516))).toBe(0);
  });
});
