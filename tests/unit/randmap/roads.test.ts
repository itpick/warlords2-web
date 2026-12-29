import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { roads, roadShapes, signposts } from '../../../src/engine/randmap/roads';
import { phase, differences, SEEDS, haveSnaps } from '../../util/randmap';

const ROOT = process.env.RANDMAP_SNAPS ?? resolve(__dirname, '../../../../warlords2-decompile/tools/random_map_oracle/snaps');

describe.skipIf(!haveSnaps).each(SEEDS)('seed %i', seed => {
  test('roads (100aafb8)', () => { const t = phase(seed, '100aafb8'); roads(t.g); expect(differences(t)).toEqual({}); });
  test('road shapes (100a4ae8)', () => { const t = phase(seed, '100a4ae8'); roadShapes(t.g); expect(differences(t)).toEqual({}); });
  test('signposts (100a4e0c)', () => {
    const t = phase(seed, '100a4e0c');
    const res = signposts(t.g);
    expect(differences(t)).toEqual({});
    expect(Buffer.from(res).equals(readFileSync(`${ROOT}/s${seed}/SGN10000`))).toBe(true);
  });
});
