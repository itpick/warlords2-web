// The Orders menu: the commands' engine effects, their enabled rules and their windows, each as
// the original's handler does it (menu commands 0x578..0x586).
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { apply } from '../../src/engine/commands';
import { parseSigns, signLines, SIGN_TERRAIN } from '../../src/engine/signposts';
import { citiesOf } from '../../src/engine/orders';
import { encodeSave, decodeSave } from '../../src/engine/save';
import { terrainAt } from '../../src/engine/terrain';
import { MAP_W } from '../../src/data/scenario';
import { loadWorld } from '../../src/data/world';
import { randomFile } from '../../src/data/randomMap';
import { HERO } from '../../src/data/units';
import { EMPTY } from '../../src/engine/armies';
import { CMD, commandEnabled } from '../../src/ui/game/menus';
import { FightOrderWindow, armAt, FIGHT_BUTTONS } from '../../src/ui/game/fightwin';
import { RESIGN_BUTTONS } from '../../src/ui/game/resignwin';
import { heroAt, turn1, addRecord, erythea } from '../util/game';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const tick = () => new Promise(r => setTimeout(r, 0));
async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); }
async function toPlay() {
  const app = new App(testAssets(), { seed: 1 });
  void app.run();
  app.render(); await tick();
  app.selectScenario('Erythea Campaign');
  app.key(kev('Enter')); await tick(); app.render();
  app.key(kev('Enter')); await settle(app); app.render();
  for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) { app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); app.render(); }
  return app;
}
async function order(app: App, cmd: number) { app.command(cmd); await settle(app); app.render(); }
/** A key to the front window (the window manager takes one only once it has been drawn). */
async function press(app: App, key: string) { app.render(); app.key(kev(key)); await settle(app); app.render(); }
/** The hero and a second unit on his tile, selected. */
async function withStack() {
  const app = await toPlay(), c = app.game!.ctl;
  const hero = c.state.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
  const s = structuredClone(c.state), h = s.armies[hero]!;
  addRecord(s, c.w, 0, h.x, h.y, [2]);
  c.state = s;
  c.select(hero);
  return { app, c, hero, second: s.armies.length - 1 };
}
const clickAt = async (app: App, win: { content: { left: number; top: number } }, r: { left: number; top: number; right: number; bottom: number }) => {
  const x = win.content.left + ((r.left + r.right) >> 1), y = win.content.top + ((r.top + r.bottom) >> 1);
  app.mouseDown(ev(x, y)); app.mouseUp(ev(x, y)); await settle(app); app.render();
};

