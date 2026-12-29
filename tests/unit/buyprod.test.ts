// View 3310 Build Production: buying an army type into a city slot.
import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { apply } from '../../src/engine/commands';
import { buyableTypes, canBuy } from '../../src/engine/production';
import { S, HERO } from '../../src/data/units';

const setup = () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[t.current]!.gold = 2000;
  const city = t.cities.findIndex(c => c.owner === t.current && c.sType < 2);
  return { w, s: t, city };
};

test('the shop lists priced types without the hero', () => {
  const { w } = setup();
  const list = buyableTypes(w);
  expect(list.length).toBeGreaterThan(10);
  expect(list).not.toContain(HERO);
  expect(list.every(t => w.units[t]!.stats[S.PRICE]! >= 0)).toBe(true);
});

test('buying fills the slot, takes the gold, and Done keeps it', () => {
  const { w, s, city } = setup();
  const slot = s.cities[city]!.slots.indexOf(-1);
  const t = buyableTypes(w).find(u => canBuy(s, w, city, u))!;
  let n = apply(s, { type: 'buySlot', city, slot, unitType: t }, w).state;
  expect(n.cities[city]!.slots[slot]).toBe(t);
  expect(n.players[n.current]!.gold).toBe(2000 - w.units[t]!.stats[S.PRICE]!);
  expect(canBuy(n, w, city, t)).toBe(false);               // already in a slot
  n = apply(n, { type: 'doneBuying', city }, w).state;
  expect(n.cities[city]!.slots).toContain(t);
  n = apply(n, { type: 'setProduction', city, unitType: t }, w).state;
  expect(n.cities[city]!.production).toBe(t);
});

test('replacing the type in production stops production; too little gold is refused', () => {
  const { w, s, city } = setup();
  const old = s.cities[city]!.slots[0]!;
  const n = apply(s, { type: 'setProduction', city, unitType: old }, w).state;
  const t = buyableTypes(w).find(u => canBuy(n, w, city, u))!;
  expect(apply(n, { type: 'buySlot', city, slot: 0, unitType: t }, w).state.cities[city]!.production).toBe(-1);
  n.players[n.current]!.gold = 0;
  expect(() => apply(n, { type: 'buySlot', city, slot: 1, unitType: t }, w)).toThrow();
});
