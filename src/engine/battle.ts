// The battle (PPC 1.0.7 FUN_100ac0cc both sides and their values, FUN_100abd8c terrain class,
// FUN_1002d654 the rounds; Task 5 adds FUN_1002e7d4 the aftermath and FUN_1002f194 the medal),
// transliterated from the C remake's battle block (main.c BattleTerrainClass .. BattleRounds,
// reviewed against PPC 1.0.7: $DEC/docs/2026-10-03-review-turnflow-combat.md part B). The
// attackers stand on their own tile: the original fights before the advance (FUN_1002d3ac).
import type { World } from '../data/world';
import { HERO, S } from '../data/units';
import { MAP_W, T, scnMaxBonus, scnTutorial } from '../data/scenario';
import type { GameState, Point } from './state';
import { EMPTY, NEUTRAL, cityAt } from './armies';
import { dice } from './rng';
import { terrainAt } from './terrain';
import { ITEM_ST_CARRIED } from './heroes';
import { ARMY_EMBARKED_BIT, unitFlies, unitNaval } from './move';

export type BattleUnit = { rec: number; slot: number; type: number; str: number; order: number; value: number; hp: number; embarked: boolean };
export interface Battle {
  attacker: number; at: Point; city: number; anchor: Point; terr: number; cls: number; tileOwner: number;
  firstDef: number; defOwner: number; att: BattleUnit[]; def: BattleUnit[]; kills: { side: 0 | 1; type: number }[];
}
export const BATTLE_ATT_MAX = 8, BATTLE_DEF_MAX = 64;
/** The leadership table at data+0xb198 (TOC-0x1270), by the best hero's strength. */
const LEAD = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];
const FEMALE_HERO = 0x1d;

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
  const n = Math.min(s.armies.length, 100);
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

/** The type a dead unit is shown as: a female hero is sprite 0x1D. */
function shownType(s: GameState, u: BattleUnit): number {
  return u.type === HERO && s.armies[u.rec]?.sprite === FEMALE_HERO ? FEMALE_HERO : u.type;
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
