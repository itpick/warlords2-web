// The battle (PPC 1.0.7 FUN_100ac0cc both sides and their values, FUN_100abd8c terrain class,
// FUN_1002d654 the rounds; Task 5 adds FUN_1002e7d4 the aftermath and FUN_1002f194 the medal),
// transliterated from the C remake's battle block (main.c BattleTerrainClass .. BattleRounds,
// reviewed against PPC 1.0.7: $DEC/docs/2026-10-03-review-turnflow-combat.md part B). The
// attackers stand on their own tile: the original fights before the advance (FUN_1002d3ac).
import type { World } from '../data/world';
import { HERO, S } from '../data/units';
import { MAP_W, T, scnMaxBonus, scnTutorial } from '../data/scenario';
import type { GameState, Point } from './state';
import { MAX_ARMIES } from './state';
import type { MedalAward } from './commands';
import { EMPTY, NEUTRAL, cityAt, clearBlessed, recalcArmyStrength, removeArmy } from './armies';
import { addHistoryLine } from './history';
import { TRIUMPH_ARMY, TRIUMPH_HERO, TRIUMPH_NAVY, TRIUMPH_STANDARD, TRIUMPH_UNNATURAL, noteTriumph } from './triumphs';
import { dice } from './rng';
import { terrainAt } from './terrain';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_NONE } from './heroes';
import { ARMY_EMBARKED_BIT, unitFlies, unitNaval } from './move';
import { MAP_H } from '../data/scenario';

export type BattleUnit = { rec: number; slot: number; type: number; str: number; order: number; value: number; hp: number; embarked: boolean };
export interface Battle {
  attacker: number; at: Point; city: number; anchor: Point; terr: number; cls: number; tileOwner: number;
  firstDef: number; defOwner: number; att: BattleUnit[]; def: BattleUnit[]; kills: { side: 0 | 1; type: number }[];
}
export const BATTLE_ATT_MAX = 8, BATTLE_DEF_MAX = 64;
/** The leadership table at data+0xb198 (TOC-0x1270), by the best hero's strength. */
const LEAD = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];

/** A unit-table stat as the signed little-endian short (main.c UnitStatLE). */
const stat = (w: World, t: number, k: number): number => w.units[t]?.stats[k] ?? 0;

/** main.c GetHeroItemBonus: the items record `rec` carries (gs+0xD12 records with status 3):
 *  type 1 battle, 2 command, 7 gold, 5 flying, 6 movement, 8 (a Standard) +1 command. */
export function heroItemBonus(s: GameState, rec: number): { battle: number; command: number; gold: number; flying: boolean; movement: boolean } {
  const out = { battle: 0, command: 0, gold: 0, flying: false, movement: false };
  for (const it of s.items) {
    if (it.status !== ITEM_ST_CARRIED || it.carrier !== rec) continue;
    switch (it.type) {
      case 1: out.battle += it.value; break;
      case 2: out.command += it.value; break;
      case 7: out.gold += it.value; break;
      case 5: out.flying = true; break;
      case 6: out.movement = true; break;
      case 8: out.command += 1; break;          // 68k FUN_000027de: a flat +1 command
    }
  }
  return out;
}

/** FUN_100abd8c (68k FUN_00001592): the tower bit (map byte 1 & 0x20) -> 0; forest -> 2; hills,
 *  mountains -> 3; city, ruin -> 0; anything else -> 1. */
export function terrainClass(s: GameState, w: World, x: number, y: number): { terr: number; tower: boolean; cls: number } {
  const terr = terrainAt(s, w, x, y), tower = (s.tileFlags[y * MAP_W + x]! & 0x20) !== 0;
  if (tower) return { terr, tower, cls: 0 };
  switch (terr) {
    case T.FOREST: return { terr, tower, cls: 2 };
    case T.HILLS: case T.MOUNTAINS: return { terr, tower, cls: 3 };
    case T.CITY: case T.RUIN: return { terr, tower, cls: 0 };
    default: return { terr, tower, cls: 1 };
  }
}

/** main.c BattleAddRecord: the units of record `rec` with strength > 0; a unit is embarked when its
 *  record carries the status bit 0x1000 (+0x2C 0x10) and it is not a ship. */
function addRecordUnits(s: GameState, w: World, side: BattleUnit[], max: number, rec: number): void {
  const a = s.armies[rec]!;
  for (let k = 0; k < 4 && side.length < max; k++) {
    const t = a.types[k]!;
    if (t === EMPTY || a.strength[k] === 0) continue;
    side.push({ rec, slot: k, type: t, str: a.strength[k]!, order: 0, value: 0, hp: 1,
      embarked: (a.status & ARMY_EMBARKED_BIT) !== 0 && !unitNaval(w, t) });
  }
}

