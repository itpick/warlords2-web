// Regrouping units into records (main.c AISnapUnit / AIFillRecord / AIRegroup / AISplitSlots /
// AIRemapSlots / AISeparateUnits). The original's units are separate armies; the remake (and
// this replica) packs up to four units in an army record, so where the original moves single
// units (the garrison's quadrants, a unit dropped from a stack, the expansion groups) the
// records are split or rebuilt. Unit lists follow records by object identity (main.c sAITrack /
// AIOrdOnRemove keep their indices in step with RemoveArmy).
import type { World } from '../data/world';
import type { Army, GameState } from './state';
import { EMPTY, newArmy, recalcArmyStrength, removeArmy } from './armies';
import { ITEM_ST_CARRIED } from './heroes';
import { clearAIOrder, syncAIOrders } from './ai';
import { questTrackBegin, questTrackEnd, questTrackMoved } from './quests';
import { uidOf } from './unitTable';

/** One unit: a record and a slot (main.c AIUnit), the record held by identity. */
export type AIUnitRef = { army: Army | null; slot: number };

/** main.c AIUnitSnap: everything a unit takes to another record. */
export type AIUnitSnap = {
  type: number; moves: number; str: number; upkeep: number; xp: number; medals: number;
  mp: number; name: string; level: number; fromRec: Army; qx: number; qy: number;
  fortify: number; items: number[]; sprite: number;
  /** The unit's index in the original's unit table (main.c AIUnitSnap.uid): it goes along. */
  uid: number;
};

/** The record index of a unit ref, -1 when its record left the table. */
export function refIndex(s: GameState, u: AIUnitRef): number {
  return u.army ? s.armies.indexOf(u.army) : -1;
}

/** The hero the computer's hero step works with (main.c sHeroTrackRec), by identity; the
 *  regroup moves it with its hero unit (QuestRefSet's bit 16). */
export const heroTrack: { army: Army | null } = { army: null };

/** main.c AISnapUnit. A hero takes the record's items along. */
export function aiSnapUnit(s: GameState, rec: number, slot: number): AIUnitSnap {
  const a = s.armies[rec]!;
  const t = a.types[slot]!;
  return {
    type: t, moves: a.baseMove[slot]!, str: a.strength[slot]!, upkeep: a.upkeep[slot]!, xp: a.xp[slot]!,
    medals: a.medals[slot]!, mp: a.mp & 0xff, name: a.name, level: a.heroLevel, fromRec: a,
    qx: a.x, qy: a.y, fortify: a.fortify, sprite: a.sprite, uid: uidOf(a, slot),
    items: t === 0x1c ? s.items.map((it, i) => (it.status === ITEM_ST_CARRIED && it.carrier === rec ? i + 1 : 0)).filter(i => i > 0) : [],
  };
}

/** main.c AIFillRecord: record `rec` (cleared) holds units[0..n) on (x,y), owner and origin p.
 *  MP is the lowest of the units' old records' (127 none = 0), the fortify byte the highest; a
 *  hero gives the record its name, level and items (the carriers follow), else the record takes
 *  the lead type's name. */
export function aiFillRecord(s: GameState, w: World, p: number, rec: number, units: AIUnitSnap[], x: number, y: number): void {
  const a = newArmy();
  a.x = x; a.y = y; a.owner = p; a.originOwner = p;
  let hero = -1, mp = 127, fort = 0;
  units.forEach((u, k) => {
    a.types[k] = u.type; a.baseMove[k] = u.moves; a.strength[k] = u.str; a.upkeep[k] = u.upkeep; a.xp[k] = u.xp;
    a.medals[k] = u.medals;
    a.uid[k] = u.uid;                                    // the units keep their table index
    if (u.mp < mp) mp = u.mp;
    if (u.type === 0x1c) hero = k;
    if (u.fortify > fort) fort = u.fortify;
  });
  a.mp = mp === 127 ? 0 : mp;
  a.fortify = fort;
  if (hero >= 0) {
    const h = units[hero]!;
    a.name = h.name;
    a.heroLevel = h.level;
    a.sprite = h.sprite;
    let slot = 0;
    for (const u of units) {
      if (u.type !== 0x1c) continue;
      for (const id of u.items) {
        const it = s.items[id - 1];
        if (it && it.status === ITEM_ST_CARRIED) it.carrier = rec;
        if (slot < 4) a.items[slot++] = id;
      }
      if (heroTrack.army === u.fromRec) heroTrack.army = a;
      questTrackMoved(u.fromRec, a);                     // main.c QuestRecMoved
    }
  } else {
    a.name = w.units[a.types[0]!]?.name ?? '';
    a.sprite = w.units[a.types[0]!]?.id ?? a.types[0]!;
  }
  recalcArmyStrength(a);
  s.armies[rec] = a;
}

