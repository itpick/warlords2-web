import { describe, expect, test, vi } from 'vitest';
import { apply } from '../../src/engine/commands';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { Files, type PickOpen } from '../../src/ui/files';
import { MemorySaveStore, formatSavedAt, newestFirst } from '../../src/ui/saves';
import { GameFlow } from '../../src/ui/game/flow';
import { commandEnabled } from '../../src/ui/game/menus';
import { AskWindow } from '../../src/ui/game/askwin';
import { LoadWindow } from '../../src/ui/game/loadwin';
import { NO_MODS } from '../../src/ui/events';
import { cityNamed, heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';

const myre = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') };
};

/** The Myre fixture after Occupy (no decision). */
const occupied = () => {
  const r = myre();
  const fought = apply(r.s, { type: 'move', armies: [r.hero], to: r.to }, r.w).state;
  const occ = apply(fought, { type: 'answerVictory', choice: 0 }, r.w).state;
  return { ...r, s: occ };
};

function clickLocal(win: AskWindow, x: number, y: number): void {
  const c = win.content;
  win.mouseDown!({ x: c.left + x, y: c.top + y, mods: NO_MODS, when: 1 });
}

async function micro(): Promise<void> {
  for (let i = 0; i < 40; i++) await Promise.resolve();
}

function makeFiles(opts: {
  s: ReturnType<typeof occupied>['s'];
  w: ReturnType<typeof occupied>['w'];
  store?: MemorySaveStore;
  pickOpen?: PickOpen;
  name?: string | null;
}) {
  const store = opts.store ?? new MemorySaveStore();
  const g = gameScreen(opts.w, opts.s, 'map_t1_full.png', c => { c.controlsLive = true; });
  g.ctl.phase = 'play';
  let name: string | null = opts.name ?? null;
  g.ctl.saveName = name;
  const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast' });
  const files = new Files({
    store,
    a: g.ctl.a,
    wm: g.wm,
    getCtl: () => g.ctl,
    getFlow: () => flow,
    getName: () => name,
    setName: n => { name = n; g.ctl.saveName = n; },
    pickOpen: opts.pickOpen ?? (async () => null),
  });
  return { g, flow, files, store, getName: () => name, setName: (n: string | null) => { name = n; g.ctl.saveName = n; } };
}

describe('save times', () => {
  test('entries carry the write time, newest first; a rewrite moves the slot to the top', async () => {
    let t = 1000;
    const store = new MemorySaveStore(() => t);
    await store.write('old', 'a'); t = 2000;
    await store.write('new', 'b');
    expect(await store.entries()).toEqual([{ name: 'new', savedAt: 2000 }, { name: 'old', savedAt: 1000 }]);
    t = 3000;
    await store.write('old', 'c');
    expect((await store.entries()).map(e => e.name)).toEqual(['old', 'new']);
  });

  test('saves with no recorded time sort after timed ones, by name', () => {
    const list = [{ name: 'b' }, { name: 'x', savedAt: 5 }, { name: 'a' }, { name: 'y', savedAt: 9 }];
    expect([...list].sort(newestFirst).map(e => e.name)).toEqual(['y', 'x', 'a', 'b']);
  });

  test('Load Game draws each save time on its row; a slot without one draws none', () => {
    const { w, s } = occupied();
    const g = gameScreen(w, s, 'map_t1_full.png');
    const t = new Date(2026, 9, 9, 15, 42).getTime();
    const lw = new LoadWindow(['alpha', 'legacy'], 'Load Game', [t, undefined]);
    g.wm.add(lw);
    const drawn = vi.spyOn(g.port, 'drawString');
    g.draw();
    const texts = drawn.mock.calls.map(c => String(c[0]));
    expect(texts).toContain(formatSavedAt(t));
    expect(texts).toContain('alpha');
    expect(texts).toContain('legacy');
    expect(texts.filter(x => x === formatSavedAt(t))).toHaveLength(1);
  });

  test('Open lists the newest save first', async () => {
    let now = 1;
    const store = new MemorySaveStore(() => now);
    await store.write('first', 'x'); now = 2;
    await store.write('second', 'y');
    expect((await store.entries())[0]!.name).toBe('second');
  });
});

describe('the Save As name field owns the keyboard', () => {
  test('a name-asking window takes text (F types, not full screen); a Yes/No question does not', () => {
    expect(new AskWindow(['Save Game', 'Type the name'], 'untitled').takesText()).toBe(true);
    expect(new AskWindow(['Revert', 'Revert to the last']).takesText()).toBe(false);
  });
});

describe('MemorySaveStore', () => {
  test('starts empty; write then list and read', async () => {
    const store = new MemorySaveStore();
    expect(await store.list()).toEqual([]);
    await store.write('alpha', '{"v":1}');
    expect(await store.list()).toEqual(['alpha']);
    expect(await store.read('alpha')).toBe('{"v":1}');
    expect(await store.read('missing')).toBeUndefined();
  });
});

