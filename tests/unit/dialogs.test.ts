import { expect, test } from 'vitest';
import { formatLine, placeDialog } from '../../src/ui/game/dialogs';
import { NoticeWindow } from '../../src/ui/game/notice';
import { turn1 } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { inGameMasks } from '../util/masks';
import { ev, kev } from '../util/events';

test('placeDialog is NewMacAppWindow on the 1024x768 desk', () => {
  expect(placeDialog(396, 276)).toEqual({ x: 311, y: 175 });
  expect(placeDialog(302, 314)).toEqual({ x: 358, y: 163 });
  expect(placeDialog(320, 312)).toEqual({ x: 349, y: 163 });
  expect(placeDialog(392, 94)).toEqual({ x: 313, y: 236 });
  expect(placeDialog(504, 352).y).toBe(150);
  expect(placeDialog(520, 352)).toEqual({ x: 249, y: 150 });
  expect(placeDialog(504, 352).x).toBe(257);
});

test('formatLine substitutes the first %s and the first %d', () => {
  expect(formatLine('No further human resistance is possible!')).toBe('No further human resistance is possible!');
  expect(formatLine('%s, thy cities are as dust!', 'Druids')).toBe('Druids, thy cities are as dust!');
  expect(formatLine('%s paid %d, then %s again', 'Sirians', 25)).toBe('Sirians paid 25, then %s again');
  expect(formatLine('You have %d gold', undefined, 10)).toBe('You have 10 gold');
});

function noticeScreen(golden: string, lines: string[]) {
  const { w, s } = turn1();
  const g = gameScreen(w, s, golden);
  const nw = new NoticeWindow(lines);
  g.wm.add(nw);
  return { g, nw };
}

// Content rect only: the soft shadow is the map under the window, and these shots are not the
// turn-1 map, so the frame is not compared. What remains is the bottom-left frame corner
// (~21 px). Limits are that measured fraction plus 0.05%, rounded up, under the 0.5% ceiling.
// Cursor image origin in notice_two.png (the arrow sits on the second line).
const TWO_LIMIT = 0.0011;   // measured 0.0571%
const ONE_LIMIT = 0.0011;   // measured 0.0570%
const TWO_CURSOR: [number, number] = [509, 279];

test('two-line notice is View 1020 (notice_two.png, DAT 215 and 216)', () => {
  const { g, nw } = noticeScreen('notice_two.png', [
    'No further human resistance is possible!',
    'But the battle will continue!',
  ]);
  g.draw();
  const d = g.diff(nw.content, inGameMasks(TWO_CURSOR));
  expect(d).toBeLessThanOrEqual(TWO_LIMIT);
});

test('one-line elimination notice (wg_elim_druids.png)', () => {
  const { g, nw } = noticeScreen('wg_elim_druids.png', ['Druids, thy cities are as dust!']);
  g.draw();
  const d = g.diff(nw.content, inGameMasks());
  expect(d).toBeLessThanOrEqual(ONE_LIMIT);
});

test('a click or a key resolves closed and sends no command', async () => {
  const { w, s } = turn1();
  const g = gameScreen(w, s, 'notice_two.png');
  const ruins = NoticeWindow.ruins('Myre');
  g.wm.add(ruins);
  g.port.debugText = [];
  g.draw();
  expect(g.port.debugText.map(t => t.s)).toContain('Myre is in ruins!');
  const before = g.ctl.state;
  ruins.mouseDown!(ev(400, 260));
  await expect(ruins.closed).resolves.toBeUndefined();
  expect(g.ctl.state).toBe(before);

  const b = noticeScreen('notice_two.png', ['one']);
  const state = b.g.ctl.state;
  b.nw.key!(kev('Escape'));
  await expect(b.nw.closed).resolves.toBeUndefined();
  expect(b.g.ctl.state).toBe(state);
});
