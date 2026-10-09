// Heroes > Search… / the "?" slot for the human: the 0x643 enable rule (PPC DoSetupMenus) and the
// temple blessing (PPC FUN_1005447c -> FUN_10052900).
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { searchEnabled, templeRank } from '../../src/engine/search';
import { MAP_W } from '../../src/data/scenario';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';
import { App } from '../../src/ui/app';
import { Btn, buttonEnabled } from '../../src/ui/game/controlwin';
import { CMD, commandEnabled } from '../../src/ui/game/menus';
import { CONTROL } from '../../src/ui/game/layout';
import { TEMPLE_BLESS, type TempleWindow } from '../../src/ui/game/templewin';
import { addRecord, heroAt } from '../util/game';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

/** Erythea's sites: Lich Temple (the first temple), Balor's Pit (a ruin, hidden gold). */
const LICH = { x: 32, y: 7, si: 80 }, BALOR = { x: 54, y: 13 };
const LIGHT_INF = 0;   // unit type 0

function bless(s: GameState, w: Parameters<typeof apply>[2], armies: number[]) {
  const r = apply(s, { type: 'search', armies }, w);
  return { s: r.state, ev: r.events };
}

describe('the Search enable rule (PPC_0002.c:4161, command 0x643)', () => {
  test('a hero on a temple, a hero on an unsearched ruin', () => {
    const { w, s, hero } = heroAt(LICH.x, LICH.y);
    expect(searchEnabled(s, w, [hero])).toBe(true);
    Object.assign(s.armies[hero]!, BALOR);
    expect(searchEnabled(s, w, [hero])).toBe(true);
  });
  test('a stack without a hero: a temple yes, a ruin no', () => {
    const { w, s } = heroAt(86, 8);
    const li = addRecord(s, w, 0, LICH.x, LICH.y, [LIGHT_INF]);
    expect(searchEnabled(s, w, [li])).toBe(true);
    Object.assign(s.armies[li]!, BALOR);
    expect(searchEnabled(s, w, [li])).toBe(false);
  });
  test('no moves left, a searched ruin, off a site, another side: no', () => {
    const { w, s, hero } = heroAt(LICH.x, LICH.y, 0);
    expect(searchEnabled(s, w, [hero])).toBe(false);
    s.armies[hero]!.mp = 5;
    Object.assign(s.armies[hero]!, BALOR);
    s.tileFlags[BALOR.y * MAP_W + BALOR.x] = s.tileFlags[BALOR.y * MAP_W + BALOR.x]! | 0x40;
    expect(searchEnabled(s, w, [hero])).toBe(false);
    Object.assign(s.armies[hero]!, { x: 86, y: 8 });
    expect(searchEnabled(s, w, [hero])).toBe(false);
    const theirs = addRecord(s, w, 1, LICH.x, LICH.y, [LIGHT_INF]);
    expect(searchEnabled(s, w, [theirs])).toBe(false);
  });
});