/** FUN_100ac0cc's sides (main.c BattleGather): the lead's group on its own tile against every
 *  foreign record on the target, or in the whole foreign city whose 2x2 holds the target. */
export function gatherBattle(s: GameState, w: World, lead: number, to: Point): Battle {
  const L = s.armies[lead]!, me = L.owner;
  const ci = cityAt(s, to.x, to.y);
  const city = ci >= 0 && s.cities[ci]!.owner !== me ? ci : -1;
  const anchor = city >= 0 ? { x: s.cities[city]!.x, y: s.cities[city]!.y } : { x: to.x, y: to.y };
  const tc = terrainClass(s, w, to.x, to.y);
  const b: Battle = {
    attacker: me, at: { x: to.x, y: to.y }, city, anchor, terr: tc.terr, cls: tc.cls,
    tileOwner: s.tileFlags[to.y * MAP_W + to.x]! & 0x0f, firstDef: -1, defOwner: NEUTRAL, att: [], def: [], kills: [],
  };
  const n = Math.min(s.armies.length, MAX_ARMIES);
  const inZone = (x: number, y: number) => (x === to.x && y === to.y) ||
    (city >= 0 && x >= anchor.x && x <= anchor.x + 1 && y >= anchor.y && y <= anchor.y + 1);
  addRecordUnits(s, w, b.att, BATTLE_ATT_MAX, lead);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (i === lead || a.owner !== me || a.x !== L.x || a.y !== L.y) continue;
    if (L.group === 0 || a.group !== L.group) continue;   // FUN_10055c64: the selected group only
    addRecordUnits(s, w, b.att, BATTLE_ATT_MAX, i);
  }
  for (let i = n - 1; i >= 0; i--) {                       // the original walks the table from the end
    const a = s.armies[i]!;
    if (a.owner !== me && inZone(a.x, a.y)) addRecordUnits(s, w, b.def, BATTLE_DEF_MAX, i);
  }
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner === me || a.types[0] === EMPTY || !inZone(a.x, a.y)) continue;
    b.firstDef = i;
    break;
  }
  if (b.firstDef >= 0) b.defOwner = s.armies[b.firstDef]!.owner;
  else if (city >= 0) { const o = s.cities[city]!.owner; b.defOwner = o >= 0 && o < 8 ? o : NEUTRAL; }
  return b;
}

/** main.c BattleOrderSide: fight order from gs+0x60C row `table`; on water, shore or mountains a
 *  side with a hero sends its first non-embarked flyer last (+80); a stable sort, lower first. */
function orderSide(s: GameState, w: World, side: BattleUnit[], table: number, waterish: boolean): void {
  let hero = false;
  for (const u of side) {
    u.order = u.type < 29 ? s.fightOrder[table * 29 + u.type] ?? 0 : 0;
    if (u.type === HERO) hero = true;
  }
  if (waterish && hero) {
    const f = side.find(u => !u.embarked && unitFlies(w, u.type));
    if (f) f.order += 80;
  }
  for (let i = 1; i < side.length; i++)
    for (let j = i; j > 0 && side[j]!.order < side[j - 1]!.order; j--) {
      const t = side[j]!; side[j] = side[j - 1]!; side[j - 1] = t;
    }
}

type SideSum = { heroStr: number; cmd: number; stack: number; pen: number; sp: boolean[] };
function sideSum(s: GameState, w: World, side: BattleUnit[], cls: number): SideSum {
  const r: SideSum = { heroStr: 0, cmd: 0, stack: 0, pen: 0, sp: [false, false, false, false, false] };
  for (const u of side) {
    const sp = stat(w, u.type, S.SPECIAL), st = stat(w, u.type, S.STACK + cls), pen = stat(w, u.type, S.PENALTY);
    if (u.type === HERO) {
      const ib = heroItemBonus(s, u.rec);
      const hs = Math.min(9, u.str + ib.battle);
      if (hs > r.heroStr) r.heroStr = hs;
      r.cmd += ib.command;
    }
    if (sp >= 1 && sp <= 4) r.sp[sp] = true;
    if (pen !== 0 && pen < r.pen) r.pen = pen;
    if (st !== 0 && st > r.stack) r.stack = st;
  }
  return r;
}

