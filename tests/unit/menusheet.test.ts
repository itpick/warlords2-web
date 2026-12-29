// The touch view's large menu: what it lists.
import { describe, expect, test } from 'vitest';
import { sheetMenus } from '../../src/ui/menusheet';

const item = (text: string, command?: number) => ({ text, key: '', enabled: true, command, mark: 0, style: 0 });
const menus = [
  { id: 1, title: 'File', enabled: true, items: [item('Open…', 20), item('-'), item('Save', 30)] },
  { id: 2, title: 'Orders', enabled: false, items: [item('Move', 5)] },
  { id: 3, title: 'Help', enabled: true, items: [] },
];

describe('the large menu', () => {
  test('lists every menu with items, without separators, greying what cannot be chosen now', () => {
    const src = {
      menuBar: { menuIds: () => [1, 2, 3], isEnabled: (id: number) => menus[id - 1]!.enabled, menu: (id: number) => menus[id - 1]! },
      commandEnabled: (c: number) => c === 20,
    };
    expect(sheetMenus(src)).toEqual([
      { title: 'File', enabled: true, items: [{ text: 'Open…', command: 20, enabled: true }, { text: 'Save', command: 30, enabled: false }] },
      { title: 'Orders', enabled: false, items: [{ text: 'Move', command: 5, enabled: false }] },
    ]);
  });
});
