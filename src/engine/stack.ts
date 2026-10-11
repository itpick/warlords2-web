// Stacks: the record a click selects, the stack's slots and groups, and Next Group
// (main.c StackLeadAt, BuildStackArrays, StackCheckStates, SelectNextArmy).
import type { World } from '../data/world';
import { HERO } from '../data/units';
import type { Army, GameState } from './state';
import { MAX_ARMIES } from './state';
import { EMPTY } from './armies';

export const MAX_STACK = 8;          // main.c MAX_STACK

export type StackSlot = { army: number; group: number; selected: boolean };

/** gs+0x60C + p*0x1D: player p's fight order of unit type t (row 8 for neutrals, PPC 0xF -> 8). */
function fightOrderOf(s: GameState, p: number, t: number): number {
  const row = p === 0x0f ? 8 : p;
  return s.fightOrder[row * 29 + (t % 29)] ?? 0;
}

/** main.c StackLeadAt (PPC FUN_10021524: FUN_1002122c collects the tile's records from the last
 *  down, FUN_10021a3c sorts them by group tag +0x11 then fight order, both descending): the record
 *  a click on (x,y) selects for player p (main.c adds 50 for a hero). Collected in reverse record
 *  order and sorted stably, so a tie goes to the higher record. -1 when p has no record there. */
export function stackLeadAt(s: GameState, w: World, x: number, y: number, p: number): number {
  void w;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  let best = -1, bestKey = -1;
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.types[0] === EMPTY || a.owner !== p) continue;
    if (a.x !== x || a.y !== y) continue;
    const key = a.group * 1000 + fightOrderOf(s, p, a.types[0]!) + (a.types[0] === HERO ? 50 : 0);
    if (key > bestKey) { bestKey = key; best = i; }
  }
  return best;
}

/** A record still left to Defend: status bit 1 clear (a.defending) or fortify byte +0x2D
 *  nonzero. The turn's skip bit 0x40 is not that byte in the original. */
function stillDefending(a: Army): boolean {
  return a.defending || (a.fortify & ~0x40) !== 0;
}

/** FUN_10021d50: the first tag 1..254 no on-map record of the current side carries. Tag 1
 *  counts as taken only when a record carries it. 0 when 1..254 are all taken. */
function newGroupTag(s: GameState): number {
  const used = new Uint8Array(256);
  const cur = s.current;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.types[0] === EMPTY || a.owner !== cur || a.x < 0) continue;
    used[a.group & 0xff] = 1;
  }
  for (let tag = 1; tag < 0xff; tag++) if (!used[tag]) return tag;
  return 0;
}

/** main.c StackCommitGroups (PPC_0002.c:17000): selected records stop defending (+0x2D = 0;
 *  the turn's skip bit 0x40 stays). Then each window group, in order: one record -> tag 0;
 *  several whose first record is still defending -> tag 1; several active -> a tag this stack
 *  already carried (2..254, popped from the end, so the first entry is never reused) or a new
 *  side-unique tag (FUN_10021d50). */
export function commitGroups(s: GameState, slots: { army: number; group: number; selected?: boolean }[]): void {
  for (const sl of slots) {
    if (!sl.selected) continue;
    const a = s.armies[sl.army];
    if (!a) continue;
    a.defending = false;
    a.fortify &= 0x40;
  }
  const oldTags: number[] = [];
  for (const sl of slots) {
    const a = s.armies[sl.army];
    if (!a) continue;
    const tag = a.group;
    if (tag === 0 || tag === 1 || oldTags.includes(tag)) continue;
    oldTags.push(tag);
  }
  const order: number[] = [];
  for (const sl of slots) {
    if (sl.group < 0 || sl.group >= MAX_STACK || order.includes(sl.group)) continue;
    order.push(sl.group);
  }
  const assigned = new Map<number, number>();
  let nOld = oldTags.length;
  for (const g of order) {
    const members = slots.filter(sl => sl.group === g && s.armies[sl.army]);
    if (members.length === 0) continue;
    let tag: number;
    const first = s.armies[members[0]!.army]!;
    if (members.length === 1) tag = 0;
    else if (stillDefending(first)) tag = 1;
    else {
      nOld--;
      tag = nOld < 1 ? newGroupTag(s) : oldTags[nOld]!;
    }
    assigned.set(g, tag);
    for (const sl of members) s.armies[sl.army]!.group = tag;
  }
  for (const sl of slots) {
    const a = s.armies[sl.army];
    if (!a) continue;
    a.group = sl.group < 0 || sl.group >= MAX_STACK ? 0 : assigned.get(sl.group) ?? 0;
  }
}