/** FUN_100ac0cc (main.c BattleValues): the fight order of both sides and every unit's value. */
export function battleValues(s: GameState, w: World, b: Battle): void {
  const attTable = b.attacker >= 0 && b.attacker < 8 ? b.attacker : 8;
  const defTable = b.tileOwner < 8 ? b.tileOwner : 8;
  const waterish = b.terr === T.WATER || b.terr === T.SHORE || b.terr === T.MOUNTAINS;
  orderSide(s, w, b.att, attTable, waterish);
  orderSide(s, w, b.def, defTable, waterish);
  const A = sideSum(s, w, b.att, b.cls), D = sideSum(s, w, b.def, b.cls);
  const attLead = LEAD[A.heroStr]! + A.cmd, defLead = LEAD[D.heroStr]! + D.cmd;
  let site = 0;
  if (!A.sp[1] && (b.cls === 0 || D.sp[4])) {
    const t = b.city >= 0 ? b.anchor : b.at;
    const tower = (s.tileFlags[t.y * MAP_W + t.x]! & 0x20) !== 0;
    site = D.sp[4] ? 1 : 0;
    if (tower) site = 1;
    else if (b.terr === T.RUIN) site = 2;
    else if (b.terr === T.CITY) {
      const ci = b.city >= 0 ? b.city : cityAt(s, b.at.x, b.at.y);
      site = ci >= 0 ? s.cities[ci]!.defence : 0;
    }
    if (b.tileOwner === NEUTRAL) site >>= 1;
  }
  const max = scnMaxBonus(w.scenario.scn);
  let attBonus = (D.sp[2] ? 0 : attLead) + (D.sp[3] ? 0 : A.stack) + (A.sp[4] && !D.sp[1] ? 1 : 0);
  if (attBonus > max) attBonus = max;
  attBonus += D.pen;
  let defBonus = (A.sp[2] ? 0 : defLead) + (A.sp[3] ? 0 : D.stack) + site;
  if (defBonus > max) defBonus = max;
  defBonus += A.pen;
  const water = b.terr === T.WATER || b.terr === T.SHORE;
  const value = (u: BattleUnit, bonus: number) => {
    if (u.embarked && water) { u.value = 4; return; }      // PPC_0004.c:12838-12890
    let v = u.str + bonus + stat(w, u.type, S.SITE + b.cls);
    if (u.type === HERO) v += heroItemBonus(s, u.rec).battle;
    u.value = Math.min(v, 15);
  };
  for (const u of b.att) value(u, attBonus);
  for (const u of b.def) value(u, defBonus);
}

/** The type a dead unit is shown as: its own. A female hero is the knight (0x1C) as a male one
 *  (PPC FUN_10033280 / FUN_10004400 never use 0x1D, the side's Standard, for a hero); a record
 *  from an older save still carrying 0x1D shows the knight too. */
export function shownType(_s: GameState, u: BattleUnit): number {
  return u.type;
}

/** FUN_1002d654 (main.c BattleRounds): true when the attacker won. Kills go to b.kills in order. */
export function battleRounds(s: GameState, w: World, b: Battle): boolean {
  if (b.att.length === 0 || b.def.length === 0) return true;          // PPC_0001.c:22785-22788
  const N = s.options.intenseCombat ? 24 : 20;
  const spare = scnTutorial(w.scenario.scn) && b.tileOwner === NEUTRAL &&
    b.attacker >= 0 && b.attacker < 8 && s.players[b.attacker]!.human;
  let ai = 0, di = 0;
  for (;;) {
    const a = b.att[ai]!, d = b.def[di]!;
    const av = Math.max(1, a.value), dv = Math.max(1, d.value);
    let cnt = 0, died = false;
    while (!died) {
      let rd = dice(s, 1, N, 0), ra = dice(s, 1, N, 0);   // the defender's die first (B-2)
      if (cnt > 10000) { rd = 0; ra = 100; }             // the emergency: the attacker takes the hit
      const defFail = dv < rd, attFail = av < ra;
      if (defFail !== attFail) {
        if (defFail) {
          if (--d.hp < 0) { b.kills.push({ side: 0, type: shownType(s, d) }); di++; died = true; }
        } else if (!(spare && a.type === HERO)) {
          if (--a.hp < 0) { b.kills.push({ side: 1, type: shownType(s, a) }); ai++; died = true; }
        }
      }
      cnt = cnt === 32767 ? -32768 : cnt + 1;            // the original's 16-bit counter (B-6)
    }
    if (di >= b.def.length || ai >= b.att.length) return di >= b.def.length;
  }
}

/** FUN_1002e5c0 (B-10): the hero's items drop at the BATTLE tile (terrain 2 sinks them). The
 *  history line, the name slot and the hero instance are milestone 5. */
