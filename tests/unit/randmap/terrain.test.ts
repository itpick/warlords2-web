import { describe, expect, test } from 'vitest';
import { coast, forests, strips, rivers, hills, swamp } from '../../../src/engine/randmap/terrain';
import { phase, differences, SEEDS, haveSnaps } from '../../util/randmap';

const PHASES = [
  ['100a01e8', coast], ['100a3a80', forests], ['100abcec', strips],
  ['100a9c08', rivers], ['100a271c', hills], ['100a66a8', swamp],
] as const;

describe.skipIf(!haveSnaps).each(SEEDS)('seed %i', seed => {
  test.each(PHASES)('%s', (fn, run) => {
    const t = phase(seed, fn);
    run(t.g);
    expect(differences(t)).toEqual({});
  });
});
