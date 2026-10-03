import { expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import type { MedalAward } from '../../src/engine/commands';
import { VictoryWindow } from '../../src/ui/game/victorywin';
import { PillageWindow } from '../../src/ui/game/pillagewin';
import { MedalWindow } from '../../src/ui/game/medalwin';
import { AskWindow } from '../../src/ui/game/askwin';
import { heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { inGameMasks } from '../util/masks';
import { ev, kev } from '../util/events';

function myre() {
  const h = heroAt(88, 16, 10);
  const r = apply(h.s, { type: 'move', armies: [h.hero], to: { x: 88, y: 15 } }, h.w);
  const d = r.state.decision;
  if (!d || d.kind !== 'victory') throw new Error('no victory');
  return { w: h.w, s: r.state, decision: d };
}

test('Victory matches battle_victory.png', () => {
  const { w, s, decision } = myre();
  const g = gameScreen(w, s, 'battle_victory.png');
  // battle_victory.png is the turn-3 roll (373, 376). The seed-1 fixture rolls 370/375.
  const shot = { ...decision, lines: [373, 376] as [number, number] };
  const vw = new VictoryWindow(g.ctl.a, shot, s.cities[decision.city]!.name);
  expect(vw.content).toEqual({ left: 311, top: 175, right: 311 + 396, bottom: 175 + 276 });
  g.wm.add(vw);
  g.dump('victory', vw.content);
  // Cursor image origin (509, 299): the arrow left by the battle-result click.
  // What remains is Chicago smoothing on Pillage/Sack/Raze (Occupy matches). Measured
  // 0.4716%. measured+0.05% would pass the 0.5% ceiling, so the ceiling stays.
  const VICTORY_LIMIT = 0.005;
  const d = g.diff(vw.content, inGameMasks([509, 299]));
  expect(d).toBeLessThanOrEqual(VICTORY_LIMIT);
});

test('Pillage report matches battle_pillage.png', () => {
  const { w, s, decision } = myre();
  const r = apply(s, { type: 'answerVictory', choice: 1 }, w);
  const evn = r.events.find(e => e.type === 'pillageReport');
  if (!evn || evn.type !== 'pillageReport') throw new Error('no report');
  const g = gameScreen(w, r.state, 'battle_pillage.png');
  const pw = new PillageWindow(g.ctl.a, w, evn, s.cities[decision.city]!.name, 0);
  g.wm.add(pw);
  g.dump('pillage', pw.content);
  // Cursor image origin (470, 389): the arrow on the Pillage click. What remains is the
  // marble frame corners (~63 px, 0.0665%). Limit is that plus 0.05%, under the 0.5% ceiling.
  const PILLAGE_LIMIT = 0.0012;
  const d = g.diff(pw.content, inGameMasks([470, 389]));
  expect(d).toBeLessThanOrEqual(PILLAGE_LIMIT);
});

test('Victory hits and keys, and a disabled button does not', async () => {
  const { w, s, decision } = myre();
  const g = gameScreen(w, s, 'battle_victory.png');
  const off = { ...decision, enabled: [true, false, true, true] };
  const vw = new VictoryWindow(g.ctl.a, off, 'Myre');
  vw.mouseDown!(ev(128, 210));
  let settled = false;
  vw.closed.then(() => { settled = true; });
  await Promise.resolve();
  expect(settled).toBe(false);
  vw.mouseDown!(ev(51, 210));
  await expect(vw.closed).resolves.toBe(0);

  const sack = new VictoryWindow(g.ctl.a, decision, 'Myre');
  sack.key!(kev('S'));
  await expect(sack.closed).resolves.toBe(2);
  const ret = new VictoryWindow(g.ctl.a, off, 'Myre');
  ret.key!(kev('Enter'));
  await expect(ret.closed).resolves.toBe(0);
});

test('Ask yes/no and the name field', async () => {
  const lines = ['War!', 'Milord! Thou art attacking', 'without first having declared war!', 'This shall make thee most unpopular!', 'Shall we attack anyway?'];
  const no = new AskWindow(lines);
  no.mouseDown!(ev(180, 180));
  await expect(no.closed).resolves.toEqual({ yes: false });
  const yes = new AskWindow(lines);
  yes.key!(kev('y'));
  await expect(yes.closed).resolves.toEqual({ yes: true });
  const named = new AskWindow(lines, 'Sir');
  named.key!(kev('y'));
  named.key!(kev('n'));
  named.key!(kev('Enter'));
  await expect(named.closed).resolves.toEqual({ yes: true, text: 'Siryn' });
});

test('medal window draws pict 4410+medals-1 and the six lines', () => {
  const { w, s } = myre();
  const g = gameScreen(w, s, 'battle_victory.png');
  const award: MedalAward = {
    type: 1, medals: 2, oldStr: 4, newStr: 5, moveUp: false,
    lines: [773, 780, 781, 786, 789, 791],
  };
  const mw = new MedalWindow(g.ctl.a, w, award, 0);
  expect(mw.pict).toBe(4411);
  expect(mw.content.left).toBe(311);
  g.port.debugText = [];
  g.wm.add(mw);
  g.draw();
  const texts = g.port.debugText!.map(t => t.s);
  expect(texts).toEqual([
    'For bravery and skill,',
    'your unit of Heavy Inf.',
    'has been awarded',
    'the mighty Warriors Cross!',
    'Their strength has increased',
    'from 4 to 5!',
  ]);
  const lines = [
    [92, 103, 160, 19], [92, 123, 266, 19], [53, 143, 191, 19],
    [53, 163, 191, 19], [53, 193, 191, 19], [53, 213, 191, 19],
  ] as const;
  const drawn = g.port.debugText!.slice(-6);
  lines.forEach((line, i) => {
    const t = drawn[i]!;
    const [x, y, w, h] = line;
    expect(t.rect).toEqual({
      left: mw.content.left + x, top: mw.content.top + y,
      right: mw.content.left + x + w, bottom: mw.content.top + y + h,
    });
  });
});
