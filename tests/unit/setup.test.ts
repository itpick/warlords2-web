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

describe('presets', () => {
  test('each preset matches itself', () => {
    expect(matchPreset(PRESETS.beginner)).toBe('beginner');
    expect(matchPreset(PRESETS.intermediate)).toBe('intermediate');
    expect(matchPreset(PRESETS.advanced)).toBe('advanced');
  });
  test('an edited preset is custom', () => { expect(matchPreset({ ...PRESETS.beginner, hiddenMap: true })).toBe('custom'); });
});
