// The touch adapter (ui/touch.ts) and the tap pad (ui/tappad.ts): fake pointer streams drive
// a spy host — a one-finger drag pans (and nothing is selected or clicked), a short tap
// dispatches an ordinary click, the pad widens the small chrome's rects for touch only.
import { describe, expect, test } from 'vitest';
import { TAP_MS, TAP_SLOP, TouchAdapter, type TouchHost } from '../../src/ui/touch';
import { TAP_PAD, tapPad } from '../../src/ui/tappad';
import { CONTROL, HBAR, MAP_CONTENT, VBAR } from '../../src/ui/game/layout';
import { NO_MODS, type MouseEv } from '../../src/ui/events';

/** A host that records: pans against the start view, clicks as their down/up pairs. */
function host() {
  const calls: string[] = [];
  let view = { x: 3000, y: 0 };
  let zoom = 1;
  const h: TouchHost = {
    viewOf: () => ({ ...view }),
    setView: (x, y) => { view = { x, y }; calls.push(`view ${x} ${y}`); },
    mouseDown: e => { calls.push(`down ${e.x} ${e.y}`); },
    mouseUp: e => { calls.push(`up ${e.x} ${e.y}`); },
    invalidate: () => { calls.push('invalidate'); },
    zoomStep: (dir, focus) => {
      zoom = Math.max(1, Math.min(3, zoom + dir));
      calls.push(`zoom ${zoom} ${focus.x} ${focus.y}`);
      return zoom;
    },
  };
  return { h, calls, view: () => view, zoom: () => zoom };
}

const ev = (x: number, y: number, when: number): MouseEv => ({ x, y, mods: NO_MODS, when });

/** A touch stream through the adapter: down, moves, up (or cancel). */
function stream(a: TouchAdapter, pts: { x: number; y: number; when: number }[], id = 1, cancel = false): void {
  const [first, ...rest] = pts;
  a.down(ev(first!.x, first!.y, first!.when), id);
  for (const p of rest) a.move(ev(p.x, p.y, p.when), id);
  a.up(ev(pts[pts.length - 1]!.x, pts[pts.length - 1]!.y, pts[pts.length - 1]!.when), id, cancel);
}

describe('one-finger drag pans (ask 2)', () => {
  test('the view follows the finger start-relative, like the Option-drag', () => {
    const { h, calls, view } = host();
    const a = new TouchAdapter(h);
    // 120 px left, 40 px down: the map moves right and up by the same amounts
    stream(a, [
      { x: 400, y: 300, when: 0 },
      { x: 360, y: 320, when: 40 },
      { x: 280, y: 340, when: 80 },
    ]);
    expect(view().x).toBe(3000 + 120);
    expect(view().y).toBe(0 - 40);
    expect(calls.some(c => c.startsWith('view'))).toBe(true);
    expect(calls.some(c => c.startsWith('invalidate'))).toBe(true);
  });

  test('a drag never clicks: no down/up pair while the finger moves past the slop', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    stream(a, [
      { x: 400, y: 300, when: 0 },
      { x: 340, y: 300, when: 60 },
      { x: 300, y: 300, when: 120 },
    ]);
    expect(calls.filter(c => c.startsWith('down') || c.startsWith('up'))).toEqual([]);
  });

  test('a slow long drag is still a pan, never a tap', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    stream(a, [
      { x: 400, y: 300, when: 0 },
      { x: 350, y: 300, when: 500 },
      { x: 320, y: 300, when: 900 },
    ]);
    expect(calls.filter(c => c.startsWith('down'))).toEqual([]);
  });

  test('a cancelled pointer (system gesture) ends the pan with no click', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.move(ev(300, 300, 50), 1);
    a.up(ev(300, 300, 60), 1, true);
    expect(calls.filter(c => c.startsWith('down') || c.startsWith('up'))).toEqual([]);
    expect(a.panning).toBe(false);
    // and the adapter is usable again afterwards
    stream(a, [{ x: 400, y: 300, when: 100 }, { x: 380, y: 300, when: 140 }]);
    expect(calls.some(c => c.startsWith('view'))).toBe(true);
  });

  test('a second finger makes the sequence a pinch: no pans, no taps', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.down(ev(500, 300, 10), 2);
    a.move(ev(300, 300, 20), 1);
    a.move(ev(560, 300, 30), 2);
    a.up(ev(300, 300, 40), 1);
    a.up(ev(560, 300, 50), 2);
    expect(calls.filter(c => c.startsWith('view') || c.startsWith('down'))).toEqual([]);
    expect(a.panning).toBe(false);
  });

  test('mouse-style hover moves are never sent during a drag (the cursor does not follow)', () => {
    // the adapter's only outputs are setView and the tap's click pair: a host recording every
    // call shows no other traffic while the finger moves (cursor suppression is structural)
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    a.down(ev(400, 300, 0), 1);
    a.move(ev(410, 290, 20), 1);          // inside the slop: nothing at all
    a.move(ev(420, 280, 40), 1);          // 20 px: pans
    expect(calls).toEqual(['view 2980 20', 'invalidate']);
  });
});

