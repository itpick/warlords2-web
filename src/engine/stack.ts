// Stacks: the record a click selects, the stack's slots and groups, and Next Group
// (main.c StackLeadAt, BuildStackArrays, StackCheckStates, SelectNextArmy).
import type { World } from '../data/world';
import { HERO } from '../data/units';
import type { GameState } from './state';
import { EMPTY } from './armies';

export const MAX_STACK = 8;          // main.c MAX_STACK

export type StackSlot = { army: number; group: number; selected: boolean };

/** gs+0x60C + p*0x1D: player p's fight order of unit type t (row 8 for neutrals, PPC 0xF -> 8). */
function fightOrderOf(s: GameState, p: number, t: number): number {
  const row = p === 0x0f ? 8 : p;
  return s.fightOrder[row * 29 + (t % 29)] ?? 0;
}

/** main.c StackLeadAt (PPC FUN_10021524 / FUN_10021a3c): the record a click on (x,y) selects
 *  for player p: the highest group tag (+0x11, not modelled: 0) * 1000 + fight order, + 50 for
 *  a hero; the first record wins a tie. -1 when p has no record there. */
export function stackLeadAt(s: GameState, w: World, x: number, y: number, p: number): number {
  void w;
  const n = Math.min(s.armies.length, 100);
  let best = -1, bestKey = -1;
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.types[0] === EMPTY || a.owner !== p) continue;
    if (a.x !== x || a.y !== y) continue;
    const key = fightOrderOf(s, p, a.types[0]!) + (a.types[0] === HERO ? 50 : 0);
    if (key > bestKey) { bestKey = key; best = i; }
  }
  return best;
}

/** main.c BuildStackArrays (68k CODE_123 FUN_00000788 + FUN_000008de): the lead first (group 0,
 *  selected), then the owner's other records on the tile in record order, each its own group (the
 *  group tag +0x11 is not modelled, so none joins the lead); insertion-sorted by group, then fight
 *  order descending with the hero +50; groups renumbered 0, 1, 2, ... At most 8 slots. */
export function buildStack(s: GameState, w: World, lead: number): StackSlot[] {
  void w;
  const L = s.armies[lead];
  if (!L || lead < 0) return [];
  const slots: StackSlot[] = [{ army: lead, group: 0, selected: true }];
  const n = Math.min(s.armies.length, 100);
  for (let ai = 0; ai < n && slots.length < MAX_STACK; ai++) {
    if (ai === lead) continue;
    const a = s.armies[ai]!;
    if (a.x === L.x && a.y === L.y && a.owner === L.owner)
      slots.push({ army: ai, group: slots.length, selected: false });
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

/** main.c SelectNextArmy / PPC FUN_100559ac (Next Group): player p's next stack by Manhattan
 *  distance from players[p].nextRef (0 -> 9000, so the stack standing there comes last); pass 1
 *  the unvisited records, pass 2 the visited ones (the caller clears the flags then). Spent,
 *  fortified, off-map and empty records are skipped; scanned from the last record down, the
 *  first strictly nearer wins. -1 when none. (main.c's turn-1 "strongest, leftmost" rule is the
 *  remake's own, not FUN_100559ac's, and is not ported.) */
export function nextGroupLead(s: GameState, w: World, p: number): number {
  return nextGroupPick(s, w, p).idx;
}

function nextGroupPick(s: GameState, w: World, p: number): { idx: number; fromVisited: boolean } {
  void w;
  const ref = s.players[p]!.nextRef;
  const n = Math.min(s.armies.length, 100);
  let bestNew = -1, bestOld = -1, bestNewDist = 10000, bestOldDist = 10000;
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.x < 0 || a.types[0] === EMPTY) continue;
    if (a.mp <= 0 || a.fortify !== 0) continue;
    let dist = Math.abs(a.x - ref.x) + Math.abs(a.y - ref.y);
    if (dist === 0) dist = 9000;
    if (!a.visited) { if (dist < bestNewDist) { bestNewDist = dist; bestNew = i; } }
    else if (dist < bestOldDist) { bestOldDist = dist; bestOld = i; }
  }
  if (bestNew >= 0) return { idx: bestNew, fromVisited: false };
  return { idx: bestOld, fromVisited: bestOld >= 0 };
}

/** Next Group as a command: picks the stack, clears every visited flag when it came from pass 2,
 *  moves the reference to it, selects its lead's group (marking it visited). Returns the selected
 *  records (lead first), or [] when nothing is left to select. */
export function selectNextGroup(s: GameState, w: World, p: number): number[] {
  const { idx, fromVisited } = nextGroupPick(s, w, p);
  if (idx < 0) return [];
  if (fromVisited) for (const a of s.armies.slice(0, 100)) a.visited = false;   // everyone seen: start over
  const lead = s.armies[idx]!;
  s.players[p]!.nextRef = { x: lead.x, y: lead.y };
  const sel = selectedArmies(buildStack(s, w, idx));
  markVisited(s, sel);
  return sel;
}
