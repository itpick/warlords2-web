import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, test } from 'vitest';
import { Gen } from '../../../src/engine/randmap/gen';
import { applyChoices, cityText, clearMap, loadRandom, loadTemplate, siteText, writeScn } from '../../../src/engine/randmap/setup';
import { BUFS, SEEDS, Snapshot, diffBuf, haveSnaps, meta, resources } from '../../util/randmap';

const file = (seed: number, n: string) => new Uint8Array(readFileSync(resolve(__dirname,
  `../../../../warlords2-decompile/tools/random_map_oracle/snaps/s${seed}/${n}`)));

describe.skipIf(!haveSnaps).each(SEEDS)('seed %i', seed => {
  const m = () => meta(seed);
  const snap = (name: string) => new Snapshot(seed, name, m().end.ptrs);

  test('loading RANDOM and the choices give the state the template step starts from', () => {
    const [water, hills, cities, forest] = m().params;
    const g = new Gen(resources(), seed);
    loadRandom(g);
    applyChoices(g, { water, hills, cities, forest });
    const want = snap(m().phases[0]!.name);
    for (const b of ['dat', 'map'] as const) expect(diffBuf(g[b].b, want.buf(b))).toEqual([]);
  });

  test('template and blank map give the state the coast step starts from', () => {
    const g = new Gen(resources(), seed);
    const before = snap(m().phases[0]!.name), after = snap(m().phases[1]!.name);
    for (const b of BUFS) g[b].b.set(before.buf(b));
    loadTemplate(g);
    clearMap(g);
    for (const b of BUFS) expect(diffBuf(g[b].b, after.buf(b)), b).toEqual([]);
  });

  test('the saved files', () => {
    const g = new Gen(resources(), seed);
    for (const b of BUFS) g[b].b.set(snap('end').buf(b));
    expect(diffBuf(writeScn(g), file(seed, 'SCN10000'))).toEqual([]);
    expect(diffBuf(g.tiles.b.slice(0, 34944), file(seed, 'MAP10000'))).toEqual([]);
    expect(diffBuf(g.rd.b, file(seed, 'RD10000'))).toEqual([]);
    expect(diffBuf(cityText(g), file(seed, 'CTY10000'))).toEqual([]);
    expect(diffBuf(siteText(g), file(seed, 'SPC10000'))).toEqual([]);
  });
});
