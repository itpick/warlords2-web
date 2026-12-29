// The scenario's guardian strengths are big-endian words at SCN+0x1006 (main.c sGuardStr). Read
// backwards they came out in the thousands, and every guarded ruin killed the hero.
import { describe, expect, test } from 'vitest';
import { guardianStrength, siteGuardianFight } from '../../src/engine/aiRoam';
import { loadWorld } from '../../src/data/world';
import { testAssets } from '../util/harness';
import { heroAt, MYRE } from '../util/game';

describe('ruin guardians', () => {
  test('every scenario has strengths a hero can meet', () => {
    const a = testAssets();
    for (const sc of a.scenarios) {
      const w = loadWorld(a, sc.name);
      for (let g = 1; g <= 9; g++) {
        expect(guardianStrength(w, g), `${sc.name} ${g}`).toBeGreaterThan(0);
        expect(guardianStrength(w, g), `${sc.name} ${g}`).toBeLessThanOrEqual(9);
      }
    }
  });

  test('a hero usually wins the fight, and sometimes falls', () => {
    const { w, s, hero } = heroAt(MYRE.x, MYRE.y);
    let wins = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const t = structuredClone(s);
      t.rng = seed * 7919;
      t.cities[t.cityCount]!.site.guardian = 1;   // strength 5
      if (siteGuardianFight(t, w, hero, t.cityCount)) wins++;
    }
    expect(wins).toBeGreaterThan(300);
    expect(wins).toBeLessThan(400);
  });
});
