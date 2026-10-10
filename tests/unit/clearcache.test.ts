import { expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { testAssets } from '../util/harness';

test('the File menu holds Clear Cache & Reload after Quit', () => {
  const a = testAssets();
  const app = new App(a);
  const file = app.menuBar.menu(2);
  const quit = file.items.findIndex(it => it.command === 36);
  const item = file.items[quit + 1];
  expect(item?.text).toBe('Clear Cache & Reload');
  expect(item?.command).toBe(3610);
});
