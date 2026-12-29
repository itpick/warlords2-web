import { expect, test } from 'vitest';
import { onScreen } from '../../src/ui/game/helmet';

test('the talking head and the turn banner centre on a point and stay on the screen', () => {
  expect(onScreen(546, 340, 1280)).toBe(376);          // centred
  expect(onScreen(10, 340, 1280)).toBe(0);             // held at the near edge
  expect(onScreen(1270, 340, 1280)).toBe(940);         // and at the far one
  expect(onScreen(100, 431, 390)).toBe(-20);           // too big for the screen: centred on it
});
