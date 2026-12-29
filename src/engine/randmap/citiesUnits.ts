// What the city phases read from the game files, plus the C string calls they make.
import { Gen, Mem } from './gen';

/** The army type table: 29 records of 62 bytes (PPC FUN_10048ccc loads and byte swaps them). */
const UNITS = 29, UNIT_BYTES = 62;

/** One army type: its id and the 20 numbers that follow its 20 byte name. */
export type UnitType = { id: number; v: number[] };

/** PPC FUN_10048ccc: the army types ('DAT ' resource, little-endian). */
export function unitTypes(g: Gen): UnitType[] {
  const d = new DataView(g.res.armytype.buffer, g.res.armytype.byteOffset, g.res.armytype.byteLength);
  return Array.from({ length: UNITS }, (_, i) => {
    const o = i * UNIT_BYTES;
    return { id: d.getInt16(o, true), v: Array.from({ length: 20 }, (_, k) => d.getInt16(o + 22 + k * 2, true)) };
  });
}

/** PPC FUN_10049628 / FUN_1004a178: the first record with this id. */
export const unitById = (units: UnitType[], id: number): UnitType | undefined => units.find(u => u.id === id);

/** PPC FUN_10025f98: the 6 byte summary of army types 0..28. An id without a record keeps the
 *  previous one's bytes (the original reuses its buffer). */
export function unitSummary(units: UnitType[]): Int8Array[] {
  let rec: UnitType = { id: -1, v: new Array<number>(20).fill(0) };
  return Array.from({ length: UNITS }, (_, i) => {
    rec = unitById(units, i) ?? rec;
    return Int8Array.of(rec.v[16]!, rec.v[17]!, rec.v[18]!, rec.v[19]!, rec.v[13]!, rec.v[15]!);
  });
}

/** PPC FUN_1005f50c: string `index` of group `group` in a string list resource ('STR ' style,
 *  little-endian: [offset, count] per group, then offsets of C strings). A negative index picks
 *  one at random. */
export function listString(g: Gen, data: Uint8Array, group: number, index: number): Uint8Array {
  const d = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const table = d.getInt16(group * 4, true), count = d.getInt16(group * 4 + 2, true);
  if (index < 0) index = g.dice(1, count, -1);
  if (index > count - 1) index = count - 1;
  return cstr(data, d.getInt16(table + index * 2, true));
}

/** The bytes of the C string at `o`, without its NUL. */
export function cstr(b: Uint8Array, o: number): Uint8Array {
  const end = b.indexOf(0, o);
  return b.subarray(o, end < 0 ? b.length : end);
}

/** strcpy into a buffer. */
export function strcpy(m: Mem, o: number, s: Uint8Array): void {
  m.b.set(s, o);
  m.set8(o + s.length, 0);
}

export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** The sprintf the phases need: %s (bytes), %d and %03d. */
export function sprintf(format: string, ...args: (number | Uint8Array)[]): Uint8Array {
  const parts = format.split(/(%0?\d*[sd])/);
  let k = 0;
  return concat(...parts.map((p, i) => {
    if (i % 2 === 0) return Uint8Array.from(p, c => c.charCodeAt(0));
    const a = args[k++]!;
    if (typeof a !== 'number') return a;
    const width = Number(p.slice(1, -1));
    return Uint8Array.from(String(a).padStart(width, '0'), c => c.charCodeAt(0));
  }));
}