describe('the engine', () => {
  test('Disband removes the records, drops a hero’s items and frees the tile', () => {
    const { w, s, hero } = heroAt(60, 60);
    s.items[0] = { ...s.items[0]!, status: 3, carrier: hero };
    s.armies[hero]!.items = [1, 0, 0, 0];
    s.tileFlags[60 * MAP_W + 60] = s.tileFlags[60 * MAP_W + 60]! | 0x10;
    const r = apply(s, { type: 'disband', armies: [hero] }, w).state;
    expect(r.armies.length).toBe(s.armies.length - 1);
    expect(r.armies.some(a => a.types[0] === HERO && a.owner === 0)).toBe(false);
    expect(r.items[0]).toMatchObject({ status: 1, carrier: -1, x: 60, y: 60 });
    expect(r.tileFlags[60 * MAP_W + 60]! & 0x30).toBe(0);
  });
  test('Defend leaves the units defending in group 1 and goes to the next group', () => {
    const { w, s, hero } = heroAt(60, 60);
    const two = addRecord(s, w, 0, 60, 60, [2]), far = addRecord(s, w, 0, 62, 60, [2]);
    const r = apply(s, { type: 'defend', armies: [hero, two] }, w);
    for (const i of [hero, two]) expect(r.state.armies[i]).toMatchObject({ defending: true, group: 1 });
    expect(r.events).toEqual([{ type: 'nextGroupSelected', armies: [far] }]);
  });
  test('Fight Order writes the side’s row only, and only a reordering of it', () => {
    const { w, s } = turn1();
    const row = s.fightOrder.slice(0, 29), next = [...row];
    [next[0], next[1]] = [next[1]!, next[0]!];
    const r = apply(s, { type: 'fightOrder', order: next }, w).state;
    expect(r.fightOrder.slice(0, 29)).toEqual(next);
    expect(r.fightOrder.slice(29)).toEqual(s.fightOrder.slice(29));
    expect(() => apply(s, { type: 'fightOrder', order: row.map(() => 0) }, w)).toThrow();
  });
  test('every scenario and a random world have a signpost on each tile of terrain 9', () => {
    const a = testAssets();
    for (const file of [...a.scenarios.map(x => x.file), randomFile(7, { water: 3, hills: 3, cities: 3, forest: 3 })]) {
      const w = loadWorld(a, file), signs = parseSigns(w.scenario.sgn);
      expect(signs.length, file).toBeGreaterThan(0);
      for (const g of signs) expect(w.scenario.scn[0x710 + w.scenario.map[g.y * 0xe0 + g.x * 2]!], `${file} ${g.x},${g.y}`).toBe(SIGN_TERRAIN);
    }
  });
  test('Change Signpost rewrites the sign under the stack, and a save keeps it', () => {
    const { w } = erythea();
    const g = parseSigns(w.scenario.sgn).find(x => x.line2 === 'Mirea')!;
    const { s, hero } = heroAt(g.x, g.y);
    expect(signLines(s, w, g.x, g.y)).toEqual(['Welcome to', 'Mirea']);
    const r = apply(s, { type: 'signpost', army: hero, line1: 'Keep out', line2: 'x'.repeat(80) }, w).state;
    expect(signLines(r, w, g.x, g.y)).toEqual(['Keep out', 'x'.repeat(49)]);
    expect(signLines(decodeSave(encodeSave(r), w), w, g.x, g.y)[0]).toBe('Keep out');
    expect(signLines(s, w, 0, 0)).toEqual(['0, 0', '']);
  });
  test('Resign razes the side’s cities and removes its units', () => {
    const { w, s } = turn1();
    const mine = citiesOf(s, w, 0);
    expect(mine.length).toBeGreaterThan(0);
    const r = apply(s, { type: 'resign' }, w).state;
    expect(citiesOf(r, w, 0)).toEqual([]);
    for (const ci of mine) expect(terrainAt(r, w, r.cities[ci]!.x, r.cities[ci]!.y)).not.toBe(10);
    expect(r.armies.some(a => a.owner === 0 && a.types[0] !== EMPTY)).toBe(false);
    const after = apply(r, { type: 'endTurn' }, w);
    expect(after.state.players[0]!.alive).toBe(false);
  });
});