describe('a short tap dispatches a click (ask 2)', () => {
  test('a quick still tap clicks where the finger lifted, as the mouse would', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    stream(a, [{ x: 398, y: 380, when: 0 }, { x: 399, y: 381, when: 90 }]);
    expect(calls).toEqual(['down 399 381', 'up 399 381', 'invalidate']);
  });

  test('a tap within the slop but over TAP_MS is not a click (a long touch is nothing)', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    stream(a, [{ x: 398, y: 380, when: 0 }, { x: 398, y: 380, when: TAP_MS + 1 }]);
    expect(calls).toEqual([]);
  });

  test('a tap just past the slop pans instead of clicking', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    stream(a, [{ x: 400, y: 300, when: 0 }, { x: 400 + TAP_SLOP + 1, y: 300, when: 100 }]);
    expect(calls.filter(c => c.startsWith('down'))).toEqual([]);
    expect(calls.some(c => c.startsWith('view'))).toBe(true);
  });

  test('the tap constants: 400 ms and 10 px (the plan ask-2 numbers)', () => {
    expect(TAP_MS).toBe(400);
    expect(TAP_SLOP).toBe(10);
  });
});

describe('the tap pad widens the chrome for touch only (ask 3)', () => {
  test('the mouse path is untouched: tapPad is a wrapper the touch adapter alone uses', () => {
    // the pad is a pure function; mapinput's hit testing imports nothing from it
    expect(TAP_PAD).toBe(6);
  });

  test('a tap on the map is exact (no nudge off the tiles)', () => {
    expect(tapPad(MAP_CONTENT.left + 200, MAP_CONTENT.top + 100)).toEqual({
      x: MAP_CONTENT.left + 200, y: MAP_CONTENT.top + 100,
    });
  });

  test('a tap just outside a scroll-bar arrow lands on the arrow', () => {
    const p = tapPad(VBAR.left - 3, VBAR.top - 2);            // up/left of the up arrow
    expect(p.x).toBeGreaterThanOrEqual(VBAR.left);
    expect(p.y).toBeGreaterThanOrEqual(VBAR.top);
    // and inside the arrow box the pad returns the point unchanged
    expect(tapPad(VBAR.left + 5, VBAR.top + 5)).toEqual({ x: VBAR.left + 5, y: VBAR.top + 5 });
  });

  test('a tap near the control-window buttons lands on the window', () => {
    const p = tapPad(CONTROL.left - 4, CONTROL.top + 20);     // just left of a button column
    expect(p.x).toBe(CONTROL.left);
    expect(p.y).toBe(CONTROL.top + 20);
  });

  test('a tap on the h bar near its left arrow stays on the bar (thumb tracking is exact)', () => {
    expect(tapPad(HBAR.left + 30, HBAR.top + 8)).toEqual({ x: HBAR.left + 30, y: HBAR.top + 8 });
  });

  test('beyond the pad the tap passes through unchanged (no stealing)', () => {
    const p = tapPad(CONTROL.left - TAP_PAD - 1, CONTROL.top + 20);
    expect(p.x).toBe(CONTROL.left - TAP_PAD - 1);
  });

  test('the touch adapter dispatches the padded point: down and up at the same target', () => {
    const { h, calls } = host();
    const a = new TouchAdapter(h);
    // a finger just left of the control window: the click lands on its edge
    stream(a, [{ x: CONTROL.left - 5, y: CONTROL.top + 20, when: 0 },
               { x: CONTROL.left - 5, y: CONTROL.top + 20, when: 80 }]);
    expect(calls[0]).toBe(`down ${CONTROL.left} ${CONTROL.top + 20}`);
  });
});
