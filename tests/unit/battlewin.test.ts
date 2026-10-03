import { expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { BattleWindow, warIntro } from '../../src/ui/game/battlewin';
import { showWar } from '../../src/ui/game/mapwin';
import { heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { inGameMasks } from '../util/masks';
import { ev, kev } from '../util/events';

function myre() {
  const h = heroAt(88, 16, 10);
  const r = apply(h.s, { type: 'move', armies: [h.hero], to: { x: 88, y: 15 } }, h.w);
  const battle = r.events.find(e => e.type === 'battle');
  if (!battle || battle.type !== 'battle') throw new Error('no battle');
  return { w: h.w, battle };
}

test('result frame matches battle_c09.png inside the placed rect', () => {
  const { w, battle } = myre();
  const g = gameScreen(w, heroAt(88, 16, 10).s, 'battle_c09.png');
  const bw = new BattleWindow(g.ctl.a, battle, { speed: 'fast' });
  expect(bw.content).toEqual({ left: 351, top: 165, right: 351 + 320, bottom: 165 + 312 });
  expect(bw.phase()).toEqual({ kind: 'result' });
  g.wm.add(bw);
  // Three headed-less unit runs measured 0. Limit is that plus 0.05%, under the 0.5% ceiling.
  const BATTLE_LIMIT = 0.0005;
  const d = g.diff(bw.content, inGameMasks());
  expect(d).toBeLessThanOrEqual(BATTLE_LIMIT);
});

test('kills step 25, explosion 25, refill 40; a click cuts to 10 + 15', () => {
  const { w, battle } = myre();
  const g = gameScreen(w, heroAt(88, 16, 10).s, 'battle_c09.png');
  const bw = new BattleWindow(g.ctl.a, battle, { speed: 'original' });
  expect(battle.kills.length).toBeGreaterThan(0);
  expect(bw.phase()).toEqual({ kind: 'units' });
  bw.elapse(24);
  expect(bw.phase()).toEqual({ kind: 'units' });
  bw.elapse(1);
  expect(bw.phase()).toEqual({ kind: 'boom', kill: 0 });
  bw.elapse(25);
  expect(bw.phase()).toEqual({ kind: 'gap', kill: 0 });
  bw.elapse(39);
  expect(bw.phase()).toEqual({ kind: 'gap', kill: 0 });
  bw.elapse(1);
  expect(bw.phase()).toEqual({ kind: 'result' });

  const cut = new BattleWindow(g.ctl.a, battle, { speed: 'original' });
  cut.mouseDown!(ev(400, 200));
  expect(cut.phase()).toEqual({ kind: 'boom', kill: 0 });
  cut.elapse(9);
  expect(cut.phase()).toEqual({ kind: 'boom', kill: 0 });
  cut.elapse(1);
  expect(cut.phase()).toEqual({ kind: 'gap', kill: 0 });
  cut.elapse(14);
  expect(cut.phase()).toEqual({ kind: 'gap', kill: 0 });
  cut.elapse(1);
  expect(cut.phase()).toEqual({ kind: 'result' });
});

test('a click or a key on the result resolves and sends no command', async () => {
  const { w, battle } = myre();
  const h = heroAt(88, 16, 10);
  const g = gameScreen(w, h.s, 'battle_c09.png');
  const bw = new BattleWindow(g.ctl.a, battle, { speed: 'fast' });
  g.wm.add(bw);
  const before = g.ctl.state;
  bw.mouseDown!(ev(400, 300));
  await expect(bw.closed).resolves.toBeUndefined();
  expect(g.ctl.state).toBe(before);

  const bw2 = new BattleWindow(g.ctl.a, battle, { speed: 'fast' });
  bw2.key!(kev('Escape'));
  await expect(bw2.closed).resolves.toBeUndefined();
});

test('a human battle requests the WAR blit for 123 ticks; fast and computer do not', () => {
  expect(warIntro(true, 'original')).toEqual({ pict: 10003, ticks: 123 });
  expect(warIntro(true, 'fast')).toBeNull();
  expect(warIntro(false, 'original')).toBeNull();
  const { w } = myre();
  const g = gameScreen(w, heroAt(88, 16, 10).s, 'battle_c09.png');
  showWar(g.port, { x: 88, y: 15 }, { x: 0, y: 0 });
  expect(g.port.pictures(10003).width).toBe(240);
  expect(g.port.pictures(10003).height).toBe(180);
});