/** main.c BuildStackArrays (68k CODE_123 FUN_00000788 + FUN_000008de): the lead first (group 0,
 *  selected), then the owner's other records on the tile in record order: one with the lead's
 *  nonzero group tag joins group 0 (selected), any other is its own group; insertion-sorted by group, then fight
 *  order descending with the hero +50; groups renumbered 0, 1, 2, ... At most 8 slots. */
export function buildStack(s: GameState, w: World, lead: number): StackSlot[] {
  void w;
  const L = s.armies[lead];
  if (!L || lead < 0) return [];
  const slots: StackSlot[] = [{ army: lead, group: 0, selected: true }];
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let ai = 0; ai < n && slots.length < MAX_STACK; ai++) {
    if (ai === lead) continue;
    const a = s.armies[ai]!;
    if (a.x === L.x && a.y === L.y && a.owner === L.owner) {
      if (L.group !== 0 && a.group === L.group) slots.push({ army: ai, group: 0, selected: true });
      else slots.push({ army: ai, group: slots.length, selected: false });
    }
  }
  // the sort key uses the CURRENT player's fight order row (main.c: gs+0x110)
  const prio = (k: StackSlot) => {
    const t = s.armies[k.army]!.types[0]!;
    return fightOrderOf(s, s.current, t) + (t === HERO ? 50 : 0);
  };
  for (let i = 1; i < slots.length; i++) {
    const tmp = slots[i]!, pi = prio(tmp);
    let j = i - 1;
    while (j >= 0) {
      const sj = slots[j]!;
      if (sj.group > tmp.group || (sj.group === tmp.group && prio(sj) < pi)) { slots[j + 1] = sj; j--; }
      else break;
    }
    slots[j + 1] = tmp;
  }
  const remap = new Map<number, number>();
  for (const sl of slots) {
    if (!remap.has(sl.group)) remap.set(sl.group, remap.size);
    sl.group = remap.get(sl.group)!;
  }
  return slots;
}

/** main.c StackCheckStates (PPC FUN_1005c5d4): the first slot of each group shows a box
 *  ('x'), later slots of a group none ('hidden'); the selected group's first slot shows the
 *  check when exactly that group is selected. */
export function stackChecks(slots: StackSlot[]): ('hidden' | 'x' | 'check')[] {
  const C: number[] = slots.map((sl, i) => (i > 0 && sl.group === slots[i - 1]!.group ? -1 : 0));
  const i = slots.findIndex(sl => sl.selected);
  if (i >= 0) {
    const g = slots[i]!.group;
    if (slots.every(sl => (sl.group === g) === sl.selected)) C[i] = 1;
  }
  return C.map(c => (c < 0 ? 'hidden' : c === 0 ? 'x' : 'check'));
}

/** The selected records of a stack (the group of the lead), lead first. */
export function selectedArmies(slots: StackSlot[]): number[] {
  return slots.filter(sl => sl.selected).map(sl => sl.army);
}

/** PPC FUN_10055c64: every record of the selected group gets unit flag 0x200 (visited). */
export function markVisited(s: GameState, armies: number[]): void {
  for (const i of armies) if (s.armies[i]) s.armies[i]!.visited = true;
}

/** PPC FUN_100559ac (Next Group; main.c SelectNextArmy): player p's next stack by Manhattan
 *  distance from players[p].nextRef (0 -> 9000, so the stack standing there comes last); pass 1
 *  the unvisited records (0x200), pass 2 the visited ones (the caller clears the flags then).
 *  Only records left to Defend (status bit 1 clear) or skipped this turn (0x40, Leave Group) are
 *  passed over, plus off-map / empty ones; MP play no part (PPC_0002.c:13625). Scanned from the
 *  last record down, the first strictly nearer wins. -1 when none. (main.c's turn-1 "strongest,
 *  leftmost" rule and its MP test are the remake's own and are not ported.) */
