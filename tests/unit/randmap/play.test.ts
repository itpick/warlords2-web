// A game on a generated map: the engine loads it and the sides take turns.
import { expect, test } from 'vitest';
import { testAssets } from '../../util/harness';
import { loadWorld } from '../../../src/data/world';
import { randomFile, randomInfo } from '../../../src/data/randomMap';
import { newSetup } from '../../../src/engine/setup';
import { newGame } from '../../../src/engine/init';
import { apply } from '../../../src/engine/commands';
import { razeCity } from '../../../src/engine/victory';
import { isRazed } from '../../../src/engine/terrain';
import { DEFAULT_CHOICES } from '../../../src/engine/randmap/setup';

test.each([1, 2, 3])('seed %i: eight sides, a playable world', seed => {
  const a = testAssets();
  const file = randomFile(seed, DEFAULT_CHOICES);
  const info = randomInfo(a, file), w = loadWorld(a, file);
  expect(info.sides.filter(s => s.used).length).toBeGreaterThanOrEqual(2);
  const start = newGame(w, newSetup(info, -1), seed);
  expect(start.state.cityCount).toBeGreaterThan(20);
  expect(Object.keys(a.cityDescs(file)).length).toBeGreaterThan(20);
  const human = start.state.players[start.state.current]!;
  expect(human.alive).toBe(true);
  let s = start.state;
  if (s.pending) s = apply(s, { type: 'answerHero', hire: true, name: 'Sir Test', female: false }, w).state;
  expect(s.armies.length).toBeGreaterThan(0);
});

test.each([1, 2, 3, 4, 5])('seed %i: thirty rounds of computer turns run', seed => {
  const a = testAssets();
  const file = randomFile(seed, { water: seed % 7, hills: (seed * 3) % 7, cities: (seed * 5) % 7, forest: 3 });
  const info = randomInfo(a, file), w = loadWorld(a, file);
  let s = newGame(w, newSetup(info, -1), seed).state;
  for (let i = 0; i < 30 && !s.over; i++) {
    if (s.pending) s = apply(s, { type: 'answerHero', hire: true, name: 'Sir Test', female: false }, w).state;
    if (s.decision?.kind === 'victory') s = apply(s, { type: 'answerVictory', choice: 0 }, w).state;
    if (s.decision) break;
    s = apply(s, { type: 'endTurn' }, w).state;
  }
  expect(s.turn).toBeGreaterThan(5);
}, 120000);

test('the chosen sets travel with the map name into the world', () => {
  const a = testAssets();
  const plain = loadWorld(a, randomFile(5, DEFAULT_CHOICES)), grass = a.pict(30022), shields = a.pict(30010);
  const file = randomFile(5, DEFAULT_CHOICES, { terrain: 1, army: 1, city: 1, shield: 1 });
  const w = loadWorld(a, file);
  expect(w.units.map(u => u.name)).not.toEqual(plain.units.map(u => u.name));
  expect(w.mapColor).not.toEqual(plain.mapColor);
  expect(a.pict(30022)).not.toBe(grass);
  expect(a.pict(30010)).not.toBe(shields);
  expect(w.scenario.scn).not.toEqual(plain.scenario.scn);       // Ice World's own template
  loadWorld(a, 'Tutoria');          // a shipped scenario puts the standard art back
  expect(a.pict(30022)).toBe(grass);
  expect(a.pict(30010)).toBe(shields);
});

test('cities can produce allies: the special army types reach the cities', () => {
  const a = testAssets();
  const types = (file: string) => new Set(newGame(loadWorld(a, file), newSetup(randomInfo(a, file), -1), 5).state.cities.flatMap(c => c.slots));
  const without = types(randomFile(5, DEFAULT_CHOICES)), withAllies = types(randomFile(5, DEFAULT_CHOICES, undefined, true));
  expect([...withAllies].some(t => !without.has(t))).toBe(true);
});

test('a razed city is ruins, not a city', () => {
  const a = testAssets(), file = randomFile(5, DEFAULT_CHOICES), w = loadWorld(a, file);
  const s = newGame(w, newSetup(randomInfo(a, file), -1), 5).state;
  const city = s.cities[0]!;
  expect(isRazed(s, w, city)).toBe(false);
  razeCity(s, 0, s.current);
  expect(isRazed(s, w, city)).toBe(true);
});
