// The wide screen mode (docs/superpowers/plans/2026-10-10-wide-mode.md): the layout functions
// reproduce the classic constants exactly (every golden test depends on it), the wide geometry
// fills the viewport (the menu bar across the top, the floaters pinned right, the map view
// grown), the zoom scales the tile<->screen mapping both ways, and the pinch / zoom state
// transitions hold. Structural tests only — the wide mode is golden-free by design.
import { describe, expect, test } from 'vitest';
import { CLASSIC, CLASSIC_LAYOUT, gameLayout, tileScale, MAP_CONTENT, MAP_VIEW_H, MAP_VIEW_W, OVERVIEW, INFO, TURN_VIEW_W, VBAR } from '../../src/ui/game/layout';
import { zoomFor, wideFor, ZOOM_SCALES } from '../../src/ui/game/wide';
import { TAP_MS, TAP_SLOP, TouchAdapter, type TouchHost } from '../../src/ui/touch';
import type { Point } from '../../src/engine/state';
import { NO_MODS, type MouseEv } from '../../src/ui/events';
import { heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';

describe('the layout functions: classic is the constants', () => {
  test('gameLayout on 1024x768 at zoom 1 returns the golden geometry', () => {
    const L = gameLayout(CLASSIC, 1);
    expect(L.mapContent).toEqual(MAP_CONTENT);
    expect(L.mapViewW).toBe(MAP_VIEW_W);
    expect(L.mapViewH).toBe(MAP_VIEW_H);
    expect(L.turnViewW).toBe(TURN_VIEW_W);
    expect(L.overview).toEqual(OVERVIEW);
    expect(L.vbar).toEqual(VBAR);
    expect(L).toEqual(CLASSIC_LAYOUT);
  });

  test('the zoom levels are the scales 1, 3/4 and 1/2 (40, 30, 20 px tiles)', () => {
    expect(tileScale(1)).toBe(1);
    expect(tileScale(2)).toBe(0.75);
    expect(tileScale(3)).toBe(0.5);
    expect(ZOOM_SCALES).toEqual([1, 0.75, 0.5]);
  });

  test('the saved choices: ?wide= / ?zoom= for a page load, wide on by default', () => {
    expect(wideFor('', null)).toBe(true);          // the owner's default: on
    expect(wideFor('?wide=off', null)).toBe(false);
    expect(wideFor('', 'off')).toBe(false);        // a saved choice wins
    expect(wideFor('?wide=on', 'off')).toBe(false);
    expect(zoomFor('', null)).toBe(1);
    expect(zoomFor('?zoom=3', null)).toBe(3);
    expect(zoomFor('?zoom=3', '2')).toBe(2);
    expect(zoomFor('?zoom=9', null)).toBe(1);
    // the touch view's own default, which a saved choice still overrides
    expect(zoomFor('', null, -1)).toBe(-1);
    expect(zoomFor('', '2', -1)).toBe(2);
  });
});

describe('the wide geometry: a 1600x1000 viewport', () => {
  const VP = { width: 1600, height: 1000 };
  const L = gameLayout(VP, 1);

  test('the floaters keep their sizes, pinned to the right edge', () => {
    const oW = OVERVIEW.right - OVERVIEW.left;
    expect(L.overview.right).toBe(VP.width - 3);                 // the classic 3 px inset
    expect(L.overview.right - L.overview.left).toBe(oW);
    expect(L.overview.top).toBe(OVERVIEW.top);
    expect(L.overview.bottom).toBe(OVERVIEW.bottom);
    expect(L.control.right).toBe(L.overview.right);
    expect(L.control.right - L.control.left).toBe(1021 - 797);
    expect(L.info.right).toBe(L.overview.right);
    expect(L.info.bottom).toBe(INFO.bottom);                     // the classic heights kept
  });

  test('the map content fills the space between the menu bar, the left edge and the floaters', () => {
    expect(L.mapContent.left).toBe(10);
    expect(L.mapContent.top).toBe(40);                           // under the menu bar, as always
    expect(L.mapContent.right).toBe(L.overview.left + 4);        // 4 px under, as drawn
    expect(L.mapContent.bottom).toBe(VP.height - 3);
    expect(L.mapViewW).toBe(L.mapContent.right - L.mapContent.left - 15);
    expect(L.mapViewH).toBe(L.mapContent.bottom - L.mapContent.top - 15);
    expect(L.mapViewW).toBeGreaterThan(MAP_VIEW_W);
    expect(L.mapViewH).toBeGreaterThan(MAP_VIEW_H);
  });

  test('the scroll bars and the grow box follow the content', () => {
    const cw = L.mapContent.right - L.mapContent.left, ch = L.mapContent.bottom - L.mapContent.top;
    expect(L.vbar.right).toBe(L.mapContent.left + cw + 1);
    expect(L.vbar.bottom).toBe(L.mapContent.top + ch - 15 + 1);
    expect(L.hbar.left).toBe(L.mapContent.left + TURN_VIEW_W);
    expect(L.hbar.top).toBe(L.mapContent.top + ch - 15);
    expect(L.grow.right).toBe(L.mapContent.right);
    expect(L.grow.bottom).toBe(L.mapContent.bottom);
  });
});

describe('the zoom: the tile<->screen mapping both ways', () => {
  test('tileAt inverts the drawing positions at every zoom (a round trip through the tile centre)', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    for (const z of [1, 2, 3] as const) {
      g.ctl.zoom = z;
      // the tile centre-centred on the view: the drawing position is the view's middle
      g.ctl.centerOn(88, 16);
      const sc = tileScale(z), L = g.ctl.layout;
      // and the mapping inverts: the tile's screen top-left + half a scaled tile reads back
      const d = g.ctl.tileScreen(88, 16);
      expect(g.ctl.tileAt(L.mapContent.left + d.x + Math.round(20 * sc), L.mapContent.top + d.y + Math.round(20 * sc))).toEqual({ x: 88, y: 16 });
      expect(g.ctl.tileAt(L.mapContent.left + d.x + 1, L.mapContent.top + d.y + 1)).toEqual({ x: 88, y: 16 });
      expect(g.ctl.tileAt(L.mapContent.left + d.x + Math.round(40 * sc) - 1, L.mapContent.top + d.y + Math.round(40 * sc) - 1)).toEqual({ x: 88, y: 16 });
    }
  });

  test('zoomStep keeps the map point under the focus under it', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    g.ctl.setView(1200, 400);
    const focus = { x: 200, y: 300 };
    const before = g.ctl.tileAt(MAP_CONTENT.left + focus.x, MAP_CONTENT.top + focus.y);
    expect(g.ctl.zoomStep(-1, focus)).toBe(true);
    expect(g.ctl.zoom).toBe(2);
    expect(g.ctl.tileAt(MAP_CONTENT.left + focus.x, MAP_CONTENT.top + focus.y)).toEqual(before);
    expect(g.ctl.zoomStep(-1, focus)).toBe(true);
    expect(g.ctl.zoom).toBe(3);
    expect(g.ctl.tileAt(MAP_CONTENT.left + focus.x, MAP_CONTENT.top + focus.y)).toEqual(before);
    expect(g.ctl.zoomStep(-1, focus)).toBe(false);   // the end: no further step
    expect(g.ctl.zoom).toBe(3);
    expect(g.ctl.zoomStep(1, focus)).toBe(true);
    expect(g.ctl.zoomStep(1, focus)).toBe(true);
    expect(g.ctl.zoom).toBe(1);
    expect(g.ctl.zoomStep(1, focus)).toBe(false);
  });

  test('the touch view magnifies past the original size', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    g.ctl.minZoom = -1;
    expect(g.ctl.zoomStep(1)).toBe(true);
    expect(g.ctl.tile()).toBe(1.25);
    expect(g.ctl.zoomStep(1)).toBe(true);
    expect(g.ctl.tile()).toBe(1.75);
    expect(g.ctl.zoomStep(1)).toBe(false);
  });

  test('zoomStep around the centre keeps the centre tile centred (a middle-of-map tile)', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    const L = g.ctl.layout;
    const mid = { x: Math.trunc(L.mapViewW / 2), y: Math.trunc(L.mapViewH / 2) };
    g.ctl.setView(112 * 20 - mid.x, 156 * 20 - mid.y);   // the map's middle tile at the centre
    const c0 = g.ctl.tileAt(L.mapContent.left + mid.x, L.mapContent.top + mid.y);
    g.ctl.setZoom(3);
    expect(g.ctl.zoom).toBe(3);
    expect(g.ctl.tileAt(L.mapContent.left + mid.x, L.mapContent.top + mid.y)).toEqual(c0);
  });  test('the clamped view spans the scaled map', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    g.ctl.setZoom(3);
    g.ctl.setView(99999, 99999);
    expect(g.ctl.view.x).toBe(Math.trunc(112 * 40 * 0.5) - g.ctl.layout.mapViewW);
    expect(g.ctl.view.y).toBe(Math.trunc(156 * 40 * 0.5) - g.ctl.layout.mapViewH);
  });
});

