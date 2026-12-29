import { expect, test } from 'vitest';
import { speedFor } from '../../src/ui/speed';
import { warIntro } from '../../src/ui/game/battlewin';

test("the 'quick' mode is chosen, saved and keeps the battle shown", () => {
  expect(speedFor(false, '?speed=quick')).toBe('quick');
  expect(speedFor(false, '', 'quick')).toBe('quick');
  expect(warIntro(true, 'quick')).not.toBeNull();   // only 'fast' skips it
  expect(warIntro(true, 'fast')).toBeNull();
});
