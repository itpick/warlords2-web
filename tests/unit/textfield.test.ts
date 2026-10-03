import { expect, test } from 'vitest';
import { TextField } from '../../src/ui/textfield';
import { rect } from '../../src/gfx/bitmap';
import { kev } from '../util/events';

test('typing replaces the selection; 19 characters at most; Backspace deletes', () => {
  const f = new TextField(rect(0, 0, 210, 22), 'Sir Gregor');
  f.selectAll();
  for (const c of 'Valiant') f.key(kev(c));
  expect(f.text).toBe('Valiant');
  f.key(kev('Backspace'));
  expect(f.text).toBe('Valian');
  for (const c of 'abcdefghijklmnopqrstuvwxyz') f.key(kev(c));
  expect(f.text.length).toBe(19);
});
test('Command-keys are not typed', () => {
  const f = new TextField(rect(0, 0, 210, 22), '');
  expect(f.key(kev('h', { command: true }))).toBe(false);
  expect(f.text).toBe('');
});
