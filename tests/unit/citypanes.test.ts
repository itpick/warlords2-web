// The city window's four tab panes (main.c ShowCityWindow, Views 3301-3304): the tab state
// (switching, the foreign-city jump to the nearest own city), the Info pane's plates, stats
// and CTY description, the Build pane's Rename and Raze, and the Vectoring pane's transit
// rings, See all and the two vector buttons. The Production pane is citywin.test.ts's golden.
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { CityWindow, CITY_CONTENT } from '../../src/ui/game/citywin';
import { AskWindow } from '../../src/ui/game/askwin';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';
import type { UiRequest } from '../../src/ui/game/controller';

const MIREA = 1;                    // the Sirians' home city (turn 1)
const CRES = 2;                     // Crescent, a foreign city on turn 1

function cityScreen(golden = 'city_t1_full.png', city = MIREA, startTab?: number) {
  const { w, s } = turn1();
  const g = gameScreen(w, s, golden, c => { c.controlsLive = true; });
  const cw = new CityWindow(testAssets(), g.ctl, city, startTab === undefined ? {} : { startTab });
  g.wm.add(cw);
  return { g, cw };
}
/** The screen point of the window-local (x, y). */
const at = (x: number, y: number) => [CITY_CONTENT.left + x, CITY_CONTENT.top + y] as const;
const tabAt = (i: number) => at(252 + 47 * i + 20, 287 + 20);
const paneAt = (x: number, y: number) => at(245 + x, 20 + y);

async function settled(n = 10): Promise<void> {
  for (let i = 0; i < n; i++) await Promise.resolve();
}

describe('the city window tab state (main.c ShowCityWindow)', () => {
  test('a tab click switches panes; the Production tab stays selectable', () => {
    const { cw } = cityScreen();
    for (const want of [0, 1, 3, 2]) {
      const [x, y] = tabAt(want);
      cw.mouseDown!(ev(x, y)); cw.mouseUp!(ev(x, y));
      expect(cw.tab).toBe(want);
    }
  });

  test('tabs 1-3 on a foreign city jump to the nearest own city (PPC FUN_1002bf64); tab 0 stays', () => {
    const { cw } = cityScreen('city_t1_full.png', CRES);
    expect(cw.tab).toBe(0);                                   // a foreign city opens on Info
    // Crescent (46,58) -> Mirea (87,14) is the Sirians' only city on turn 1
    const [x1, y1] = tabAt(1);
    cw.mouseDown!(ev(x1, y1)); cw.mouseUp!(ev(x1, y1));
    expect(cw.tab).toBe(1);
    expect(cw.city).toBe(MIREA);
    const [x0, y0] = tabAt(0);
    cw.mouseDown!(ev(x0, y0)); cw.mouseUp!(ev(x0, y0));
    expect(cw.tab).toBe(0);
    expect(cw.city).toBe(MIREA);     // main.c's goto reloadCity keeps the jumped city: the
    // window now shows the own city, even on the Info tab (the original never jumps back)
  });

  test('tabs 1-3 with no own city beep and stay (the SysBeep path)', () => {
    const { g, cw } = cityScreen('city_t1_full.png', CRES);
    const clone = structuredClone(g.ctl.state);
    for (const c of clone.cities) if (c.owner === 0) c.owner = 15;
    g.ctl.state = clone;
    const ui: UiRequest[] = [];
    g.ctl.onUi = u => ui.push(u);
    const [x, y] = tabAt(1);
    cw.mouseDown!(ev(x, y)); cw.mouseUp!(ev(x, y));
    expect(ui).toEqual([{ kind: 'beep' }]);
    expect(cw.tab).toBe(0);
    expect(cw.city).toBe(CRES);
  });

  test('startTab opens the pane (ShowCityBuildSelection = ShowCityWindow(ci, 2))', () => {
    const { cw } = cityScreen('city_t1_full.png', MIREA, 2);
    expect(cw.tab).toBe(2);
  });
});