function heroFell(s: GameState, w: World, rec: number, x: number, y: number): void {
  const a = s.armies[rec]!;
  const water = x >= 0 && x < MAP_W && y >= 0 && y < MAP_H && terrainAt(s, w, x, y) === 2;
  for (const id of a.items) {
    const it = id > 0 ? s.items[id - 1] : undefined;
    if (!it) continue;
    it.carrier = -1;
    if (water) { it.status = ITEM_ST_NONE; it.x = -1; it.y = -1; }
    else { it.status = ITEM_ST_GROUND; it.x = x; it.y = y; }
  }
  a.items = [0, 0, 0, 0];
}

/** A dead slot: type empty, and the stats that travelled with it cleared. */
function clearSlot(a: GameState['armies'][number], k: number): void {
  a.types[k] = EMPTY; a.strength[k] = 0; a.baseMove[k] = 0; a.upkeep[k] = 0; a.xp[k] = 0; a.medals[k] = 0;
  clearBlessed(a, k);
}

/** FUN_1003357c: +n experience, capped at 60, and only while the slot is still a hero. No level-up. */
function addHeroXp(a: GameState['armies'][number], k: number, n: number): void {
  if (a.types[k] !== HERO) return;
  a.xp[k] = Math.min(60, a.xp[k]! + n);
}

/** Live slots slide down to the front of the record; medals, xp and the rest follow them. */
function compact(s: GameState, b: Battle, rec: number): void {
  const a = s.armies[rec];
  if (!a) return;
  const live = [0, 1, 2, 3].filter(k => a.types[k] !== EMPTY);
  if (live.length === 4 || (live.length > 0 && live.every((k, i) => k === i))) return;
  const slotOf = (u: BattleUnit) => u.rec === rec ? live.indexOf(u.slot) : -1;
  for (const u of [...b.att, ...b.def]) {
    const k = slotOf(u);
    if (k >= 0) u.slot = k;
  }
  const take = (arr: number[], empty: number): number[] => {
    const out = live.map(k => arr[k]!);
    while (out.length < 4) out.push(empty);
    return out;
  };
  a.types = take(a.types, EMPTY);
  a.strength = take(a.strength, 0);
  a.baseMove = take(a.baseMove, 0);
  a.upkeep = take(a.upkeep, 0);
  a.xp = take(a.xp, 0);
  a.medals = take(a.medals, 0);
  if (a.blessed) a.blessed = live.reduce((m, k, i) => m | (((a.blessed! >> (k * 4)) & 0xf) << (i * 4)), 0);
  recalcArmyStrength(a);
}

/** FUN_1002dd8c: every dead unit by its kind (and again as navy when it was embarked); the
 *  Standards the losing side's heroes carried. */
function noteBattleTriumphs(s: GameState, w: World, b: Battle): void {
  const won = b.def.every(u => u.hp < 0);
  for (const [list, side, other] of [[b.att, b.attacker, b.defOwner], [b.def, b.defOwner, b.attacker]] as const) {
    for (const u of list) {
      if (u.hp >= 0) continue;
      noteTriumph(s, side, other, u.type === HERO ? TRIUMPH_HERO : stat(w, u.type, S.ALLY) !== 0 ? TRIUMPH_UNNATURAL : TRIUMPH_ARMY);
      if (u.embarked) noteTriumph(s, side, other, TRIUMPH_NAVY);
    }
  }
  const [lost, loser, winner] = won ? [b.def, b.defOwner, b.attacker] : [b.att, b.attacker, b.defOwner];
  for (const u of lost) {
    if (u.type !== HERO) continue;
    for (const id of s.armies[u.rec]?.items ?? []) if (id > 0 && id <= 8) noteTriumph(s, loser, winner, TRIUMPH_STANDARD);
  }
}

/** FUN_1002e7d4's unit half: the dead are cleared, the heroes gain experience, empty records go.
 *  Returns the mover indices after the removals. */
