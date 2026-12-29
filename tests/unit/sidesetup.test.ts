// More Choices' computer characters (View 3020 'chaN' / 'sele', View 3022 Side Setup).
import { expect, test } from 'vitest';
import { applySetup, newSetup, type SetupState } from '../../src/engine/setup';
import { SideSetupWindow } from '../../src/ui/sidesetup';
import { testAssets } from '../util/harness';

const scn = { sides: [{ name: 'A', used: true }, { name: 'B', used: true }, { name: 'C', used: false }] };

test('characters belong to computer sides and a change of level drops them', () => {
  let st: SetupState = applySetup(newSetup(scn, 0), { type: 'setupMore' });
  st = applySetup(st, { type: 'setupRandomCharacters', characters: [3, 4, 5] });
  expect(st.sides.map(s => s.character)).toEqual([undefined, 4, undefined]);
  st = applySetup(st, { type: 'setupCharacter', side: 1, character: 2, name: 'Bee' });
  expect([st.sides[1]!.name, st.sides[1]!.character]).toEqual(['Bee', 2]);
  st = applySetup(st, { type: 'setupRoller', side: 1 });
  expect(st.sides[1]!.character).toBeUndefined();
});

test('Side Setup returns the chosen card and the typed name; Cancel nothing', async () => {
  const a = testAssets();
  const w = new SideSetupWindow(a, 1, 'lord', 'B');
  for (const key of ['e', 'ArrowDown', 'ArrowDown', 'Enter']) w.key({ key, mods: {} } as never);
  expect(await w.done).toEqual({ character: 2, name: 'Be' });
  const c = new SideSetupWindow(a, 1, 'lord', 'B');
  c.key({ key: 'Escape', mods: {} } as never);
  expect(await c.done).toBeNull();
  expect(a.characters['2001']![0]).toBe('Rowan the Rancorous');
});
