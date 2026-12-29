// The human's ruin and sage search (FUN_100539e8 / FUN_1005447c) and leaving a found item.
import { describe, expect, test } from 'vitest';
import { apply, type Command } from '../../src/engine/commands';
import { searchEnabled, siteAt } from '../../src/engine/search';
import { SITE_ALLIES, SITE_GOLD, SITE_ITEM, SITE_SAGE } from '../../src/engine/init';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_RUIN } from '../../src/engine/heroes';
import { MAP_W } from '../../src/data/scenario';
import { heroAt } from '../util/game';
import { HERO } from '../../src/data/units';
import { App } from '../../src/ui/app';
import { NO_MODS } from '../../src/ui/events';
import { CMD } from '../../src/ui/game/menus';
import type { SageWindow, SiteWindow } from '../../src/ui/game/sitewins';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';

const BALOR = { x: 54, y: 13 };

function at(kind: number, guardian = 0) {
  const g = heroAt(BALOR.x, BALOR.y);
  const si = siteAt(g.s, BALOR.x, BALOR.y);
  Object.assign(g.s.cities[si]!.site, { kind, guardian, searchable: 1, hard: 0 });
  return { ...g, si };
}
type G = ReturnType<typeof at>;
const run = (g: G, c: Command) => apply(g.s, c, g.w);
const searched = (r: ReturnType<typeof run>) => r.events.find(e => e.type === 'searched') as Extract<(typeof r.events)[number], { type: 'searched' }>;
const bit = (s: G['s']) => s.tileFlags[BALOR.y * MAP_W + BALOR.x]! & 0x40;

describe('the ruin search', () => {
  test('gold: the side is paid, the hero gains 3 XP, the ruin is spent', () => {
    const g = at(SITE_GOLD);
    const r = run(g, { type: 'search', armies: [g.hero] });
    const e = searched(r), found = e.found as { kind: 'gold'; gold: number };
    expect(found.kind).toBe('gold');
    expect(found.gold).toBeGreaterThanOrEqual(503);
    expect(r.state.players[0]!.gold).toBe(g.s.players[0]!.gold + found.gold);
    expect(r.state.armies[g.hero]!.xp[0]).toBe(g.s.armies[g.hero]!.xp[0]! + 3);
    expect(bit(r.state)).toBe(0x40);
    expect(searchEnabled(r.state, g.w, [g.hero])).toBe(false);
  });
  test('allies join', () => {
    const g = at(SITE_ALLIES);
    const r = run(g, { type: 'search', armies: [g.hero] });
    const found = searched(r).found as { kind: 'allies'; unit: number; count: number };
    expect(found.count).toBeGreaterThan(0);
    expect(r.state.armies.length).toBe(g.s.armies.length + found.count);
  });
  test('an item is carried, and can be left on the ground', () => {
    const g = at(SITE_ITEM);
    g.s.cities[g.si]!.site.item = 10;
    g.s.items[10]!.status = ITEM_ST_RUIN;
    const r = run(g, { type: 'search', armies: [g.hero] });
    expect(searched(r).found).toEqual({ kind: 'item', item: 11 });
    expect(r.state.items[10]!.status).toBe(ITEM_ST_CARRIED);
    const left = apply(r.state, { type: 'leaveItem', item: 11 }, g.w).state;
    expect(left.items[10]).toMatchObject({ status: ITEM_ST_GROUND, x: BALOR.x, y: BALOR.y, carrier: -1 });
    expect(left.armies[g.hero]!.items).not.toContain(11);
  });
  test('a guardian that wins slays the hero and leaves the ruin', () => {
    const g = at(SITE_GOLD, 1);
    g.s.armies[g.hero]!.strength[0] = -100;
    const r = run(g, { type: 'search', armies: [g.hero] });
    expect(searched(r)).toMatchObject({ slain: true, found: null });
    expect(r.state.armies.length).toBe(g.s.armies.length - 1);
    expect(bit(r.state)).toBe(0);
  });
  test('a sage: nothing without a choice; money pays; a map reveals', () => {
    const g = at(SITE_SAGE);
    expect(run(g, { type: 'search', armies: [g.hero] }).events).toEqual([]);
    const money = run(g, { type: 'search', armies: [g.hero], sage: { choice: 'money' } });
    const found = searched(money).found as { kind: 'sageMoney'; gold: number };
    expect(money.state.players[0]!.gold).toBe(g.s.players[0]!.gold + found.gold);
    expect(bit(money.state)).toBe(0x40);
    g.s.fogExplored = g.s.fogExplored.map(row => structuredClone(row));
    const map = run(g, { type: 'search', armies: [g.hero], sage: { choice: 'maps', at: { x: 20, y: 100 } } });
    expect(searched(map).found).toEqual({ kind: 'sageMap' });
    expect(bit(map.state)).toBe(0x40);
  });
});