/** main.c AIRegroup: the listed units (in list order) are rebuilt into records on their (qx,qy):
 *  consecutive units on the same tile share a record (at most four). The records involved are
 *  reused in order, further ones appended; the emptied ones go (AICompactEmpty). Each produced
 *  record keeps its first unit's old record's type / target and loses dest, front, stuck and
 *  group; home is the city. False when the record table ran out. */
export function aiRegroup(s: GameState, w: World, p: number, units: AIUnitSnap[], homeCity: number): boolean {
  if (units.length === 0) return true;
  questTrackBegin(s);
  const involved: Army[] = [];
  for (const u of units) if (!involved.includes(u.fromRec)) involved.push(u.fromRec);
  const saved = new Map<Army, ReturnType<typeof clearAIOrder>>();
  for (const a of involved) {
    const i = s.armies.indexOf(a);
    saved.set(a, i >= 0 && s.aiOrders[i] ? { ...s.aiOrders[i]! } : clearAIOrder());
  }
  // the involved records are emptied (items and links rebuilt by the fill)
  const slotsOf = involved.map(a => s.armies.indexOf(a));
  for (const i of slotsOf) {
    if (i < 0) continue;
    const a = s.armies[i]!;
    for (let k = 0; k < 4; k++) { a.types[k] = EMPTY; a.baseMove[k] = 0; a.strength[k] = 0; a.upkeep[k] = 0; a.xp[k] = 0; a.medals[k] = 0; }
    a.uid = [-1, -1, -1, -1];
    a.items = [0, 0, 0, 0];
  }
  let i = 0, nextInv = 0, ok = true;
  const made: number[] = [];
  while (i < units.length) {
    let cnt = 1;
    while (i + cnt < units.length && cnt < 4 && units[i + cnt]!.qx === units[i]!.qx && units[i + cnt]!.qy === units[i]!.qy) cnt++;
    let rec: number;
    if (nextInv < slotsOf.length) rec = slotsOf[nextInv++]!;
    else {
      if (s.armies.length >= 100) { ok = false; break; }
      s.armies.push(newArmy());
      rec = s.armies.length - 1;
      syncAIOrders(s);
    }
    if (rec < 0) { i += cnt; continue; }
    aiFillRecord(s, w, p, rec, units.slice(i, i + cnt), units[i]!.qx, units[i]!.qy);
    const o = { ...(saved.get(units[i]!.fromRec) ?? clearAIOrder()) };
    o.destX = -1; o.destY = -1; o.front = 0; o.home = homeCity & 0xff;
    o.flags &= ~0x40;
    o.group = 0;
    s.aiOrders[rec] = o;
    s.armies[rec]!.group = 0;
    made.push(rec);
    i += cnt;
  }
  if (!ok) {
    // out of records: the rest of the units stay in the last reused record's free slots
    const rec = nextInv > 0 ? slotsOf[nextInv - 1]! : -1;
    const a = rec >= 0 ? s.armies[rec] : undefined;
    if (a) {
      while (i < units.length) {
        const k = a.types.indexOf(EMPTY);
        if (k < 0) break;
        const u = units[i]!;
        a.types[k] = u.type; a.baseMove[k] = u.moves; a.strength[k] = u.str; a.upkeep[k] = u.upkeep; a.xp[k] = u.xp;
        a.uid[k] = u.uid;
        i++;
      }
      recalcArmyStrength(a);
    }
  }
  // AICompactEmpty
  for (let r = s.armies.length - 1; r >= 0; r--) {
    const a = s.armies[r]!;
    if (a.owner === p && a.types[0] === EMPTY) removeArmy(s, w, r);
  }
  questTrackEnd(s);
  return ok;
}