describe('the menu', () => {
  test('Group Stack and Ungroup, from the menu and ⌘G / ⇧⌘G', async () => {
    const { app, c, hero, second } = await withStack();
    expect(commandEnabled(c, CMD.groupStack)).toBe(true);
    expect(commandEnabled(c, CMD.ungroup)).toBe(false);
    app.key(kev('g', { command: true })); await settle(app);
    expect(c.selectedArmies()).toEqual(expect.arrayContaining([hero, second]));
    expect(c.state.armies[hero]!.group).toBe(c.state.armies[second]!.group);
    expect(c.state.armies[hero]!.group).not.toBe(0);
    expect(commandEnabled(c, CMD.groupStack)).toBe(false);
    app.key(kev('G', { command: true, shift: true })); await settle(app);
    expect(c.selectedArmies().length).toBe(1);
    expect(c.state.armies[second]!.group).toBe(0);
  });
  test('Show current army and Show army’s shadow centre the view', async () => {
    const { app, c, hero } = await withStack();
    const at = () => ({ ...c.view });
    expect(commandEnabled(c, CMD.showShadow)).toBe(false);
    c.send({ type: 'setPath', armies: [hero], to: { x: 20, y: 120 } });
    await order(app, CMD.showShadow);
    const shadow = at();
    c.centerOn(20, 120);
    expect(shadow).toEqual(at());
    await order(app, CMD.showArmy);
    const army = at(), a = c.state.armies[hero]!;
    c.centerOn(a.x, a.y);
    expect(army).toEqual(at());
  });
  test('Disband Group asks first', async () => {
    const { app, c, second } = await withStack();
    const n = c.state.armies.length;
    await order(app, CMD.disband);
    expect(app.wm.topModal()?.name).toBe('ask');
    await press(app, 'n');
    expect(c.state.armies.length).toBe(n);
    await order(app, CMD.disband);
    await press(app, 'y');
    expect(c.state.armies.length).toBe(n - 1);
    expect(c.selection).toBeNull();
    expect(c.phase).toBe('play');
    void second;
  });
  test('⌘; is Defend', async () => {
    const { app, c, hero } = await withStack();
    app.key(kev(';', { command: true })); await settle(app);
    expect(c.state.armies[hero]).toMatchObject({ defending: true, group: 1 });
  });
  test('Fight Order: swap two places, Done keeps it, Cancel does not', async () => {
    const app = await toPlay(), c = app.game!.ctl;
    const row = () => c.state.fightOrder.slice(0, 29);
    const before = row();
    await order(app, CMD.fightOrder);
    let win = app.wm.topModal() as FightOrderWindow;
    await clickAt(app, win, armAt(0));
    await clickAt(app, win, armAt(5));
    await clickAt(app, win, FIGHT_BUTTONS.cancel);
    expect(row()).toEqual(before);
    await order(app, CMD.fightOrder);
    win = app.wm.topModal() as FightOrderWindow;
    const first = win.unitAt(0), sixth = win.unitAt(5);
    await clickAt(app, win, armAt(0));
    await clickAt(app, win, armAt(5));
    await clickAt(app, win, FIGHT_BUTTONS.done);
    expect([row()[first], row()[sixth]]).toEqual([5, 0]);
    expect(c.phase).toBe('play');
  });
  test('Change Signpost: enabled on a signpost only, typed lines are kept', async () => {
    const { app, c, hero } = await withStack();
    expect(commandEnabled(c, CMD.signpost)).toBe(false);
    const s = structuredClone(c.state);
    Object.assign(s.armies[hero]!, { x: 71, y: 11 });
    c.state = s;
    c.select(hero);
    await order(app, CMD.signpost);
    app.render();
    for (const k of 'Beware') app.key(kev(k));
    await press(app, 'Enter');
    expect(signLines(c.state, c.w, 71, 11)).toEqual(['Beware', 'Mirea']);
  });
  test('a long press reads a signpost; a click does not (the original’s cursor 0)', async () => {
    const app = await toPlay(), c = app.game!.ctl;
    c.deselect();
    c.centerOn(71, 11);
    app.render();
    const t = c.tileScreen(71, 11), L = c.layout.mapContent;
    const at = ev(L.left + t.x + 20, L.top + t.y + 20);
    app.mouseDown(at); app.mouseUp(at); await settle(app);
    expect(app.wm.topModal()).toBeFalsy();
    app.inspect(at); await settle(app);
    expect(app.wm.topModal()?.name).toBe('notice');
    await press(app, 'Enter');
    expect(c.phase).toBe('play');
  });
  test('Fight Order: a unit dragged to another place moves there, the rest shifting', async () => {
    const app = await toPlay(), c = app.game!.ctl;
    await order(app, CMD.fightOrder);
    const win = app.wm.topModal() as FightOrderWindow;
    const was = Array.from({ length: 27 }, (_, k) => win.unitAt(k));
    const mid = (k: number) => ev(win.content.left + armAt(k).left + 16, win.content.top + armAt(k).top + 15);
    app.mouseDown(mid(1)); app.mouseMove(mid(4)); app.mouseUp(mid(4)); app.render();
    expect([0, 1, 2, 3, 4, 5].map(k => win.unitAt(k))).toEqual([was[0], was[2], was[3], was[4], was[1], was[5]]);
    expect(win.selected).toBe(4);
    await press(app, 'Escape');
  });
  test('Resign: Keep Playing does nothing; gracious is answered four times and burns all', async () => {
    const app = await toPlay(), c = app.game!.ctl;
    await order(app, CMD.resign);
    await press(app, 'Enter');
    expect(citiesOf(c.state, c.w, 0).length).toBeGreaterThan(0);
    await order(app, CMD.resign);
    await clickAt(app, app.wm.topModal() as never, RESIGN_BUTTONS.gracious);
    for (let i = 0; i < 4; i++) { expect(app.wm.topModal()?.name).toBe('notice'); await press(app, 'Enter'); }
    expect(citiesOf(c.state, c.w, 0)).toEqual([]);
    expect(commandEnabled(c, CMD.resign)).toBe(false);
    expect(c.phase).toBe('play');
  });
});