describe('in the app', () => {
  const tick = () => new Promise(r => setTimeout(r, 0));
  async function settle(app: App) { for (let i = 0; i < 50 && !(app.game?.flow.idle ?? true); i++) await tick(); await tick(); app.render(); }
  async function click(app: App, x: number, y: number, mods = NO_MODS) {
    app.mouseDown({ ...ev(x, y), mods }); app.mouseUp({ ...ev(x, y), mods }); await settle(app);
  }
  async function toPlay() {
    const app = new App(testAssets(), { seed: 1 });
    void app.run();
    app.render(); await tick();
    app.selectScenario('Erythea Campaign');
    app.key(kev('Enter')); await tick(); app.render();
    app.key(kev('Enter')); await settle(app);
    for (const [x, y] of [[510, 320], [703, 470], [718, 455]] as const) await click(app, x, y);
    return app;
  }
  async function clickTile(app: App, x: number, y: number) {
    const ctl = app.game!.ctl, L = ctl.layout, t = 40 * ctl.tile();
    ctl.centerOn(x, y); app.render();
    await click(app, L.mapContent.left + x * t - ctl.view.x + t / 2, L.mapContent.top + y * t - ctl.view.y + t / 2);
  }
  const top = (app: App) => app.wm.topModal()?.name;

  test('a click on a ruin, a temple and a foreign city shows its details', async () => {
    const app = await toPlay(), ctl = app.game!.ctl;
    ctl.command(0x0580); ctl.selection = null;
    await clickTile(app, BALOR.x, BALOR.y);
    expect(top(app)).toBe('site');
    expect((app.wm.topModal() as SiteWindow).lines().slice(0, 3)).toEqual(['Type: Ruin', 'Explored: No', 'The God of the Isle of the Pit']);
    app.key(kev('Enter')); await settle(app);
    expect(ctl.phase).toBe('play');
    await clickTile(app, 32, 7);
    expect((app.wm.topModal() as SiteWindow).lines()[0]).toBe('Type: Temple');
    app.key(kev('Enter')); await settle(app);
    const foreign = ctl.state.cities.find((k, i) => i < ctl.state.cityCount && k.owner !== 0)!;
    await clickTile(app, foreign.x, foreign.y);
    expect(top(app)).toBe('city');
  });

  test('Search on a ruin shows View 4100; on a sage, View 4120', async () => {
    const app = await toPlay(), ctl = app.game!.ctl;
    const hero = ctl.state.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
    const si = siteAt(ctl.state, BALOR.x, BALOR.y);
    Object.assign(ctl.state.cities[si]!.site, { kind: SITE_GOLD, guardian: 0, searchable: 1 });
    Object.assign(ctl.state.armies[hero]!, { x: BALOR.x, y: BALOR.y, group: 0 });
    ctl.select(hero);
    app.command(CMD.search); await settle(app);
    expect(top(app)).toBe('search');
    app.key(kev('Enter')); await settle(app);
    expect(ctl.phase).toBe('play');
    Object.assign(ctl.state.cities[si]!.site, { kind: SITE_SAGE, searchable: 1 });
    ctl.state.tileFlags[BALOR.y * MAP_W + BALOR.x]! &= ~0x40;
    ctl.select(hero);
    app.command(CMD.search); await settle(app);
    const w = app.wm.topModal()!;
    expect(w.name).toBe('sage');
    const gold = ctl.state.players[0]!.gold;
    await click(app, (w as SageWindow).content.left + 374, (w as SageWindow).content.top + 321);
    expect(ctl.state.players[0]!.gold).toBeGreaterThan(gold);
    app.key(kev('Enter')); await settle(app);
    expect(ctl.phase).toBe('play');
  });
});
