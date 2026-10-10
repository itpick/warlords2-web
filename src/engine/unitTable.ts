// The original's unit table (PPC: one 0x16-byte entry per unit in a 1000-entry table). The
// replica packs units into army records; every slot also carries its unit's index in the
// original's table (Army.uid), because the computer player walks a tile's units by that index,
// from the highest down (FUN_10018b14, FUN_1001a470, FUN_10010b30, FUN_10014e44, FUN_1001ee88,
// FUN_1001ed3c), and which unit it takes first follows these indices, not record and slot
// order. A new unit takes the lowest free index (FUN_10021434), so a unit made after a death
// takes the dead unit's place. main.c sArmyUid / UidSync / AIUnitsInDesc.
import type { Army, GameState } from './state';

export const UID_MAX = 1000;
const EMPTY = 0xff;

/** The index of slot k's unit (-1: none, or not yet given one). */
export function uidOf(a: Army, k: number): number {
  return a.uid?.[k] ?? -1;
}

/** The indices held by a unit now (a dead or emptied slot holds none). */
function usedIndices(s: GameState): Uint8Array {
  const used = new Uint8Array(UID_MAX);
  for (const a of s.armies)
    for (let k = 0; k < 4; k++) {
      const u = uidOf(a, k);
      if (a.types[k] !== EMPTY && u >= 0 && u < UID_MAX) used[u] = 1;
    }
  return used;
}

/** PPC FUN_10021434: slot k of record `a` (a new unit) takes the lowest free index. */
export function giveUid(s: GameState, a: Army, k: number): void {
  if (!a.uid) a.uid = [-1, -1, -1, -1];
  a.uid[k] = -1;
  const used = usedIndices(s);
  let u = 0;
  while (u < UID_MAX && used[u]) u++;
  a.uid[k] = u < UID_MAX ? u : -1;
}

/** main.c UidSync: an empty slot holds no index, an index held twice stays with the first
 *  holder (record, then slot order), and every unit without one takes the lowest free index in
 *  record and slot order. The starting units get theirs this way (in creation order), and so
 *  does a unit a code path made without one (an older save: UidReset + UidSync, record order). */
export function unitTableSync(s: GameState): void {
  const used = new Uint8Array(UID_MAX);
  for (const a of s.armies) {
    if (!Array.isArray(a.uid) || a.uid.length !== 4) a.uid = [-1, -1, -1, -1];
    for (let k = 0; k < 4; k++) {
      const u = a.uid[k]!;
      if (a.types[k] === EMPTY || u < 0 || u >= UID_MAX || used[u]) a.uid[k] = -1;
      else used[u] = 1;
    }
  }
  let next = 0;
  for (const a of s.armies)
    for (let k = 0; k < 4; k++) {
      if (a.types[k] === EMPTY || a.uid[k]! >= 0) continue;
      while (next < UID_MAX && used[next]) next++;
      if (next >= UID_MAX) return;
      a.uid[k] = next; used[next] = 1;
    }
}

/** One unit: a record index and a slot. */
export type UnitAt = { rec: number; slot: number };

/** main.c AIUnitsInDesc: side p's units on the records `keep` accepts (below record 100, a lead
 *  slot, x >= 0: AIRecMine), in the original's unit-table order from the highest index down. */
export function unitsDesc(s: GameState, p: number, keep: (a: Army, i: number) => boolean): UnitAt[] {
  unitTableSync(s);
  const out: (UnitAt & { u: number })[] = [];
  const n = Math.min(s.armies.length, 100);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.types[0] === EMPTY || a.x < 0 || !keep(a, i)) continue;
    for (let k = 0; k < 4; k++) if (a.types[k] !== EMPTY) out.push({ rec: i, slot: k, u: uidOf(a, k) });
  }
  out.sort((x, y) => y.u - x.u);
  return out.map(({ rec, slot }) => ({ rec, slot }));
}

/** Side p's units on (x0..x1, y0..y1), highest unit-table index first (main.c AIUnitsInDesc). */
export function unitsInDesc(s: GameState, p: number, x0: number, y0: number, x1: number, y1: number): UnitAt[] {
  return unitsDesc(s, p, a => a.x >= x0 && a.x <= x1 && a.y >= y0 && a.y <= y1);
}

/** Side p's records on (x, y), each once, in the order of their units' highest index first
 *  (main.c AIRecsAtDesc: FUN_1001ee88 / FUN_1001ed3c gather a tile's units from the last index
 *  down). */
export function recsAtDesc(s: GameState, p: number, x: number, y: number): number[] {
  const recs: number[] = [];
  for (const u of unitsInDesc(s, p, x, y, x, y)) if (!recs.includes(u.rec)) recs.push(u.rec);
  return recs;
}