describe('the temple blessing (FUN_10052900)', () => {
  test('a stack without a hero: +1 strength per unit, once per temple', () => {
    const { w, s } = heroAt(86, 8);
    const li = addRecord(s, w, 0, LICH.x, LICH.y, [LIGHT_INF, LIGHT_INF, LIGHT_INF], [3, 4, 9]);
    const r1 = bless(s, w, [li]);
    expect(r1.ev).toEqual([{ type: 'blessed', site: LICH.si, count: 3 }]);   // "3 armies have been blessed!"
    expect(r1.s.armies[li]!.strength.slice(0, 3)).toEqual([4, 5, 9]);      // at most 9
    expect(r1.s.armies[li]!.power).toBe((4 + 5 + 9) * 2);
    const r2 = bless(r1.s, w, [li]);
    expect(r2.ev).toEqual([{ type: 'blessed', site: LICH.si, count: 0 }]);  // "We have already blessed thee!"
    expect(r2.s.armies[li]!.strength.slice(0, 3)).toEqual([4, 5, 9]);
  });
  test('a hero gains 1 strength and 1 XP; only the selected records are blessed', () => {
    const { w, s, hero } = heroAt(LICH.x, LICH.y);
    const other = addRecord(s, w, 0, LICH.x, LICH.y, [LIGHT_INF]);
    const str = s.armies[hero]!.strength[0]!, xp = s.armies[hero]!.xp[0]!;
    const r = bless(s, w, [hero]);
    expect(r.ev).toEqual([{ type: 'blessed', site: LICH.si, count: 1 }]);    // "Thou hast been blessed!"
    expect(r.s.armies[hero]!.strength[0]).toBe(str + 1);
    expect(r.s.armies[hero]!.xp[0]).toBe(xp + 1);
    expect(r.s.armies[hero]!.types[0]).toBe(HERO);
    expect(r.s.armies[other]!.strength[0]).toBe(s.armies[other]!.strength[0]);
    // the other record is still unblessed there
    expect(bless(r.s, w, [other]).ev).toEqual([{ type: 'blessed', site: LICH.si, count: 1 }]);
  });
  test('each of the first four temples blesses once; a fifth blesses nobody', () => {
    const { w, s } = heroAt(86, 8);
    expect([80, 95, 100, 115].map(si => templeRank(s, si))).toEqual([0, 1, 2, 3]);
    const li = addRecord(s, w, 0, LICH.x, LICH.y, [LIGHT_INF], [3]);
    const r1 = bless(s, w, [li]);
    Object.assign(r1.s.armies[li]!, { x: 58, y: 61 });                       // Earth Temple
    const r2 = bless(r1.s, w, [li]);
    expect(r2.ev).toEqual([{ type: 'blessed', site: 95, count: 1 }]);
    expect(r2.s.armies[li]!.strength[0]).toBe(5);
    // a ruin made a temple ahead of them pushes the Red Temple out of the four
    const t = structuredClone(s);
    t.cities[81]!.site.kind = 1;
    expect(templeRank(t, 115)).toBe(-1);
  });
  test('a ruin search is not sent to the engine: nothing happens', () => {
    const { w, s, hero } = heroAt(BALOR.x, BALOR.y);
    expect(bless(s, w, [hero]).ev).toEqual([]);
  });
});

describe('the "?" slot in the app', () => {
  const tick = () => new Promise(r => setTimeout(r, 0));
  async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); }
  async function click(app: App, x: number, y: number) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); app.render(); }
  async function toPlay() {
    const app = new App(testAssets(), { seed: 1 });
    void app.run();
    app.render(); await tick();
    app.selectScenario('Erythea Campaign');
    app.key(kev('Enter')); await tick(); app.render();
    app.key(kev('Enter')); await settle(app); app.render();
    for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) await click(app, x, y);
    return app;
  }
  const SLOT = { x: CONTROL.left + 8 + 17, y: CONTROL.top + 69 + 17 };

  test('a stack without a hero on a temple: the slot and the menu item are live, a click blesses', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const li = addRecord(ctl.state, ctl.w, 0, LICH.x, LICH.y, [LIGHT_INF], [3]);
    ctl.select(li);
    expect(buttonEnabled(ctl, Btn.Slot0)).toBe(true);
    expect(commandEnabled(ctl, CMD.search)).toBe(true);
    await click(app, SLOT.x, SLOT.y);
    expect(ctl.state.armies[li]!.strength[0]).toBe(4);
    expect(ctl.phase).toBe('dialog');                                         // the notice
    expect(app.wm.topModal()?.name).toBe('notice');
    app.key(kev('Enter')); await settle(app);
    expect(ctl.phase).toBe('play');
  });
  test('a hero on a temple: View 4110 first, Bless blesses', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const hero = ctl.state.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
    Object.assign(ctl.state.armies[hero]!, { x: LICH.x, y: LICH.y, group: 0 });
    ctl.select(hero);
    const str = ctl.state.armies[hero]!.strength[0]!;
    await click(app, SLOT.x, SLOT.y);
    const tw = app.wm.topModal() as TempleWindow;
    expect(tw.name).toBe('temple');
    expect(ctl.state.armies[hero]!.strength[0]).toBe(str);
    await click(app, tw.content.left + TEMPLE_BLESS.left + 5, tw.content.top + TEMPLE_BLESS.top + 5);
    expect(ctl.state.armies[hero]!.strength[0]).toBe(str + 1);
    expect(app.wm.topModal()?.name).toBe('notice');
  });
  test('no moves left: the slot is dead', async () => {
    const app = await toPlay();
    const ctl = app.game!.ctl;
    const li = addRecord(ctl.state, ctl.w, 0, LICH.x, LICH.y, [LIGHT_INF], [3]);
    ctl.state.armies[li]!.mp = 0;
    ctl.select(li);
    expect(buttonEnabled(ctl, Btn.Slot0)).toBe(false);
    await click(app, SLOT.x, SLOT.y);
    expect(ctl.state.armies[li]!.strength[0]).toBe(3);
    expect(ctl.phase).toBe('play');
  });
});
