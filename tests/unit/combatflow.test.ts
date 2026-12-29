import { describe, expect, test } from 'vitest';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import { GameFlow } from '../../src/ui/game/flow';
import { menuTitles } from '../../src/ui/game/menus';
import { HELP_MENU_ID } from '../../src/ui/menubar';
import type { Win } from '../../src/ui/wm';
import { NO_MODS } from '../../src/ui/events';
import { HERO } from '../../src/data/units';
import { cityNamed, heroAt } from '../util/game';
import { gameScreen, type GameScreen } from '../util/gamescreen';

/** A side's city next to the hero, diplomacy Peace (the treaty question, not a fight). */
function sideCity(owner: number): { w: World; s: GameState; hero: number; to: { x: number; y: number } } {
  const r = heroAt(88, 16, 10);
  const ci = cityNamed(r.s, 'Myre');
  const c = r.s.cities[ci]!;
  c.owner = owner;
  for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const o = (c.y + dy) * 112 + (c.x + dx);
    r.s.tileFlags[o] = (r.s.tileFlags[o]! & 0xf0) | owner;
  }
  r.s.armies.forEach(a => { if (a.types.includes(11) && a.x === c.x && a.y === c.y) a.owner = owner; });
  r.s.options.diplomacy = true;
  r.s.diplomacy.fill(0);
  return { ...r, to: { x: 88, y: 15 } };
}

function titles(g: GameScreen): number[] {
  return Object.entries(menuTitles(g.ctl)).filter(([, on]) => on).map(([id]) => Number(id)).sort((a, b) => a - b);
}

function click(g: GameScreen, x: number, y: number): void {
  const e = { x, y, mods: NO_MODS, when: 1 };
  g.wm.mouseDown(e);
  g.wm.mouseUp(e);
}