describe('the pinch (ui/touch.ts, two pointers)', () => {
  function host() {
    const calls: string[] = [];
    let view = { x: 1000, y: 500 };
    let zoom = 1;
    const h: TouchHost = {
      viewOf: () => ({ ...view }),
      setView: (x, y) => { view = { x, y }; calls.push(`view ${x} ${y}`); },
      mouseDown: e => { calls.push(`down ${e.x} ${e.y}`); },
      mouseUp: e => { calls.push(`up ${e.x} ${e.y}`); },
      invalidate: () => { calls.push('invalidate'); },
      zoomStep: (dir, focus) => {
        const z = Math.max(1, Math.min(3, zoom + dir));
        if (z !== zoom) { zoom = z; calls.push(`zoom ${dir} ${focus.x} ${focus.y}`); }
        return zoom;
      },
    };
    return { h, calls, zoom: () => zoom };
  }
  const ev = (x: number, y: number, when: number): MouseEv => ({ x, y, mods: NO_MODS, when });

  test('spreading fingers zooms in around the pinch centre, closing zooms out', () => {
    const { h, calls, zoom } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.down(ev(500, 300, 10), 2);            // 100 px apart
    // the second finger stays at x 500; a step is 5/4 (or 4/5) of the distance at the last one
    a.move(ev(380, 300, 20), 1);            // 120 px: ratio 1.2, no step yet
    expect(zoom()).toBe(1);
    a.move(ev(375, 300, 30), 1);            // 125: 5/4 -> a step
    expect(zoom()).toBe(2);
    a.move(ev(340, 300, 40), 1);            // 160: 1.28 -> another
    expect(zoom()).toBe(3);
    a.move(ev(370, 300, 50), 1);            // 130: 0.81, not yet
    expect(zoom()).toBe(3);
    a.move(ev(372, 300, 60), 1);            // 128: 4/5 -> a step back
    expect(zoom()).toBe(2);
    a.move(ev(400, 300, 70), 1);            // 100: 0.78 -> back again
    expect(zoom()).toBe(1);
    expect(calls.filter(c => c.startsWith('zoom')).length).toBe(4);
    // the pinch's focus was the midpoint at each step, its y the fingers' shared 300
    expect(calls.filter(c => c.startsWith('zoom')).every(c => c.split(' ')[3] === '300')).toBe(true);
    // no pan, no click during the pinch
    expect(calls.some(c => c.startsWith('view') || c.startsWith('down') || c.startsWith('up'))).toBe(false);
  });

  test('the pinch suspends the pan; after it ends a one-finger drag pans again', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.move(ev(440, 300, 10), 1);            // a pan starts (past the slop)
    expect(calls.some(c => c.startsWith('view'))).toBe(true);
    a.down(ev(600, 300, 20), 2);            // the second finger: the sequence is a pinch
    const pans = calls.filter(c => c.startsWith('view')).length;
    a.move(ev(640, 300, 30), 2);            // the pinch zooms, does not pan
    expect(calls.filter(c => c.startsWith('view')).length).toBe(pans);
    a.up(ev(640, 300, 40), 2);              // the pinch ends with the finger's lift
    a.move(ev(480, 300, 50), 1);            // one finger again: the pan resumes
    expect(calls.filter(c => c.startsWith('view')).length).toBeGreaterThan(pans);
    a.up(ev(480, 300, 60), 1);
    // a pinch release dispatches no tap
    expect(calls.filter(c => c.startsWith('down') || c.startsWith('up 4')).length).toBe(0);
  });

  test('a tap after a zoom gesture still needs the tap slop (no ghost clicks)', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.down(ev(500, 300, 10), 2);
    a.move(ev(540, 300, 20), 2);            // a zoom step
    a.up(ev(540, 300, 30), 2);              // the second finger lifts: finger 1 pans again
    a.move(ev(600, 300, 35), 1);            // a real pan (far past the slop), no tap material
    a.up(ev(600, 300, 40), 1);              // too slow and too far for a tap
    expect(calls.filter(c => c.startsWith('down') || c.startsWith('up ')).length).toBe(0);
  });

  test('the tap constants are unchanged (the mobile agent\'s contract)', () => {
    expect(TAP_MS).toBe(400);
    expect(TAP_SLOP).toBe(10);
  });
});

