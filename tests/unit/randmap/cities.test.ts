import { describe, expect, test } from 'vitest';
import { phase, differences, resources, SEEDS, haveSnaps } from '../../util/randmap';
import { Gen } from '../../../src/engine/randmap/gen';
import { capitalsNamesGold, cityDefenceAndProduction, cityRecords, citySites, ruins } from '../../../src/engine/randmap/cities';
import { listString, unitSummary, unitTypes } from '../../../src/engine/randmap/citiesUnits';

describe.skipIf(!haveSnaps).each(SEEDS)('seed %i', seed => {
  test.each([
    ['city sites', '100a6ae8', citySites],
    ['ruins', '100a6f38', ruins],
    ['city records', '100a7248', cityRecords],
    ['capitals, names, gold', '100ab334', capitalsNamesGold],
    ['defence, names, income, production', '100a88d0', (g: Gen) => cityDefenceAndProduction(g)],
  ] as const)('%s (%s)', (_name, fn, run) => {
    const t = phase(seed, fn);
    run(t.g);
    expect(differences(t)).toEqual({});
  });
});

describe.skipIf(!haveSnaps)('city resources', () => {
  test('army types have ids and a summary each', () => {
    const units = unitTypes(new Gen(resources(), 1));
    expect(units).toHaveLength(29);
    expect(unitSummary(units)).toHaveLength(29);
  });
  test("'file' string 0 of group 0x15 names the army type file", () => {
    const g = new Gen(resources(), 1);
    expect(String.fromCharCode(...listString(g, g.res.file, 0x15, 0))).toContain('ARMYTYPE');
    expect(g.rng.rngCalls).toBe(0);
  });
});