export function nextGroupLead(s: GameState, w: World, p: number): number {
  return nextGroupPick(s, w, p).idx;
}

function nextGroupPick(s: GameState, w: World, p: number): { idx: number; fromVisited: boolean } {
  void w;
  const ref = s.players[p]!.nextRef;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  let bestNew = -1, bestOld = -1, bestNewDist = 10000, bestOldDist = 10000;
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.x < 0 || a.types[0] === EMPTY) continue;
    if (a.defending || (a.fortify & 0x40)) continue;
    let dist = Math.abs(a.x - ref.x) + Math.abs(a.y - ref.y);
    if (dist === 0) dist = 9000;
    if (!a.visited) { if (dist < bestNewDist) { bestNewDist = dist; bestNew = i; } }
    else if (dist < bestOldDist) { bestOldDist = dist; bestOld = i; }
  }
  if (bestNew >= 0) return { idx: bestNew, fromVisited: false };
  return { idx: bestOld, fromVisited: bestOld >= 0 };
}

/** Next Group as a command (FUN_10055f30): picks the stack; from pass 2 it clears the visited flag
 *  of p's records only (PPC_0002.c:13648-13655); the reference moves to it; then FUN_10055c64
 *  selects the picked record's group (its record and every record on the tile with its nonzero
 *  tag), all marked visited, led by the one with the highest fight order (from the last record
 *  down, strictly higher). Returns the selected records (lead first), or [] when none is left. */
export function selectNextGroup(s: GameState, w: World, p: number): number[] {
  const { idx, fromVisited } = nextGroupPick(s, w, p);
  if (idx < 0) return [];
  if (fromVisited) for (const a of s.armies) if (a.owner === p) a.visited = false;
  const pick = s.armies[idx]!;
  s.players[p]!.nextRef = { x: pick.x, y: pick.y };
  return selectGroupOf(s, w, p, idx);
}

/** PPC FUN_10055c64: the group of record `idx` (its record and every record of side p on its
 *  tile with its nonzero tag), all marked visited, led by the one with the highest fight order
 *  (from the last record down, strictly higher). Returns the selected records, lead first. */
export function selectGroupOf(s: GameState, w: World, p: number, idx: number): number[] {
  const pick = s.armies[idx]!;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  let lead = idx, best = -1;
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.types[0] === EMPTY || a.x !== pick.x || a.y !== pick.y || a.owner !== p) continue;
    if (!(i === idx || (pick.group !== 0 && a.group === pick.group))) continue;
    const fo = fightOrderOf(s, s.current, a.types[0]!);
    if (best < fo) { best = fo; lead = i; }
  }
  const sel = selectedArmies(buildStack(s, w, lead));
  markVisited(s, sel);
  return sel;
}

/** PPC FUN_10056534 (PPC_0002.c:14060): does side p still have a record Next Group could pick?
 *  Any of its records on the map (x >= 0) whose status bit 1 is set (not left to Defend) and
 *  whose skip bit 0x40 (Leave Group) is clear; visited or not, MP play no part. The control
 *  window's Next and Leave Group buttons are dim without one (FUN_1003d734). Pure. */
export function movableArmyRemains(s: GameState, p: number): boolean {
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.x < 0 || a.types[0] === EMPTY) continue;
    if (!a.defending && !(a.fortify & 0x40)) return true;
  }
  return false;
}

/** The record has a destination (the original's unit +0x12/+0x14 both >= 0; FUN_1003d734 lights
 *  the cancel-path button 'dele' on it). */
export const hasDestination = (a: Army): boolean => a.dest.x >= 0 && a.dest.y >= 0;

/** Steps of the record's stored path remain (FUN_1003d734 lights 'move' while the path's step
 *  index is below its length): orders pending toward a destination it is not standing on. */
export const pathStepsRemain = (a: Army): boolean => a.orders !== 0 && hasDestination(a) && (a.x !== a.dest.x || a.y !== a.dest.y);