export function applyBattle(s: GameState, w: World, b: Battle, movers: number[]): number[] {
  for (let i = 0; i < b.att.length && i < 8; i++) s.lastAttTypes[i] = b.att[i]!.type;   // the tail stays
  const cityBattle = b.city >= 0 || b.terr === 10;
  // FUN_1002e7d4's history lines (FUN_10038c60): a great battle won at a city (more than 7 units
  // in all, more than 3 defenders) is the attacker's kind 5, under the attacking stack's hero
  // (a -1, the hero's name; main.c's reading of the hero pointer) or the side (a = the side, its
  // name); every hero that falls is its side's kind 1 (a = the city at the battle tile or -1)
  const at = cityAt(s, b.at.x, b.at.y);
  const won = b.def.every(u => u.hp < 0);
  if (at >= 0 && won && b.att.length + b.def.length > 7 && b.def.length > 3) {
    const hero = b.att.find(u => u.type === HERO);
    if (hero) addHistoryLine(s, b.attacker, 5, -1, at, s.armies[hero.rec]?.name ?? '');
    else addHistoryLine(s, b.attacker, 5, b.attacker, at, s.players[b.attacker]?.name ?? '');
  }
  for (let i = 0; i < b.att.length + b.def.length; i++) {
    const u = i < b.att.length ? b.att[i]! : b.def[i - b.att.length]!;
    if (u.hp < 0 && u.type === HERO) addHistoryLine(s, i < b.att.length ? b.attacker : b.defOwner, 1, at, 0, s.armies[u.rec]?.name ?? '');
  }
  noteBattleTriumphs(s, w, b);
  const touched = new Set<number>();
  for (let i = 0; i < b.att.length + b.def.length; i++) {
    const u = i < b.att.length ? b.att[i]! : b.def[i - b.att.length]!;
    touched.add(u.rec);
    const a = s.armies[u.rec];
    if (!a) continue;
    if (u.hp < 0) {
      if (u.type === HERO) heroFell(s, w, u.rec, b.at.x, b.at.y);   // items at the BATTLE tile
      clearSlot(a, u.slot);
    } else if (u.type === HERO) {
      const di = i - b.att.length;
      if (i < b.att.length) addHeroXp(a, u.slot, cityBattle ? 2 : 1);
      else if (di < 8 && s.lastAttTypes[di] === HERO) addHeroXp(a, u.slot, 1);   // the index bug
    }
  }
  for (const rec of touched) compact(s, b, rec);          // live slots slide down; medals follow
  const gone = [...touched].filter(i => s.armies[i] && s.armies[i]!.types.every(t => t === EMPTY));
  gone.sort((a, c) => c - a);                             // highest index first
  for (const i of gone) {
    // a.items is already 0, so removeArmy does not drop the same items again on the old tile
    removeArmy(s, w, i);
    movers = movers.filter(m => m !== i).map(m => m > i ? m - 1 : m);
    // the battle's units follow the slide too (the medal and the shown sprites read them after)
    for (const u of [...b.att, ...b.def]) { if (u.rec === i) u.rec = -1; else if (u.rec > i) u.rec--; }
  }
  return movers;
}

/** FUN_1002f194. Only after a win, before the Victory lines. A human's window lines are rolled
 *  here; the window itself is Task 9. */
export function awardMedal(s: GameState, w: World, b: Battle, human: boolean): MedalAward | null {
  const cand = b.att.filter(u => u.hp >= 0 && u.type !== HERO && stat(w, u.type, S.ALLY) === 0);
  if (b.att.some(u => u.hp >= 0 && u.embarked)) return null;          // no roll
  const worthy = (b.att.length >= 2 && b.def.length >= 2) ||
    (s.turn < 20 && b.def.length > 0 && b.def[0]!.value > 3);
  if (!worthy || cand.length === 0) return null;                      // the turn-3 Myre fight rolls nothing
  const roll = dice(s, 1, 100, 0);
  const side = b.attacker;
  let count = 0;
  if (side >= 0 && side < 8) {
    for (const a of s.armies) {
      if (a.owner !== side) continue;
      for (let k = 0; k < 4; k++) {
        const t = a.types[k]!;
        if (t === EMPTY || t === HERO || stat(w, t, S.ALLY) !== 0) continue;
        if (a.medals[k]! > 0) count++;
      }
    }
  }
  const thr = Math.max(12, 40 - 5 * count);
  if (roll >= thr || !b.att.some(u => u.type === HERO)) return null;   // the hero test only after a passing roll
  const pick = dice(s, 1, cand.length, -1);
  const u = cand[pick]!;
  const a = s.armies[u.rec];
  if (!a || a.types[u.slot] === EMPTY) return null;
  if (a.medals[u.slot]! >= 4) return null;                             // the pick was rolled; no window dice
  const oldStr = a.strength[u.slot]!;
  a.medals[u.slot]!++;
  let moveUp = false, newStr = oldStr;
  if (oldStr > 14) { a.baseMove[u.slot]!++; moveUp = true; }
  else { newStr = Math.min(oldStr + 1, 9); a.strength[u.slot] = newStr; }
  recalcArmyStrength(a);
  const medals = a.medals[u.slot]!;
  const lines: MedalAward['lines'] = human
    ? [773 + dice(s, 1, 7, -1), 780, 781 + dice(s, 1, 4, -1), 785 + medals - 1, 789, 791]
    : [0, 0, 0, 0, 0, 0];
  return { type: u.type, medals, oldStr, newStr, moveUp, lines };
}
