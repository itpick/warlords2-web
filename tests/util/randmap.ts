// The random map oracle: memory snapshots of the original generator taken before every phase
// (warlords2-decompile/tools/random_map_oracle/snap.py). The snapshots hold original game
// memory, so they are not in the repository; tests that need them skip without them.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Gen, SIZE, type GenResources } from '../../src/engine/randmap/gen';

const ROOT = process.env.RANDMAP_SNAPS ?? resolve(__dirname, '../../../warlords2-decompile/tools/random_map_oracle/snaps');
export const haveSnaps = existsSync(ROOT);
export const SEEDS = [12345, 1, 777, 99, 4242];

export function resources(): GenResources {
  const f = (n: string) => new Uint8Array(readFileSync(resolve(__dirname, `../../assets/data/randmap/${n}.bin`)));
  return { dat1010: f('dat1010'), scn30000: f('scn30000'), armytype: f('armytype'), terrinfo: f('terrinfo'),
    string: f('string'), error: f('error'), file: f('file') };
}

type Ptrs = Record<keyof typeof SIZE, [number, number]>;
type Phase = { name: string; fn: string; seed: number; calls: number; ptrs: Ptrs };
export type Meta = { seed: number; params: [number, number, number, number]; phases: Phase[]; end: { seed: number; calls: number; ptrs: Ptrs } };
export type BufName = keyof typeof SIZE;
export const BUFS: BufName[] = ['dat', 'map', 'tiles', 'rd', 'gs'];

export const meta = (seed: number): Meta => JSON.parse(readFileSync(`${ROOT}/s${seed}/meta.json`, 'utf8')) as Meta;

export class Snapshot {
  private readonly data: Uint8Array;
  private readonly heap: Uint8Array;
  constructor(readonly seed: number, readonly name: string, readonly ptrs: Ptrs) {
    this.data = new Uint8Array(readFileSync(`${ROOT}/s${seed}/${name}.data.bin`));
    this.heap = new Uint8Array(readFileSync(`${ROOT}/s${seed}/${name}.heap.bin`));
  }
  /** The bytes at an emulator address (data section 0x20000000.., heap 0x50000000..). */
  at(addr: number, n: number): Uint8Array {
    const [seg, base] = addr >= 0x50000000 ? [this.heap, 0x50000000] : [this.data, 0x20000000];
    return seg.slice(addr - base, addr - base + n);
  }
  /** A buffer's bytes; zeros when the original has not allocated it yet. */
  buf(b: BufName): Uint8Array {
    const ptr = new DataView(this.at(this.ptrs[b][0], 4).buffer).getUint32(0);
    return ptr ? this.at(ptr, SIZE[b]) : new Uint8Array(SIZE[b]);
  }
}

/** The generator as the original had it just before phase `fn` (hex address, e.g. '100a01e8'),
 *  and the snapshot after that phase. */
export function phase(seed: number, fn: string): { g: Gen; before: Snapshot; after: Snapshot; rngAfter: { rng: number; rngCalls: number }; params: Meta['params'] } {
  const m = meta(seed), i = m.phases.findIndex(p => p.fn === fn);
  if (i < 0) throw new Error(`no phase ${fn}`);
  const p = m.phases[i]!, next = m.phases[i + 1] ?? { ...m.end, name: 'end' };
  const before = new Snapshot(seed, p.name, m.end.ptrs), after = new Snapshot(seed, next.name, m.end.ptrs);
  const g = new Gen(resources(), p.seed);
  g.rng.rngCalls = p.calls;
  for (const b of BUFS) g[b].b.set(before.buf(b));
  return { g, before, after, rngAfter: { rng: next.seed, rngCalls: next.calls }, params: m.params };
}

/** The first differences of a buffer from the snapshot, as "offset: got/want" (empty = equal). */
export function diffBuf(got: Uint8Array, want: Uint8Array, limit = 8): string[] {
  const out: string[] = [];
  for (let i = 0; i < want.length && out.length < limit; i++) {
    if (got[i] !== want[i]) out.push(`0x${i.toString(16)}: ${got[i]}/${want[i]}`);
  }
  return out;
}

/** Every buffer and the Random() state must match the original after the phase. */
export function differences(t: ReturnType<typeof phase>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const b of BUFS) {
    const d = diffBuf(t.g[b].b, t.after.buf(b));
    if (d.length) out[b] = d;
  }
  if (t.g.rng.rngCalls !== t.rngAfter.rngCalls || t.g.rng.rng !== t.rngAfter.rng) out.rng = `${t.g.rng.rngCalls} calls, original ${t.rngAfter.rngCalls}`;
  return out;
}