describe('Files: Save, Save As, Open, Revert', () => {
  test('Save with no name opens View 3400; Cancel writes nothing; OK writes and sets the name', async () => {
    const { s, w } = occupied();
    const { g, files, store, getName } = makeFiles({ s, w });
    const p = files.save(false);
    await micro();
    const ask = g.wm.topModal();
    expect(ask).toBeInstanceOf(AskWindow);
    expect((ask as AskWindow).field).not.toBeNull();
    clickLocal(ask as AskWindow, 180, 180); // Cancel / No
    await expect(p).resolves.toBe(false);
    expect(await store.list()).toEqual([]);
    expect(getName()).toBeNull();

    const p2 = files.save(false);
    await micro();
    const ask2 = g.wm.topModal() as AskWindow;
    ask2.field!.text = 'myre1';
    clickLocal(ask2, 280, 180); // OK / Yes
    await expect(p2).resolves.toBe(true);
    expect(await store.list()).toEqual(['myre1']);
    expect(getName()).toBe('myre1');
    expect(g.ctl.saveName).toBe('myre1');
    const back = decodeSave((await store.read('myre1'))!, w);
    expect(back.rng).toBe(g.ctl.state.rng);
    expect(back.pathCache.every(e => e.state === 0)).toBe(true);
  });

  test('Save again overwrites that slot and does not ask', async () => {
    const { s, w } = occupied();
    const store = new MemorySaveStore();
    const { g, files } = makeFiles({ s, w, store, name: 'slot' });
    await store.write('slot', 'stale');
    const ok = await files.save(false);
    expect(ok).toBe(true);
    expect(g.wm.topModal()).toBeNull();
    expect(await store.read('slot')).not.toBe('stale');
    expect(decodeSave((await store.read('slot'))!, w).rng).toBe(g.ctl.state.rng);
  });

  test('Save while a decision is up does not write', async () => {
    const r = myre();
    const fought = apply(r.s, { type: 'move', armies: [r.hero], to: r.to }, r.w).state;
    expect(fought.decision?.kind).toBe('victory');
    const { g, files, store, getName } = makeFiles({ s: fought, w: r.w });
    const ok = await files.save(true);
    expect(ok).toBe(false);
    expect(await store.list()).toEqual([]);
    expect(getName()).toBeNull();
    expect(g.wm.topModal()).toBeNull();
  });

  test('Revert asks; No keeps the state; Yes restores the slot', async () => {
    const { s, w } = occupied();
    const store = new MemorySaveStore();
    const { g, files, getName } = makeFiles({ s, w, store, name: 'rev' });
    // write the occupied state, then mutate gold
    expect(await files.save(false)).toBe(true);
    const gold0 = g.ctl.state.players[0]!.gold;
    g.ctl.state.players[0]!.gold = gold0 + 99;
    const mp0 = g.ctl.state.armies.find(a => a.types[0] === 0x1c)!.mp;

    const pNo = files.revert();
    await micro();
    const ask = g.wm.topModal() as AskWindow;
    expect(ask).toBeInstanceOf(AskWindow);
    expect(ask.field).toBeNull();
    g.port.debugText = [];
    g.wm.draw(g.port);
    const texts = g.port.debugText!.map(t => t.s);
    expect(texts).toEqual(expect.arrayContaining(['Revert', 'Revert to the last', 'saved version of', 'rev']));
    clickLocal(ask, 180, 180); // No
    await pNo;
    expect(g.ctl.state.players[0]!.gold).toBe(gold0 + 99);

    // step something then Yes
    g.ctl.state.armies.find(a => a.types[0] === 0x1c)!.mp = mp0 - 1;
    const pYes = files.revert();
    await micro();
    clickLocal(g.wm.topModal() as AskWindow, 280, 180); // Yes
    await pYes;
    expect(g.ctl.state.players[0]!.gold).toBe(gold0);
    expect(g.ctl.state.armies.find(a => a.types[0] === 0x1c)!.mp).toBe(mp0);
    expect(g.ctl.selection).toBeNull();
    expect(getName()).toBe('rev');
  });

  test('Save and End Turn writes, then ends the turn; Cancel of the name does not', async () => {
    const { s, w } = occupied();
    const { g, files, store, getName } = makeFiles({ s, w });
    const turn0 = g.ctl.state.turn;
    const p = files.saveAndEndTurn();
    await micro();
    const ask = g.wm.topModal() as AskWindow;
    clickLocal(ask, 180, 180); // Cancel
    await p;
    expect(await store.list()).toEqual([]);
    expect(g.ctl.state.turn).toBe(turn0);
    expect(getName()).toBeNull();

    // with a name already set: save writes, then endTurn is called (stubbed — the real one
    // waits on the next turn's banner)
    const { s: s2, w: w2 } = occupied();
    const { g: g2, files: f2, store: st2, flow: flow2 } = makeFiles({ s: s2, w: w2, name: 'end' });
    let ended = false;
    flow2.endTurn = async () => { ended = true; };
    g2.ctl.controlsLive = true;
    await f2.saveAndEndTurn();
    expect(ended).toBe(true);
    expect(await st2.read('end')).toBeTruthy();
    expect(decodeSave((await st2.read('end'))!, w2).pathCache.every(e => e.state === 0)).toBe(true);
    expect(g2.ctl.saveName).toBe('end');
  });

  test('Open loads the name the picker returns', async () => {
    const { s, w } = occupied();
    const store = new MemorySaveStore();
    await store.write('a', encodeSave(s));
    const s2 = structuredClone(s);
    s2.players[0]!.gold += 50;
    await store.write('b', encodeSave(s2));
    let pick: string | null = 'b';
    const { g, files } = makeFiles({
      s, w, store,
      pickOpen: async () => pick,
    });
    await files.open();
    expect(g.ctl.state.players[0]!.gold).toBe(s2.players[0]!.gold);
    expect(g.ctl.saveName).toBe('b');
    expect(g.ctl.selection).toBeNull();
  });
});