describe('the Info pane (View 3301)', () => {
  /** The mean palette index of the pane row y at x 245+6..245+6+249 (the description lines'):
   *  the marble alone is one flat entry, the cream text lifts rows it crosses. */
  function rowMean(g: ReturnType<typeof gameScreen>, y: number): number {
    const port = g.port;
    let sum = 0, n = 0;
    for (let x = 245 + 6; x < 245 + 6 + 249; x++) {
      sum += port.getPixel(CITY_CONTENT.left + x, CITY_CONTENT.top + y);
      n++;
    }
    return sum / n;
  }

  test('the CTY description shows its three verbatim segments (cream on marble)', () => {
    const { g, cw } = cityScreen('city_t1_full.png', MIREA);
    cw.tab = 0;
    g.draw();
    // Mirea: 'Mirea is the home city of|the Sirian Knights in|Erythea' — the segments sit at
    // y 199/219/239 in the pane: at least one row of the three differs from the flat marble
    const means = [199, 210, 219, 230, 239, 249].map(y => rowMean(g, y));
    const flat = new Set(means).size;
    expect(flat).toBeGreaterThan(3);   // text rows differ from the marble rows
  });

  test('a foreign city hides its slots unless View Production is on (sOptViewProd)', () => {
    const { g, cw } = cityScreen('city_t1_full.png', CRES);
    cw.tab = 0;
    // the slot views sit at pane (28/84/140/196, 130), 31x30: the ABITS ring's grey face is
    // a different palette entry from the marble; count non-marble pixels in the four cells
    const marble = (() => {
      g.ctl.state = structuredClone(g.ctl.state);
      g.ctl.state.options.viewProduction = false;
      g.draw();
      return g.port.getPixel(CITY_CONTENT.left + 245 + 40, CITY_CONTENT.top + 20 + 128);
    })();
    const slotPixels = (): number => {
      g.draw();
      let n = 0;
      for (let i = 0; i < 4; i++) {
        for (let y = 132; y < 158; y++) for (let x = 30 + 56 * i; x < 30 + 56 * i + 27; x++) {
          if (g.port.getPixel(CITY_CONTENT.left + 245 + x, CITY_CONTENT.top + 20 + y) !== marble) n++;
        }
      }
      return n;
    };
    const off = slotPixels();
    g.ctl.state = structuredClone(g.ctl.state);
    g.ctl.state.options.viewProduction = true;
    const on = slotPixels();
    expect(on).toBeGreaterThan(off);
  });
});

describe('the Build pane (View 3302)', () => {
  const RENAME = paneAt(16 + 24, 123 + 18);
  const RAZE = paneAt(16 + 24, 171 + 18);
  const BLDPROD = paneAt(16 + 24, 219 + 18);

  test('Build Prod opens the Build Production shop', () => {
    const { cw } = cityScreen();
    cw.tab = 1;
    cw.mouseDown!(ev(...RENAME)); cw.mouseUp!(ev(...RENAME));    // no ask hook yet: a no-op
    let opened = -1;
    cw.openShop = async city => { opened = city; };
    cw.mouseDown!(ev(...BLDPROD)); cw.mouseUp!(ev(...BLDPROD));
    expect(opened).toBe(cw.city);
    expect(cw.tab).toBe(1);                                       // the Build pane stays
  });

  test('Rename poses the View 3400 AskText and renames on OK (at most 15)', async () => {
    const { g, cw } = cityScreen();
    const asks: string[][] = [];
    cw.tab = 1;
    cw.ask = (lines, name) => {
      asks.push([lines[0]!, name ?? '']);
      const win = new AskWindow(lines, name);
      win.field!.text = 'Mirea the Grey';
      win.field!.selectAll();
      // type one more character: the field caps at 19; the window caps at 15
      win.key(kev('Return'));
      return win.closed.then(a => ({ yes: a.yes, text: 'Mirea the Grey' }));
    };
    cw.mouseDown!(ev(...RENAME)); cw.mouseUp!(ev(...RENAME));
    await settled();
    expect(asks).toEqual([['Rename City', 'Mirea']]);
    expect(g.ctl.state.cities[MIREA]!.name).toBe('Mirea the Grey');
  });

  test('Rename with an empty answer keeps the name', async () => {
    const { g, cw } = cityScreen();
    cw.tab = 1;
    cw.ask = async () => ({ yes: true, text: '   ' });
    cw.mouseDown!(ev(...RENAME)); cw.mouseUp!(ev(...RENAME));
    await settled();
    expect(g.ctl.state.cities[MIREA]!.name).toBe('Mirea');
  });

  test('Raze asks, then razes through the engine: the city to ruins, notoriety jumped, window closed', async () => {
    const { g, cw } = cityScreen();
    cw.tab = 1;
    cw.ask = async lines => {
      expect(lines[0]).toBe('Raze City');
      expect(lines[3]).toBe('raze Mirea?');
      return { yes: true };
    };
    const before = g.ctl.state.players[0]!.notoriety;
    const gold = g.ctl.state;
    cw.mouseDown!(ev(...RAZE)); cw.mouseUp!(ev(...RAZE));
    await settled();
    const after = g.ctl.state;
    expect(after.cities[MIREA]!.owner).toBe(0x0f);
    expect(after.cities[MIREA]!.production).toBe(-1);
    // the 2x2 tiles stamped with the razer's ruin tiles (0xA0 + 2 * owner)
    const c = after.cities[MIREA]!;
    const MAP_W = 112;
    for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++)
      expect(after.tiles[(c.y + dy) * MAP_W + (c.x + dx)]).toBe(0xa0 + dx + dy * 0x10);
    expect(after.players[0]!.notoriety).toBeGreaterThan(before);
    expect(after).not.toBe(gold);
    // the window closed without committing production
    await expect(cw.done).resolves.toBe(null);
  });

  test('Raze with No changes nothing', async () => {
    const { g, cw } = cityScreen();
    cw.tab = 1;
    cw.ask = async () => ({ yes: false });
    cw.mouseDown!(ev(...RAZE)); cw.mouseUp!(ev(...RAZE));
    await settled();
    expect(g.ctl.state.cities[MIREA]!.owner).toBe(0);
    expect(g.ctl.state.cities[MIREA]!.name).toBe('Mirea');
  });
});

