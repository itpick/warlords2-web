// The computer's battle sums (main.c AIBattleGather / AIWinEstimate, PPC FUN_1001eff8) and the
// stack flood the target picks read (main.c AIFloodForStack, PPC FUN_100448e4 -> FUN_10043e60
// with the flood flag). The estimate rolls: winSamples battles, each with the battle engine's
// own dice (FUN_1002d654), on copies of the sides; nothing in the game changes.
import type { World } from '../data/world';
import { MAP_H, MAP_W, T } from '../data/scenario';
import type { GameState } from './state';
import { MAX_ARMIES } from './state';
import { EMPTY, NEUTRAL, cityAt } from './armies';
import { battleRounds, battleValues, terrainClass, type Battle, type BattleUnit, BATTLE_ATT_MAX, BATTLE_DEF_MAX } from './battle';
import { ARMY_EMBARKED_BIT, PMODE_GROUND, buildFlagGrid, pathBuildStack, unitNaval } from './move';
import { aiFlood, aiCityReachCost } from './aiNb';
import { aiStackLead } from './ai';
import { terrainAt } from './terrain';

/** main.c BattleAddRecord: the record's units with strength > 0, up to `max` on the side. */
function addUnits(s: GameState, w: World, side: BattleUnit[], max: number, rec: number): void {
  const a = s.armies[rec]!;
  for (let k = 0; k < 4 && side.length < max; k++) {
    const t = a.types[k]!;
    if (t === EMPTY || a.strength[k] === 0) continue;
    side.push({ rec, slot: k, type: t, str: a.strength[k]!, order: 0, value: 0, hp: 1,
      embarked: (a.status & ARMY_EMBARKED_BIT) !== 0 && !unitNaval(w, t) });
  }
}

/** main.c AIBattleGather (FUN_1001eff8's sides): every record of the stack attacks; every record
 *  not the side's on (tx,ty), or in the foreign city whose 2x2 holds it, defends (scanned from the
 *  last record down). The defender's side is the first defending record's owner, else the
 *  city's, else neutral. */
export function aiBattleGather(s: GameState, w: World, p: number, recs: number[], tx: number, ty: number): Battle {
  const ci = cityAt(s, tx, ty);
  const city = ci >= 0 && s.cities[ci]!.owner !== p ? ci : -1;
  const anchor = city >= 0 ? { x: s.cities[city]!.x, y: s.cities[city]!.y } : { x: tx, y: ty };
  const tc = terrainClass(s, w, tx, ty);
  const b: Battle = {
    attacker: p, at: { x: tx, y: ty }, city, anchor, terr: tc.terr, cls: tc.cls,
    tileOwner: s.tileFlags[ty * MAP_W + tx]! & 0x0f, firstDef: -1, defOwner: NEUTRAL, att: [], def: [], kills: [],
  };
  for (const r of recs) if (s.armies[r]) addUnits(s, w, b.att, BATTLE_ATT_MAX, r);
  let defOwner = -1;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner === p || a.types[0] === EMPTY) continue;
    const inZone = (a.x === tx && a.y === ty) ||
      (city >= 0 && a.x >= anchor.x && a.x <= anchor.x + 1 && a.y >= anchor.y && a.y <= anchor.y + 1);
    if (!inZone) continue;
    if (defOwner < 0) defOwner = a.owner;
    addUnits(s, w, b.def, BATTLE_DEF_MAX, i);
  }
  if (defOwner < 0) defOwner = city >= 0 ? s.cities[city]!.owner : NEUTRAL;
  if (defOwner < 0 || defOwner > 7) defOwner = NEUTRAL;
  b.defOwner = defOwner;
  return b;
}

/** main.c AIWinEstimate (PPC FUN_1001eff8): the stack against everything on (tx,ty), valued once
 *  and fought winSamples times (at least 1) on fresh copies; the percentage won. An empty stack
 *  is 0 and rolls nothing; an empty defence wins every sample without a roll. */
export function aiWinEstimate(s: GameState, w: World, p: number, recs: number[], tx: number, ty: number): number {
  const b = s.ai[p]!;
  let N = b.winSamples;
  if (N < 1) N = 1;
  if (recs.length === 0) return 0;
  const base = aiBattleGather(s, w, p, recs, tx, ty);
  battleValues(s, w, base);
  let wins = 0;
  for (let i = 0; i < N; i++) {
    const sim: Battle = { ...base, att: base.att.map(u => ({ ...u })), def: base.def.map(u => ({ ...u })), kills: [] };
    if (battleRounds(s, w, sim)) wins++;
  }
  return Math.trunc((wins * 100) / N);
}

/** main.c AIFloodForStack (FUN_100448e4(radius, x, y, mode, flags)): the lead's path mode
 *  (PathBuildStack of the lead record), its flag grid, the penalty of a search from its tile to
 *  itself (FUN_10042ee4 with dist 0: 30 for ground, 20 on water / shore, 0 otherwise) and the
 *  flood from its tile within the Chebyshev radius. Empty stack: an unlabelled grid. */
export function aiFloodForStack(s: GameState, w: World, p: number, recs: number[], radius: number, from?: { x: number; y: number }): Int16Array {
  const lead = aiStackLead(s, p, recs);
  if (lead < 0) return new Int16Array(MAP_W * MAP_H).fill(-1);
  const m = pathBuildStack(s, w, [lead]);
  const g = buildFlagGrid(s, w, m);
  const a = s.armies[lead]!;
  // `from`: a flood from another tile with the stack's mode (FUN_1001f5e8 floods from the razed
  // city's corner, FUN_100448e4(15, cityX, cityY, mode, flags))
  const src = from ?? { x: a.x, y: a.y };
  let penalty = 0;
  if (m.mode === PMODE_GROUND) {
    const t = terrainAt(s, w, src.x, src.y);
    penalty = t === T.WATER || t === T.SHORE ? 20 : 30;
  }
  return aiFlood(s, w, g, m.mode, m.flags, m.owner, false, { x: src.x, y: src.y }, radius, penalty);
}

/** main.c AICityReachCost (FUN_10020d88) on a stack flood: the cheapest labelled tile of the ring
 *  round city ci's corner (cap 100). */
export function aiReach(s: GameState, flood: Int16Array, ci: number): { cost: number; ok: boolean } {
  const c = s.cities[ci]!;
  return aiCityReachCost(flood, c.x, c.y, MAP_W, MAP_H);
}