/** main.c AISplitSlots: the given slots of record `rec` become a new record on the same tile (the
 *  rest stays in rec); both keep rec's orders. -1 when nothing or everything was selected, or the
 *  table is full. */
export function aiSplitSlots(s: GameState, w: World, p: number, rec: number, slots: number[]): number {
  if (slots.length === 0) return -1;
  const a = s.armies[rec];
  if (!a) return -1;
  const sel: AIUnitSnap[] = [], rest: AIUnitSnap[] = [];
  for (let k = 0; k < 4; k++) {
    if (a.types[k] === EMPTY) continue;
    (slots.includes(k) ? sel : rest).push(aiSnapUnit(s, rec, k));
  }
  if (sel.length === 0 || rest.length === 0) return -1;
  if (s.armies.length >= 100) return -1;
  questTrackBegin(s);
  s.armies.push(newArmy());
  const nr = s.armies.length - 1;
  syncAIOrders(s);
  const keep = { ...(s.aiOrders[rec] ?? clearAIOrder()) };
  const x = a.x, y = a.y, origin = a.originOwner, status = a.status;
  // the rest refills rec in place (same object: the identity of the staying record is kept)
  const tmpIdx = rec;
  aiFillRecord(s, w, p, tmpIdx, rest, x, y);
  const restArmy = s.armies[tmpIdx]!;
  Object.assign(a, restArmy);
  s.armies[tmpIdx] = a;
  if (heroTrack.army === restArmy) heroTrack.army = a;
  questTrackMoved(restArmy, a);
  aiFillRecord(s, w, p, nr, sel, x, y);
  // the original moves single units, which keep their own origin and embarked status (main.c's
  // AIFillRecord zeroes the record: a split stack on water would lose its boat)
  a.originOwner = origin; s.armies[nr]!.originOwner = origin;
  a.status = status; s.armies[nr]!.status = status;
  s.aiOrders[rec] = { ...keep };
  s.aiOrders[nr] = { ...keep };
  questTrackEnd(s);
  return nr;
}

/** main.c AIRemapSlots: after record `rec` was split (the selected slots left), the entries of
 *  `list` still pointing into it get their compacted slot; the ones that left are dropped. */
function remapSlots(rec: Army, slots: number[], occ: boolean[], list: AIUnitRef[]): void {
  for (const u of list) {
    if (u.army !== rec) continue;
    if (slots.includes(u.slot)) { u.army = null; continue; }
    let ns = 0;
    for (let k = 0; k < u.slot; k++) if (occ[k] && !slots.includes(k)) ns++;
    u.slot = ns;
  }
}

/** main.c AISeparateUnits: the given units become their own records on their tile (a record
 *  whose every unit is listed stays whole); returns the resulting stack. `others` is a unit list
 *  whose entries are remapped after the splits. */
export function aiSeparateUnits(s: GameState, w: World, p: number, units: AIUnitRef[], others: AIUnitRef[]): number[] {
  const out: number[] = [];
  const involved: Army[] = [];
  for (const u of units) if (u.army && !involved.includes(u.army) && involved.length < 8) involved.push(u.army);
  for (const a of involved) {
    const rec = s.armies.indexOf(a);
    if (rec < 0) continue;
    const slots = units.filter(u => u.army === a).map(u => u.slot);
    const all = a.types.filter(t => t !== EMPTY).length;
    if (slots.length >= all) { if (out.length < 8) out.push(rec); continue; }
    const occ = [0, 1, 2, 3].map(k => a.types[k] !== EMPTY);
    const nr = aiSplitSlots(s, w, p, rec, slots);
    if (nr >= 0) {
      remapSlots(a, slots, occ, others);
      if (out.length < 8) out.push(nr);
    }
  }
  return out;
}