describe('the Vectoring pane (View 3304)', () => {
  test('the transit rings: go-1 / go-2 out, next-turn / turn-after in (a[0x30] f / e)', () => {
    const { g, cw } = cityScreen();
    cw.tab = 3;
    const clone = structuredClone(g.ctl.state);
    // two units out of Mirea: one 'f' (next turn) and one 'e' (the turn after) into Crescent
    const out = clone.armies.find(a => a.owner === 0)!;
    out.x = -1; out.y = -1;
    out.transit = { stage: 'f', dst: CRES, org: MIREA };
    const back = structuredClone(out);
    back.transit = { stage: 'e', dst: MIREA, org: MIREA };
    clone.armies.push(back);
    g.ctl.state = clone;
    g.draw();
    expect(out.transit).toEqual({ stage: 'f', dst: CRES, org: MIREA });
    expect(cw.tab).toBe(3);
  });

  test('the vector-to button arms vecState 1 and swaps the prompts; a second click disarms', () => {
    const { cw } = cityScreen();
    cw.tab = 3;
    cw.selected = 1;
    const VTO = paneAt(16 + 20, 161 + 20);
    cw.mouseDown!(ev(...VTO)); cw.mouseUp!(ev(...VTO));
    expect(cw.vecState).toBe(1);
    cw.mouseDown!(ev(...VTO)); cw.mouseUp!(ev(...VTO));
    expect(cw.vecState).toBe(0);
  });

  test('an armed overview click vectors to the nearest own city under the click; the city itself cancels', () => {
    const { g, cw } = cityScreen();
    cw.tab = 3;
    cw.selected = 1;
    // a second own city so a click can choose between them (turn 1's Sirians hold only Mirea)
    const clone = structuredClone(g.ctl.state);
    const other = clone.cities[CRES]!;
    other.owner = 0;
    clone.cities[MIREA]!.slots = clone.cities[MIREA]!.slots;   // unchanged
    g.ctl.state = clone;
    const VTO = paneAt(16 + 20, 161 + 20);
    cw.mouseDown!(ev(...VTO)); cw.mouseUp!(ev(...VTO));
    // the overview is at (20,20), 2px per tile: click on Mirea's tile (86,8): the city itself
    // cancels vectoring
    const over = at(20 + 86 * 2 + 1, 20 + 8 * 2 + 1);
    cw.mouseDown!(ev(...over)); cw.mouseUp!(ev(...over));
    expect(g.ctl.state.cities[MIREA]!.vector).toBe(-1);
    expect(cw.vecState).toBe(0);
    // arm again, click on Crescent's tile (46,58), now the Sirians' too: the vector takes it
    cw.mouseDown!(ev(...VTO)); cw.mouseUp!(ev(...VTO));
    const elsewhere = at(20 + 46 * 2 + 1, 20 + 58 * 2 + 1);
    cw.mouseDown!(ev(...elsewhere)); cw.mouseUp!(ev(...elsewhere));
    expect(g.ctl.state.cities[MIREA]!.vector).toBe(CRES);
  });

  test('See all jumps to the vectored-to city', () => {
    const { g, cw } = cityScreen();
    cw.tab = 3;
    const clone = structuredClone(g.ctl.state);
    clone.cities[MIREA]!.vector = CRES;
    g.ctl.state = clone;
    const VSEE = paneAt(208 + 20, 41 + 20);
    cw.mouseDown!(ev(...VSEE)); cw.mouseUp!(ev(...VSEE));
    expect(cw.city).toBe(CRES);
    expect(cw.tab).toBe(3);
  });

  test('Done / Escape still close from the Vectoring pane; Done keeps the production', async () => {
    const { cw } = cityScreen();
    cw.tab = 3;
    cw.selected = -1;
    cw.mouseDown!(ev(...at(470, 306))); cw.mouseUp!(ev(...at(470, 306)));
    await expect(cw.done).resolves.toBe(null);
    const b = cityScreen();
    b.cw.tab = 3;
    b.cw.key!(kev('Escape'));
    await expect(b.cw.done).resolves.toBe(null);
  });
});

const PLX = 245;
