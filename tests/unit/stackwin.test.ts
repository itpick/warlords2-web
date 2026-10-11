// The stack group dialog (src/ui/game/stackwin.ts, main.c ShowStackDialog at 23917): the
// working copy's toggles, Group All / Ungroup All, OK committing through the engine's
// setGroups and Cancel leaving everything, the modal geometry, and the draw's row shape.
import { describe, expect, test } from 'vitest';
import { heroAt, addRecord } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { StackWindow } from '../../src/ui/game/stackwin';
import { GameFlow } from '../../src/ui/game/flow';
import { ev, kev } from '../util/events';
import { makeGamePort } from '../../src/gfx/gameport';
import { testAssets } from '../util/harness';

async function settled(n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('the stack group dialog (ShowStackDialog, main.c:23917)', () => {
  /** A hero with a second record on the tile (the dialog needs more than one). */
  function heroPair() {
    const h = heroAt(88, 16);
    addRecord(h.s, h.w, 0, 88, 16, [2]);
    return h;
  }

  test('G opens it; the working copy toggles; OK commits through the engine; Escape leaves', async () => {
    const h = heroPair();
    const g = gameScreen(h.w, h.s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { wait: () => Promise.resolve() });
    void flow;
    g.ctl.select(h.hero);
    expect(g.ctl.selection!.slots.length).toBeGreaterThan(1);
    g.key('g');
    await settled();
    const win = g.wm.topModal();
    expect(win?.name).toBe('stack');
    const sw = win as unknown as StackWindow & { slots: { army: number; group: number; selected: boolean }[]; content: { left: number; top: number } };
    // the working copy starts as the selection's
    expect(sw.slots).toEqual(g.ctl.selection!.slots.map(sl => ({ ...sl })));
    // toggle slot 1 into the group (StackToggleSlot through the shared helper)
    sw.mouseDown(ev(sw.content.left + 100, sw.content.top + 60 + 1 * 30 + 15));
    expect(sw.slots[1]!.selected).toBe(true);
    // Group All selects everything in one group
    sw.mouseDown(ev(sw.content.left + 50, sw.content.top + 60 + 8 * 30 + 6 + 11));
    expect(sw.slots.every(sl => sl.selected)).toBe(true);
    // Ungroup All: every slot its own group, only the first selected
    sw.mouseDown(ev(sw.content.left + 140, sw.content.top + 60 + 8 * 30 + 6 + 11));
    expect(sw.slots[0]!.selected).toBe(true);
    expect(sw.slots[1]!.selected).toBe(false);
    // toggle slot 1 back in and commit with Return
    sw.mouseDown(ev(sw.content.left + 100, sw.content.top + 60 + 1 * 30 + 15));
    expect(sw.slots.map(sl => sl.selected)).toEqual([true, true]);
    sw.key(kev('Return'));
    await settled();
    // the commit rode the engine: the group tags landed on the records (a same nonzero tag)
    const a1 = g.ctl.state.armies[sw.slots[1]!.army]!;
    expect(a1.group).toBe(g.ctl.state.armies[sw.slots[0]!.army]!.group);
    expect(g.ctl.selectedArmies().length).toBe(2);
    // the dialog is gone
    expect(g.wm.topModal()?.name).not.toBe('stack');
  });

  test('Escape closes without committing: the records keep their groups', async () => {
    const h = heroPair();
    const g = gameScreen(h.w, h.s, 'map_t1_full.png', c => { c.controlsLive = true; });
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { wait: () => Promise.resolve() });
    void flow;
    g.ctl.select(h.hero);
    const before = g.ctl.state.armies.map(a => a.group);
    g.key('g');
    await settled();
    const win = g.wm.topModal() as unknown as StackWindow & { mouseDown: (e: { x: number; y: number }) => void; content: { left: number; top: number } };
    win.mouseDown(ev(win.content.left + 100, win.content.top + 60 + 15));
    win.key(kev('Escape'));
    await settled();
    expect(g.wm.topModal()?.name).not.toBe('stack');
    expect(g.ctl.state.armies.map(a => a.group)).toEqual(before);
  });

  test('the dialog is the original 340x320 dBox centred on the desk; the rows draw', () => {
    const h = heroPair();
    const g = gameScreen(h.w, h.s, 'map_t1_full.png', c => { c.controlsLive = true; });
    g.ctl.select(h.hero);
    g.key('g');
    // no flow here: build the window the way the flow would
    const win = new StackWindow(testAssets(), g.ctl);
    expect(win.name).toBe('stack');
    expect(win.layer).toBe('modal');
    expect(win.content).toEqual({ left: 342, top: 234, right: 682, bottom: 554 });
    const p = makeGamePort(testAssets(), 1024, 768);
    win.draw(p);
    const idx = (x: number, y: number) => p.pixels[y * 1024 + x]!;
    // the marble (PICT 1001) covers the frame as the original's DrawMarbleBackground does:
    // its (0,0) is the marble's dark edge; the slot rows draw over it
    expect(idx(win.content.left, win.content.top)).toBe(p.clut.color2Index([87, 87, 87]));
    // slot 0's row: selected, so the yellow fill (0xFFFF,0xFFFF,0xAAAA) shows past the sprite
    expect(idx(win.content.left + 100, win.content.top + 60 + 15)).toBe(p.clut.color2Index([0xff, 0xff, 0xaa]));
    // an empty row of the 8-row table: 0xBBBB
    expect(idx(win.content.left + 100, win.content.top + 60 + 3 * 30 + 15)).toBe(p.clut.color2Index([0xbb, 0xbb, 0xbb]));
  });
});
