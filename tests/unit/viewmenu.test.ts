// The View menu and the Game menu's windows: the enable rules (PPC FUN_1003f6e8), the city the
// window opens on, the Army Bonus and Items texts, Game Settings and the window toggles.
import { describe, expect, test } from 'vitest';
import { CMD, commandEnabled } from '../../src/ui/game/menus';
import { GameFlow } from '../../src/ui/game/flow';
import { panelHidden } from '../../src/ui/game/panels';
import { bonusText, fightList } from '../../src/ui/game/bonuswin';
import { itemLines } from '../../src/ui/game/itemswin';
import { nearestOwnCity, viewCentre } from '../../src/ui/game/viewrules';
import { apply } from '../../src/engine/commands';
import { gameScreen } from '../util/gamescreen';
import { heroAt } from '../util/game';
import { testAssets } from '../util/harness';

function screen() {
  const h = heroAt(88, 16);
  const g = gameScreen(h.w, h.s, 'map_t1_full.png', c => { c.controlsLive = true; });
  const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { wait: () => Promise.resolve() });
  return { ...g, ...h, flow };
}
const settled = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

describe('View and Game menus', () => {
  test('Stack needs a selection; the city panes need a city of one\'s own', () => {
    const g = screen();
    expect(commandEnabled(g.ctl, CMD.stack)).toBe(false);
    g.ctl.select(g.hero);
    expect(commandEnabled(g.ctl, CMD.stack)).toBe(true);
    for (const c of [CMD.armyBonuses, CMD.items, CMD.cities, CMD.build, CMD.production, CMD.vectoring, CMD.ruins])
      expect(commandEnabled(g.ctl, c)).toBe(true);
  });

  test('each View command opens its window; Production on the own city nearest the view', async () => {
    const g = screen();
    for (const [cmd, name] of [[CMD.armyBonuses, 'bonuses'], [CMD.items, 'items'], [CMD.cities, 'city'], [CMD.build, 'city'],
      [CMD.production, 'city'], [CMD.vectoring, 'city'], [CMD.ruins, 'city'], [CMD.gameSettings, 'settings'], [CMD.shortcuts, 'shortcuts']] as const) {
      const want = nearestOwnCity(g.ctl, viewCentre(g.ctl));
      g.flow.command(cmd);
      await settled();
      const w = g.wm.topModal() as unknown as { name: string; city?: number; tab?: number; key(e: unknown): boolean };
      expect(w.name).toBe(name);
      if (cmd === CMD.production) expect([w.city, w.tab]).toEqual([want, 2]);
      if (cmd === CMD.ruins) expect(w.tab).toBe(4);
      w.key({ key: 'Escape', mods: {} });
      await settled();
      expect(g.wm.topModal()).toBeNull();
      expect(g.ctl.phase).toBe('play');
    }
  });

  test('the three windows hide and come back', () => {
    const g = screen();
    const has = (n: string) => g.wm.ordered().some(w => w.name === n);
    const before = g.wm.ordered().length;
    g.flow.command(CMD.overviewWindow);
    expect(panelHidden(g.ctl, 'overview')).toBe(true);
    expect(g.wm.ordered().length).toBe(before - 1);
    g.flow.command(CMD.cleanUp);
    expect(g.wm.ordered().length).toBe(before - 1);
    g.flow.command(CMD.overviewWindow);
    expect(g.wm.ordered().length).toBe(before);
    expect(has('map')).toBe(true);
  });

  test('Game Settings: a side that stays human plays on; no human left is refused', () => {
    const g = screen();
    const all = g.s.players.map(p => ({ human: p.human, enhanced: false, observe: false }));
    const on = all.map((p, i) => (i === 1 ? { ...p, enhanced: true, observe: true } : p));
    const r = apply(g.s, { type: 'gameSettings', players: on }, g.w);
    expect([r.state.players[1]!.enhanced, r.state.players[1]!.observe, r.state.current]).toEqual([true, true, g.s.current]);
    expect(() => apply(g.s, { type: 'gameSettings', players: all.map(p => ({ ...p, human: false })) }, g.w)).toThrow();
  });

  test('Game Settings: the current side switched to computer play has its turn played', () => {
    const g = screen();
    const players = g.s.players.map((_, i) => ({ human: i === 1, enhanced: false, observe: false }));
    const r = apply(g.s, { type: 'gameSettings', players }, g.w);
    expect(r.state.current).toBe(1);
    expect(r.events.some(e => e.type === 'turnBegins')).toBe(true);
  });

  test('Army Bonus: 27 rows in fight order, the texts of STR# 164; Items sorted by kind', () => {
    const g = screen(), a = testAssets();
    const list = fightList(g.s.fightOrder, g.s.current, g.w.units.length);
    expect(list.length).toBe(27);
    expect(list.map(t => g.s.fightOrder[g.s.current * 29 + t])).toEqual(list.map((_, i) => i));
    const pikemen = g.w.units.find(u => u.name === 'Pikemen')!;
    expect(bonusText(pikemen, a.dat)).toBe('+1 str in open');
    const lines = itemLines(g.s.items, a.dat);
    expect(lines.length).toBe(14);
    expect(lines[0]![1]).toMatch(/in battle!$/);
  });
});