describe('the running controller takes the wide state', () => {
  test('the controller starts classic; installing the wide layout grows the map view', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    expect(g.ctl.layout).toBe(CLASSIC_LAYOUT);
    expect(g.ctl.zoom).toBe(1);
    g.ctl.layout = gameLayout({ width: 1600, height: 1000 }, 1);
    expect(g.ctl.layout.mapViewW).toBeGreaterThan(MAP_VIEW_W);
    // the scroll max follows the view (the same map span less the bigger view)
    const sc = g.ctl.tile();
    expect(Math.trunc(112 * 40 * sc) - g.ctl.layout.mapViewW).toBeLessThan(112 * 40 - MAP_VIEW_W);
  });

  test('centerOn keeps the tile centred in the wide layout', () => {
    const { w, s } = heroAt(88, 16, 10);
    const g = gameScreen(w, s, 'map_t1_full.png');
    g.ctl.layout = gameLayout({ width: 1600, height: 1000 }, 1);
    g.ctl.setZoom(2);
    g.ctl.centerOn(88, 16);
    const L = g.ctl.layout, sc = g.ctl.tile();
    const mid = { x: L.mapContent.left + Math.trunc(L.mapViewW / 2), y: L.mapContent.top + Math.trunc(L.mapViewH / 2) };
    expect(g.ctl.tileAt(mid.x, mid.y)).toEqual({ x: 88, y: 16 });
    expect(sc).toBe(0.75);
  });
});
