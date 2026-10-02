import { describe, expect, test } from 'vitest';
import { PRESETS, difficultyRating, matchPreset, type Level } from '../../src/engine/setup';

const eight = (l: Level, n: number): Level[] => [...Array(n).fill('human'), ...Array(8 - n).fill(l)];

describe('difficulty rating (measured on the original)', () => {
  test('Beginner, 1 human vs 7 Knights = 25%', () => { expect(difficultyRating(PRESETS.beginner, eight('knight', 1))).toBe(25); });
  test('Beginner vs Lords = 52%', () => { expect(difficultyRating(PRESETS.beginner, eight('lord', 1))).toBe(52); });
  test('Beginner vs Warlords = 79%', () => { expect(difficultyRating(PRESETS.beginner, eight('warlord', 1))).toBe(79); });
  test('Beginner, all human = 79%', () => { expect(difficultyRating(PRESETS.beginner, Array(8).fill('human'))).toBe(79); });
  test('Beginner + quests vs Warlords = 82%', () => {
    expect(difficultyRating({ ...PRESETS.beginner, quests: true }, eight('warlord', 1))).toBe(82);
  });
});

describe('preset tables (main.c:6879 ApplyOptionsPreset)', () => {
  test('beginner', () => {
    expect(PRESETS.beginner).toEqual({ neutral: 0, razing: 'always', quests: false, viewEnemies: true, hiddenMap: false,
      diplomacy: false, viewProduction: true, intenseCombat: false, militaryAdvisor: true, quickStart: false, randomTurns: false });
  });
  test('intermediate', () => {
    expect(PRESETS.intermediate).toEqual({ neutral: 1, razing: 'onCapture', quests: true, viewEnemies: false, hiddenMap: false,
      diplomacy: true, viewProduction: true, intenseCombat: true, militaryAdvisor: true, quickStart: false, randomTurns: false });
  });
  test('advanced', () => {
    expect(PRESETS.advanced).toEqual({ neutral: 2, razing: 'never', quests: true, viewEnemies: false, hiddenMap: true,
      diplomacy: true, viewProduction: false, intenseCombat: true, militaryAdvisor: true, quickStart: false, randomTurns: false });
  });
});

// Hand arithmetic from main.c:7008 DifficultyOptionsTerm / 7040 CalcDifficultyRatingSides.
// Beginner term = 3*0 - 1 (viewEnemies) + 0 = -1. All-human levels give AI term 80.
describe('rating terms', () => {
  const B = PRESETS.beginner;
  const humans = Array(8).fill('human') as Level[];
  const r = (o: Partial<typeof B>, l: Level[] = humans) => difficultyRating({ ...B, ...o }, l);
  test('razing onCapture +3: -1+3=2, 82', () => { expect(r({ razing: 'onCapture' })).toBe(82); });
  test('razing never +6: -1+6=5, 85', () => { expect(r({ razing: 'never' })).toBe(85); });
  test('viewProduction off +1: -1+1=0, 80', () => { expect(r({ viewProduction: false })).toBe(80); });
  test('neutral Strong: 3*1-1=2, 82; Active: 3*2-1=5, 85', () => {
    expect(r({ neutral: 1 })).toBe(82);
    expect(r({ neutral: 2 })).toBe(85);
  });
  test('diplomacy: 3-1=2, 82; hiddenMap likewise', () => {
    expect(r({ diplomacy: true })).toBe(82);
    expect(r({ hiddenMap: true })).toBe(82);
  });
  test('viewEnemies off removes the -1: term 0, 80', () => { expect(r({ viewEnemies: false })).toBe(80); });
  test('cap: term 19 stays 19 (3*(2+1+1)=12, +6 never, +1 viewProd off, viewEnemies off) -> 99', () => {
    expect(r({ neutral: 2, diplomacy: true, quests: true, razing: 'never', viewProduction: false, viewEnemies: false })).toBe(99);
  });
  test('cap: term exactly 20 stays 20 (3*(2+1+1+1)=15, -1, +6) -> 100', () => {
    expect(r({ neutral: 2, diplomacy: true, quests: true, hiddenMap: true, razing: 'never' })).toBe(100);
  });
  test('cap: term 22 (15+6+1) is capped to 20 -> 100', () => {
    expect(r({ neutral: 2, diplomacy: true, quests: true, hiddenMap: true, razing: 'never', viewProduction: false, viewEnemies: false })).toBe(100);
  });
  test('knight + warlord sides: trunc((80+240)/6)=53, -1 -> 52', () => {
    expect(r({}, ['knight', 'warlord', 'human'])).toBe(52);
  });
  test('ai 77 is not bumped: 9 warlords + 1 lord = trunc(2320/30)=77 -> 76', () => {
    expect(r({}, [...Array(9).fill('warlord'), 'lord'] as Level[])).toBe(76);
  });
  test('ai >77 bumps to 80: 19 warlords + 1 lord = trunc(4720/60)=78 -> 80, 79', () => {
    expect(r({}, [...Array(19).fill('warlord'), 'lord'] as Level[])).toBe(79);
  });
  test("'off' and 'human' sides are excluded: knight + off + human = trunc(80/3)=26, 25", () => {
    expect(r({}, ['knight', 'off', 'human'])).toBe(25);
  });
  test('only off sides: no AI -> 80, 79', () => { expect(r({}, ['off', 'off'])).toBe(79); });
});

describe('presets', () => {
  test('each preset matches itself', () => {
    expect(matchPreset(PRESETS.beginner)).toBe('beginner');
    expect(matchPreset(PRESETS.intermediate)).toBe('intermediate');
    expect(matchPreset(PRESETS.advanced)).toBe('advanced');
  });
  test('an edited preset is custom', () => { expect(matchPreset({ ...PRESETS.beginner, hiddenMap: true })).toBe('custom'); });
});