async function micro(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

/** Release one queued flow pause and let the continuation reach its next await. */
async function release(q: Array<() => void>): Promise<void> {
  for (let i = 0; i < 40 && q.length === 0; i++) await Promise.resolve();
  const r = q.shift();
  if (!r) throw new Error('no pause queued');
  r();
  await micro();
}

function contentOf(w: Win): { left: number; top: number } {
  return (w as Win & { content: { left: number; top: number } }).content;
}

describe('combat flow', () => {
  test('kills keep the pre-battle map; the result lines show the live map and the old MP', async () => {
    const h = heroAt(88, 16, 10);
    const ci = cityNamed(h.s, 'Myre');
    const g = gameScreen(h.w, h.s, 'battle_victory.png', c => { c.controlsLive = true; });
    const q: Array<() => void> = [];
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'original', wait: () => new Promise(res => { q.push(res); }) });
    g.ctl.select(h.hero);
    g.ctl.runMove({ type: 'move', armies: [h.hero], to: { x: 88, y: 15 } });
    await micro();

    expect(g.ctl.phase).toBe('battle');
    expect(flow.idle).toBe(false);
    expect(g.ctl.warAt).toEqual({ x: 88, y: 15 });
    expect(titles(g)).toEqual([HELP_MENU_ID, 2]);
    const frozen = g.ctl.display!.map!;
    expect(frozen.armies[h.hero]!.x).toBe(88);
    expect(frozen.armies[h.hero]!.y).toBe(16);
    expect(frozen.armies[h.hero]!.mp).toBe(10);
    expect(frozen.cities[ci]!.owner).toBe(0x0f);
    expect(g.ctl.infoState().armies[h.hero]!.mp).toBe(10);

    await release(q); // the WAR hold
    expect(g.ctl.warAt).toBeNull();
    expect(g.wm.topModal()?.name).toBe('battle');
    expect(flow.idle).toBe(false);
    expect(g.ctl.display!.map).not.toBeNull();
    expect(g.ctl.display!.map!.armies[h.hero]!.y).toBe(16);

    for (let i = 0; i < 4000 && g.ctl.display?.map; i++) await release(q);
    expect(g.ctl.display!.map).toBeNull();
    expect(g.ctl.display!.info!.armies[h.hero]!.mp).toBe(10);
    expect(g.ctl.infoState().armies[h.hero]!.mp).toBe(10);
    // Defenders removed before the hero are spliced out, so the live index is not h.hero.
    const live = g.ctl.state.armies.find(a => a.owner === 0 && a.types[0] === HERO);
    expect(live).toMatchObject({ x: 88, y: 15, mp: 8 });
    expect(g.ctl.state.cities[ci]!.owner).toBe(0);
    expect(g.wm.topModal()?.name).toBe('battle');
    expect(flow.idle).toBe(true);

    const b = g.wm.topModal()!;
    const bc = contentOf(b);
    click(g, bc.left + 20, bc.top + 20);
    await micro();
    expect(g.wm.topModal()?.name).toBe('victory');
    expect(g.ctl.phase).toBe('dialog');
    expect(titles(g)).toEqual([HELP_MENU_ID, 2]);
    expect(flow.idle).toBe(true);

    const gold = g.ctl.state.players[0]!.gold;
    const v = g.wm.topModal()!;
    const vc = contentOf(v);
    click(g, vc.left + 128 + 8, vc.top + 205 + 8); // Pillage
    await micro();
    expect(g.wm.topModal()?.name).toBe('pillage');
    expect(g.ctl.state.players[0]!.gold).toBe(gold + 25);
    expect(g.ctl.display).not.toBeNull();
    expect(g.ctl.display!.info!.armies[h.hero]!.mp).toBe(10);
    g.port.debugText = [];
    g.draw();
    expect(g.port.debugText!.some(t => t.s.includes('25'))).toBe(true);

    const p = g.wm.topModal()!;
    const pc = contentOf(p);
    click(g, pc.left + 20, pc.top + 20);
    await micro();
    expect(g.ctl.display).toBeNull();
    expect(g.wm.topModal()).toBeNull();
    expect(g.ctl.phase).toBe('play');
    expect(g.ctl.state.armies.find(a => a.owner === 0 && a.types[0] === HERO)!.mp).toBe(8);
    expect(flow.idle).toBe(true);
  });

  test('fast speed leaves the result window waiting, not a kill frame', async () => {
    const h = heroAt(88, 16, 10);
    const g = gameScreen(h.w, h.s, 'battle_victory.png', c => { c.controlsLive = true; });
    new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast', wait: () => Promise.resolve() });
    g.ctl.select(h.hero);
    g.ctl.runMove({ type: 'move', armies: [h.hero], to: { x: 88, y: 15 } });
    await micro();
    expect(g.wm.topModal()?.name).toBe('battle');
    expect(g.ctl.display!.map).toBeNull();
    expect(g.ctl.display!.info!.armies[h.hero]!.mp).toBe(10);
    expect(g.ctl.phase).toBe('battle');
    expect(titles(g)).toEqual([HELP_MENU_ID, 2]);
  });

  test('a treaty opens Ask and sends nothing until No', async () => {
    const { w, s, hero, to } = sideCity(1);
    const g = gameScreen(w, s, 'battle_victory.png', c => { c.controlsLive = true; });
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast', wait: () => Promise.resolve() });
    g.ctl.select(hero);
    g.ctl.runMove({ type: 'move', armies: [hero], to });
    await micro();
    expect(g.wm.topModal()?.name).toBe('ask');
    expect(g.ctl.phase).toBe('dialog');
    expect(g.ctl.state.decision?.kind).toBe('treaty');
    expect(g.ctl.display!.map).toBeNull();
    expect(g.ctl.state.armies[hero]!.y).toBe(16);
    expect(titles(g)).toEqual([HELP_MENU_ID, 2]);
    expect(flow.idle).toBe(true);
    g.port.debugText = [];
    g.draw();
    const lines = [738, 739, 740, 741, 742].map(i => g.ctl.a.dat[i] ?? '');
    for (const line of lines) expect(g.port.debugText!.some(t => t.s === line)).toBe(true);

    const a = g.wm.topModal()!;
    const ac = contentOf(a);
    click(g, ac.left + 200, ac.top + 180);
    await micro();
    expect(g.ctl.state.decision).toBeNull();
    expect(g.ctl.display).toBeNull();
    expect(g.ctl.state.armies[hero]!.x).toBe(88);
    expect(g.ctl.state.armies[hero]!.y).toBe(16);
    expect(g.wm.topModal()).toBeNull();
    expect(g.ctl.phase).toBe('play');
  });

  test('side eliminated and no human left wait on the notice', async () => {
    const h = heroAt(88, 16, 10);
    const g = gameScreen(h.w, h.s, 'battle_victory.png');
    const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast', wait: () => Promise.resolve() });
    const name = g.ctl.state.players[1]!.name;
    void flow.play([{ type: 'sideEliminated', player: 1, line: 206 }]);
    await micro();
    expect(g.wm.topModal()?.name).toBe('notice');
    expect(g.ctl.phase).toBe('dialog');
    expect(titles(g)).toEqual([HELP_MENU_ID, 2]);
    expect(flow.idle).toBe(true);
    g.port.debugText = [];
    g.draw();
    expect(g.port.debugText!.some(t => t.s.includes(name))).toBe(true);
    const n = g.wm.topModal()!;
    const nc = contentOf(n);
    click(g, nc.left + 20, nc.top + 20);
    await micro();
    expect(g.wm.topModal()).toBeNull();
    expect(g.ctl.phase).toBe('play');

    g.ctl.state.over = 'noHuman';
    void flow.play([{ type: 'noHumanLeft' }]);
    await micro();
    expect(g.wm.topModal()?.name).toBe('notice');
    expect(g.ctl.phase).toBe('dialog');
    g.port.debugText = [];
    g.draw();
    expect(g.port.debugText!.some(t => t.s === (g.ctl.a.dat[215] ?? ''))).toBe(true);
    expect(g.port.debugText!.some(t => t.s === (g.ctl.a.dat[216] ?? ''))).toBe(true);
    const n2 = g.wm.topModal()!;
    const n2c = contentOf(n2);
    click(g, n2c.left + 20, n2c.top + 20);
    await micro();
    expect(g.ctl.phase).toBe('over');
    expect(titles(g)).toEqual([2, HELP_MENU_ID].sort((a, b) => a - b));
    expect(g.wm.topModal()).toBeNull();
  });
});
