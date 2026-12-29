// The touch trackpad mode (a pointer the finger moves but does not sit under), the long press
// for details, and the rotated view's coordinates.
import { describe, expect, test } from 'vitest';
import { TAP_MS, TouchAdapter, type TouchHost } from '../../src/ui/touch';
import { NO_MODS, type MouseEv } from '../../src/ui/events';
import { focusView, toGame, touchDesktop } from '../../src/ui/app';

function host(trackpad: boolean) {
  const calls: string[] = [];
  let view = { x: 100, y: 100 };
  const h: TouchHost = {
    viewOf: () => ({ ...view }),
    setView: (x, y) => { view = { x, y }; calls.push(`view ${x} ${y}`); },
    mouseDown: e => { calls.push(`down ${e.x} ${e.y}`); },
    mouseUp: e => { calls.push(`up ${e.x} ${e.y}${e.cancelled ? ' cancelled' : ''}`); },
    mouseMove: e => { calls.push(`move ${e.x} ${e.y}`); },
    inspect: e => { calls.push(`inspect ${e.x} ${e.y}`); },
    trackpad: () => trackpad,
    bounds: () => ({ width: 1024, height: 768 }),
    invalidate: () => {},
    zoomStep: () => 1,
  };
  return { a: new TouchAdapter(h), calls, view: () => view };
}
const ev = (x: number, y: number, when: number): MouseEv => ({ x, y, mods: NO_MODS, when });
const clicks = (calls: string[]) => calls.filter(c => /^(down|up|inspect)/.test(c));

describe('trackpad mode', () => {
  test('a drag moves the pointer, not the view, and never clicks', () => {
    const { a, calls, view } = host(true);
    a.down(ev(100, 600, 0), 1); a.move(ev(150, 580, 50), 1); a.up(ev(150, 580, 60), 1);
    expect(a.pointer).toEqual({ x: 577, y: 358 });           // 512,384 + 1.3 x (50,-20)
    expect(calls).toEqual(['move 577 358']);
    expect(view()).toEqual({ x: 100, y: 100 });
  });
  test('the pointer stops at the desktop edge', () => {
    const { a } = host(true);
    a.down(ev(900, 600, 0), 1); a.move(ev(0, 0, 50), 1);
    expect(a.pointer).toEqual({ x: 0, y: 0 });
  });
  test('a tap clicks where the pointer is, not where the finger is', () => {
    const { a, calls } = host(true);
    a.down(ev(30, 30, 0), 1); a.up(ev(30, 30, 100), 1);
    expect(clicks(calls)).toEqual(['down 512 384', 'up 512 384']);
  });
  test('tap then drag holds the button', () => {
    const { a, calls } = host(true);
    a.down(ev(30, 30, 0), 1); a.up(ev(30, 30, 100), 1);
    calls.length = 0;
    a.down(ev(30, 30, 200), 1); a.move(ev(130, 30, 300), 1); a.up(ev(130, 30, 700), 1);
    expect(calls).toEqual(['down 512 384', 'move 642 384', 'up 642 384']);
  });
  test('a long press shows details at the pointer', () => {
    const { a, calls } = host(true);
    a.down(ev(30, 30, 0), 1); a.up(ev(30, 30, TAP_MS + 1), 1);
    expect(clicks(calls)).toEqual(['inspect 512 384']);
  });
  test('two fingers pan the view', () => {
    const { a, view } = host(true);
    a.down(ev(400, 400, 0), 1); a.down(ev(500, 400, 10), 2);
    a.move(ev(400, 300, 50), 1); a.move(ev(500, 300, 60), 2);
    expect(view()).toEqual({ x: 100, y: 200 });
  });
});

describe('direct touch', () => {
  test('a long press shows details under the finger', () => {
    const { a, calls } = host(false);
    a.down(ev(30, 40, 0), 1); a.up(ev(30, 40, TAP_MS + 1), 1);
    expect(clicks(calls)).toEqual(['inspect 30 40']);
  });
});

describe('the rotated view', () => {
  test('a quarter turn clockwise: the game x runs down the screen, its y runs leftwards', () => {
    const r = { left: 0, top: 0, right: 384, bottom: 512 } as DOMRect;
    expect(toGame(384, 0, r, 0.5, true)).toEqual({ x: 0, y: 0 });
    expect(toGame(284, 50, r, 0.5, true)).toEqual({ x: 100, y: 200 });
  });
  test('the desktop takes the screen\'s shape, at least 1024x768', () => {
    expect(touchDesktop(390, 844)).toEqual({ w: 1024, h: 2216 });
    expect(touchDesktop(844, 390)).toEqual({ w: 1662, h: 768 });
  });
});

describe('the close-up of a dialog', () => {
  const win = { left: 270, top: 212, right: 754, bottom: 576 }, desk = { w: 1024, h: 2216 };
  test('upright: the window fills the width and sits mid-screen', () => {
    const f = focusView(win, desk, { w: 390, h: 844 }, false);
    expect(f.scale).toBeCloseTo(390 / 500);
    expect(f.x + (512 - desk.w / 2) * f.scale).toBeCloseTo(195);
    expect(f.y + (394 - desk.h / 2) * f.scale).toBeCloseTo(422);
  });
  test('turned: the window is fitted to the turned screen', () => {
    const f = focusView(win, desk, { w: 390, h: 844 }, true);
    expect(f.scale).toBeCloseTo(390 / 380);
    expect(f.x - (394 - desk.h / 2) * f.scale).toBeCloseTo(195);
    expect(f.y + (512 - desk.w / 2) * f.scale).toBeCloseTo(422);
  });
});