describe('commandEnabled: file commands', () => {
  test('30, 32, 20 when File is on and not battle/dialog; 34 needs a slot; 1907 on the own turn', () => {
    const { s, w } = occupied();
    const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
    g.ctl.phase = 'play';
    expect(commandEnabled(g.ctl, 20)).toBe(true);
    expect(commandEnabled(g.ctl, 30)).toBe(true);
    expect(commandEnabled(g.ctl, 32)).toBe(true);
    expect(commandEnabled(g.ctl, 34)).toBe(false);
    g.ctl.saveName = 'x';
    expect(commandEnabled(g.ctl, 34)).toBe(true);
    expect(commandEnabled(g.ctl, 1907)).toBe(true);

    g.ctl.phase = 'battle';
    expect(commandEnabled(g.ctl, 30)).toBe(false);
    expect(commandEnabled(g.ctl, 1907)).toBe(false);

    g.ctl.phase = 'dialog';
    expect(commandEnabled(g.ctl, 20)).toBe(false);

    g.ctl.phase = 'over';
    expect(commandEnabled(g.ctl, 30)).toBe(true);   // File title on
    expect(commandEnabled(g.ctl, 1907)).toBe(false);

    g.ctl.phase = 'play';
    g.ctl.state.pending = { player: 0, city: 0, name: 'Sir', female: false, cost: 0, initial: false };
    expect(commandEnabled(g.ctl, 1907)).toBe(false);
    g.ctl.state.pending = null;
    g.ctl.state.decision = { kind: 'victory', city: 0, who: 'Sir', lines: [370, 374], enabled: [true, true, true, true], def: 0 };
    expect(commandEnabled(g.ctl, 1907)).toBe(false);
  });
});

describe('LoadWindow', () => {
  test('lists names; OK returns the selection; Cancel and empty OK return null', async () => {
    const { w, s } = occupied();
    const g = gameScreen(w, s, 'map_t1_full.png');
    const lw = new LoadWindow(['alpha', 'beta'], 'Load Game');
    expect(lw.content.right - lw.content.left).toBe(334);
    expect(lw.content.bottom - lw.content.top).toBe(214);
    g.wm.add(lw);
    g.port.debugText = [];
    g.draw();
    expect(g.port.debugText!.map(t => t.s)).toContain('Load Game');
    expect(lw.names).toEqual(['alpha', 'beta']);

    // Cancel
    const c1 = new LoadWindow(['alpha', 'beta']);
    const p1 = c1.closed;
    c1.mouseDown!({ x: c1.content.left + 180, y: c1.content.top + 180, mods: NO_MODS, when: 1 });
    await expect(p1).resolves.toBeNull();

    // OK with nothing selected
    const c2 = new LoadWindow(['alpha', 'beta']);
    const p2 = c2.closed;
    c2.mouseDown!({ x: c2.content.left + 280, y: c2.content.top + 180, mods: NO_MODS, when: 1 });
    await expect(p2).resolves.toBeNull();

    // click second row then OK
    const c3 = new LoadWindow(['alpha', 'beta']);
    const p3 = c3.closed;
    // LIST top 55, row 1 at 55+18=73
    c3.mouseDown!({ x: c3.content.left + 40, y: c3.content.top + 55 + 18 + 4, mods: NO_MODS, when: 1 });
    expect(c3.selected).toBe(1);
    c3.mouseDown!({ x: c3.content.left + 280, y: c3.content.top + 180, mods: NO_MODS, when: 2 });
    await expect(p3).resolves.toBe('beta');
  });
});

describe('exportText and importText', () => {
  test('export is encodeSave of the current state; import loads with no slot', async () => {
    const { s, w } = occupied();
    const { g, files, getName } = makeFiles({ s, w, name: 'kept' });
    const text = files.exportText();
    expect(decodeSave(text, w).rng).toBe(g.ctl.state.rng);
    const gold0 = g.ctl.state.players[0]!.gold;
    g.ctl.state.players[0]!.gold = gold0 + 7;
    await files.importText(text);
    expect(g.ctl.state.players[0]!.gold).toBe(gold0);
    expect(getName()).toBeNull();
    expect(g.ctl.saveName).toBeNull();
    expect(g.ctl.selection).toBeNull();
  });
});
