// The stack panel's 'fly ' slot (PPC FUN_100810e8): how the selected units move — wings, hills,
// forest, both, or the boat at sea.
import { describe, expect, test } from 'vitest';
import { moveIcon } from '../../src/ui/game/infowin';
import { unitFlies } from '../../src/engine/move';
import { HERO } from '../../src/data/units';
import { addRecord, heroAt, MYRE } from '../util/game';

const setup = () => {
  const { w, s, hero } = heroAt(MYRE.x, MYRE.y);
  const flyer = w.units.findIndex((_, t) => t !== HERO && unitFlies(w, t));
  const walker = w.units.findIndex((u, t) => t !== HERO && !!u && !unitFlies(w, t) && !u.stats[16] && !u.stats[19] && !(u.stats as number[])[20] && !(u.stats as number[])[18]);
  const add = (t: number) => addRecord(s, w, 0, MYRE.x, MYRE.y, [t]);
  return { w, s, hero, flyer: add(flyer), walker: add(walker) };
};

describe('the movement icon', () => {
  test('wings for a flyer alone and for a hero riding with one', () => {
    const { w, s, hero, flyer } = setup();
    expect(moveIcon(s, w, [flyer])).toBe('fly');
    expect(moveIcon(s, w, [hero, flyer])).toBe('fly');
  });

  test('no wings once a walker is in the group', () => {
    const { w, s, hero, flyer, walker } = setup();
    expect(moveIcon(s, w, [hero, flyer, walker])).not.toBe('fly');
  });

  test('the boat when the whole group is at sea', () => {
    const { w, s, hero } = setup();
    s.armies[hero]!.status |= 0x10;
    expect(moveIcon(s, w, [hero])).toBe('boat');
  });
});
