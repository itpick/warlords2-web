// A whole generation against the files the original saves for the same seed and choices.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { generateMap } from '../../../src/engine/randmap';
import { SEEDS, diffBuf, haveSnaps, meta, resources } from '../../util/randmap';

const file = (seed: number, n: string) => new Uint8Array(readFileSync(resolve(__dirname,
  `../../../../warlords2-decompile/tools/random_map_oracle/snaps/s${seed}/${n}`)));

describe.skipIf(!haveSnaps).each(SEEDS)('seed %i', seed => {
  test('the saved files equal the original\'s', () => {
    const [water, hills, cities, forest] = meta(seed).params;
    const m = generateMap(resources(), seed, { water, hills, cities, forest });
    for (const [got, name] of [[m.scn, 'SCN'], [m.map, 'MAP'], [m.roads, 'RD'], [m.cty, 'CTY'], [m.spc, 'SPC'], [m.sgn, 'SGN']] as const) {
      expect(diffBuf(got, file(seed, `${name}10000`)), name).toEqual([]);
      expect(got.length, name).toBe(file(seed, `${name}10000`).length);
    }
  });
});
