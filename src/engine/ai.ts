// The computer side (main.c ExecuteAITurn, PPC FUN_1000c9c8 .. FUN_1000d808).
// So far: AIInitBlock, AIOrdSync, AIStep0 with AINeighbourEnsure, AIStepRoles
// (FUN_1001f9e4 complete, rolesPassCount included), the orphan-city claim,
// AITurnTotals,
// NotorietyOnStanceDrop, the ally-flag copy, the hero census, AIMayAllyHuman,
// the dry production scorers (AIChooseProduction, AICityGoodSlot,
// AIWeakestSlot, AICityProducing), AISetProduction, and the production
// switch (AIStepProduction's per-city loop only), and AIBuyFlyerSlot
// for roles 2 and 13 when cflags bit 1 is clear. AIPickTypeToBuy rolls
// a type and does not spend. AIPickCityForType is the longest-held weak
// own city that lacks the type. No dice. AIStepBuyProduction spends the
// price, fills the weakest slot, and sets that city's role to 5. No stack
// moves. The neighbour table (aiNb.ts) is built once per game at step 0.
// No feeder pass, no AIRolesNoNeutral. aiTurn does not set production, does not
// pick a type to buy, does not pick a city, and does not install one.
// AIStackAt gathers this side's records on a tile. It does not move them.
// AIGarrisonStrike is AIGarrisonSort's g (the table and the free
// adjustment). AIGarrisonSort is the pick order and min(g, fast picks).
// AIGarrisonList collects the city's own units. AIGarrisonHold is the
// pass-through and the performance skip. AIGarrisonThin disbands past
// index 24 and may set role 4. AIGroundPickup takes the ground items
// on a hero's own tile. AIHeroHandover hands carried items between
// the caller's indexes. AIGarrisonHeroes lists up to eight of this
// side's hero records in the city square, highest index first.
// None of them moves a record, and none is called from aiTurn.
// AINearestEnemy is the distance to another side's unit. Hidden Map
// keeps a unit only when this side has explored a tile of its 3x3.
// AINearestCity is the distance to a real city's corner. Owner -1 keeps
// every real city. Any other owner keeps a city only when its owner,
// mapped to 0x0F outside 0..7, matches. AICityAttackable is whether
// that city stays a target: neutral (and any owner outside 0..7) does,
// war does, and hostile or peace need flags bit 0. AISiteAt is the
// site record on a tile: sType at least 2, exact x, y, lowest index
// below 140, including a site past cityCount. AITempleRank counts
// kind-1 records strictly before an index, capped at 4, and -1 past
// the table. AIRuinValid is whether a hero may go for a site: the
// distance is strictly inside 2*turn+10, widened to +22 when the
// site is hard, then replaced by 2*turn when this side is passive.
// A turn below 2 counts as 1. Hidden Map uses the 3x3 explored rule.
// The corner must be terrain 11. Kind 1 ignores map bit 0x40; any
// other kind needs that bit clear. An invalid ruin order (type 3,
// and AIRuinValid false) clears that type on this side's records on
// the hero's tile: type 0, target bits 0-6, destination -1. Bit 7 of
// the target stays. A valid ruin is not cleared and is not sent.
// AIItemReachable is a ground item of status 1, explored, and either
// on this side's city or not blocked by another side's army bit.
// AIHeroPickItem is the nearest free ground item within 25, or 5
// when the hero is already ordered. Three carried items leave the
// distance unwritten. AIHeroChoose rolls the temple and ruin dice,
// then the city and item dice only when the hero is not held in a
// city whose unitCount byte is 4 or less. None of them moves a
// record, and none is called from aiTurn. AINearestCity is not AICityAt.
import type { World } from '../data/world';
import type { GameEvent } from './commands';
import { fogBit } from './fog';
import { dice } from './rng';
import type { AIBlock, AIFront, AIOrder, GameState } from './state';
import { aiDist } from './move';
import { terrainAt } from './terrain';
import { MAP_H, MAP_W } from '../data/scenario';
import { cityAt, recalcArmyStrength, removeArmy } from './armies';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_NONE } from './heroes';
import { citySlotStat } from './production';
import { aiNeutralNeighbours, aiNeighbourEnsure, aiNeighbours, AI_NB } from './aiNb';
import { HERO, S } from '../data/units';
import { playerIncome, playerUpkeep, techFlag } from './turnstart';

export const AI_CITIES = 140;

const zeros = (n: number) => Array<number>(n).fill(0);

function blankFront(): AIFront {
  return {
    active: 0, targetPlayer: -1, staging: -1, minMoves: 8, flags: 0,
    feeders: [-1, -1, -1, -1], stacks: [-1, -1, -1, -1],
    targets: [-1, -1, -1, -1, -1, -1],
    targetDist: [0, 0, 0, 0, 0, 0],
    targetNeigh: [0, 0, 0, 0, 0, 0],
    visited: [-1, -1, -1, -1, -1, -1],
  };
}

/** An uninited block. No dice. newGame and a pre-field save use eight of these. */
export function blankAIBlock(): AIBlock {
  return {
    inited: false,
    rolesPassCount: 0,
    ownCities: 0, enemyCities: 0, neutralCities: 0, enemyUnexplored: 0,
    pPersonality: 0, flags: 0, heroCount: 0, lastBoughtType: -1, releasedFlyers: -1, boughtCount: 0,
    biasA: 0, biasB: 0, biasC: 0, biasD: 0, winSamples: 10,
    releasedLand: 0, releasedOther: 0,
    pRaze: 0, pPillage: 0, pSack: 0, pMulCity: 0, pLv0: 0, pLv1: 0, pLv2: 0, pHuman: 0, pPoor: 0,
    allyHumans: 0, minSlotStr: 0, clsAcnt: 0, clsBcnt: 0, clsCcnt: 0,
    warlordRaze: 0, dominancePct: 0, questCity: -1, passive: 0, frontCount: 0,
    incomeAt: 0, upkeepAt: 0,
    role: zeros(AI_CITIES), turnsOwned: zeros(AI_CITIES), cflags: zeros(AI_CITIES),
    unitCount: zeros(AI_CITIES), poolCount: zeros(AI_CITIES),
    fronts: [blankFront(), blankFront(), blankFront(), blankFront()],
    battleMem: Array.from({ length: 6 }, () => zeros(8)),
  };
}

export function blankAIBlocks(): AIBlock[] {
  return Array.from({ length: 8 }, () => blankAIBlock());
}

/** 140 slots of 0x0F. The original-owner table before AIOrigEnsure has run. */
export function blankAIOrig(): number[] {
  return Array<number>(AI_CITIES).fill(0x0f);
}

/** main.c sAIAllyFlag after AIResetAll: eight zeros. No dice. */
export function blankAIAllyFlag(): number[] {
  return Array<number>(8).fill(0);
}

/** main.c ExecuteAITurn, the line before AIStep0: sAIAllyFlag[p] = allyHumans.
 *  Other sides stay. No dice. Not AIMayAllyHuman. */
export function copyAIAllyFlag(s: GameState, p: number): void {
  s.aiAllyFlag[p] = s.ai[p]!.allyHumans;
}

/** main.c AIOrigEnsure: for a save from before the zones (aiSetupZones, PPC FUN_1001db60, sets
 *  aiOrigValid at Begin Game), the owners once, on the first computer turn. No dice. */
export function ensureAIOrig(s: GameState, w: World): void {
  if (s.aiOrigValid) return;
  const out = blankAIOrig();
  const n = Math.min(s.cityCount, AI_CITIES);
  for (let ci = 0; ci < n; ci++) {
    const c = s.cities[ci];
    if (!c || c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
    if (c.owner >= 0 && c.owner < 8) out[ci] = c.owner;
  }
  s.aiOrig = out;
  s.aiOrigValid = true;
}

export function clearAIOrder(): AIOrder {
  return { type: 0, target: 0, front: 0, home: 0xff, group: 0, flags: 0, destX: -1, destY: -1 };
}

// main.c AIPersonality (FUN_10020640). Knight 0, Lord 1, Warlord 2.
function personality(s: GameState, b: AIBlock, level: number): void {
  if (level === 0) {
    b.pPersonality = 30; b.passive = 1;
    b.biasA = dice(s, 1, 4, 0); b.biasD = dice(s, 1, 4, 0); b.biasB = dice(s, 1, 4, 0);
    b.frontCount = 1; b.allyHumans = 0;
    b.lastBoughtType = -1; b.releasedFlyers = -1;
    b.pRaze = 0; b.pPillage = 0; b.pSack = 0; b.pMulCity = 0;
    b.pLv0 = 0; b.pLv1 = 0; b.pLv2 = 0; b.pHuman = 0; b.pPoor = 0;
    b.warlordRaze = 0; b.dominancePct = 80;
  } else if (level === 1) {
    b.pPersonality = 20; b.passive = 0;
    b.biasA = dice(s, 1, 4, 0); b.biasD = dice(s, 1, 4, 0); b.biasC = dice(s, 1, 8, 0);
    b.flags |= 1; b.allyHumans = 0; b.frontCount = 2;
    b.lastBoughtType = -1; b.releasedFlyers = -1;
    b.pRaze = 5; b.pPillage = 10; b.pSack = 20; b.pMulCity = 1;
    b.pLv0 = 5; b.pLv1 = 0; b.pLv2 = 0; b.pHuman = 0; b.pPoor = 0;
    b.warlordRaze = 0; b.dominancePct = 35;
  } else {
    b.pPersonality = 10; b.passive = 0;
    b.biasA = dice(s, 1, 10, 0);          // PPC bytes 0x100208b0: r4 still holds 10
    b.biasB = dice(s, 1, 8, 0); b.biasC = dice(s, 1, 6, 0);
    b.frontCount = 4; b.allyHumans = 1; b.flags |= 1;
    b.lastBoughtType = -1; b.releasedFlyers = -1;
    b.pRaze = 5; b.pPillage = 10; b.pSack = 20; b.pMulCity = 5;
    b.pLv0 = 50; b.pLv1 = 0; b.pLv2 = 0; b.pHuman = 0; b.pPoor = 50;
    b.warlordRaze = 1; b.dominancePct = 35;
  }
}

/** main.c AIInitBlock. Rolls. Call only when the block is not yet inited. */
export function initAIBlock(s: GameState, p: number): void {
  const b = blankAIBlock();
  const pl = s.players[p]!;
  const roleInit = s.options.quickStart ? 4 : 0;
  const cfInit = s.options.hiddenMap ? 1 : 0;
  b.role.fill(roleInit);
  b.cflags.fill(cfInit);
  // gs+0xD0 == 0 is a human: the AI plays that side as a Warlord.
  let level: number;
  if (pl.human) level = 2;
  else level = pl.level === 0 || pl.level === 1 ? pl.level : 2;
  personality(s, b, level);
  b.inited = true;
  s.ai[p] = b;
}

/** PPC FUN_1000c67c (Begin Game, FUN_1005a6ac, after the level words and the helmet die and
 *  before FUN_1003e13c; or FUN_1000c724(1) at step 0 when the blocks were never set up): every
 *  side's block is reset and given its personality (FUN_10020ae8 -> FUN_10020640), sides 7 down
 *  to 0, dead and human sides included (a human or Off side: Warlord / Knight as initAIBlock). */
export function aiInitAllBlocks(s: GameState): void {
  for (let p = 7; p >= 0; p--) initAIBlock(s, p);
}

/** main.c AIOrdSync: records that did not exist last time get a cleared order.
 *  Capped at 100 (the record table; 80c0b12 is rejected). Does not shrink. */
export function syncAIOrders(s: GameState): void {
  const n = Math.min(s.armies.length, 100);
  while (s.aiOrders.length < n) s.aiOrders.push(clearAIOrder());
}

const AI_FLAG_STAT = [16, 17, 18, 19, 13, 15];   // FUN_10025f98

/** main.c AITypeFlag: the stat's low byte as a signed char. k 0..5, else 0. */
export function aiTypeFlag(w: World, t: number, k: number): number {
  const stat = AI_FLAG_STAT[k];
  const u = w.units[t];
  if (!u || stat === undefined) return 0;
  return ((u.stats[stat]! & 0xff) << 24) >> 24;
}

/** main.c AIStep0 (FUN_1000c844 / FUN_1000c9c8) with AINeighbourEnsure
 *  (FUN_1000c7b4, the dispatcher's step-0 call). The self diplomacy byte loses
 *  bits 0-3. Own cities (sType < 2, terrain 10) rewrite roles 13 and 11, then
 *  the quick-start hidden-map roles, and clear cflags bit 2. No dice. */
export function realCity(s: GameState, w: World, ci: number): boolean {
  const c = s.cities[ci];
  return ci >= 0 && ci < s.cityCount && !!c && c.sType < 2 && terrainAt(s, w, c.x, c.y) === 10;
}

export function aiStep0(s: GameState, w: World, p: number): void {
  aiNeighbourEnsure(s, w);                     // FUN_1000c7b4
  const self = p * 8 + p;
  s.diplomacy[self] = s.diplomacy[self]! & 0xf0;
  const b = s.ai[p]!;
  // main.c AITurn: a turn below 2 is 1. The web's turn 1 is already 1.
  const turn = s.turn < 2 ? 1 : s.turn;
  const qh = s.options.quickStart && s.options.hiddenMap;
  const n = Math.min(s.cityCount, AI_CITIES);
  for (let ci = n - 1; ci >= 0; ci--) {
    const c = s.cities[ci]!;
    if (c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10 || c.owner !== p) continue;
    if (b.role[ci] === 13 || b.role[ci] === 11) b.role[ci] = turn < 5 ? 4 : 8;
    if (qh) {
      if (turn === 1) b.role[ci] = 13;
      else if (turn < 3) b.role[ci] = 11;
    }
    b.cflags[ci] = b.cflags[ci]! & ~4;
  }
}


/** main.c AIStepRoles (FUN_1001f9e4) complete. The flyer bit (FUN_1001f758),
 *  the hidden-map explored bit (FUN_1001f958), the city tally, role 8 to 11,
 *  role 1 to 3 or 5 by AINeutralNeighbours, and rolesPassCount++ when the side
 *  owns a city. No dice. */
export function aiStep7(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  const n = Math.min(s.cityCount, AI_CITIES);
  // FUN_1001f758: bit 1 is a slot type that flies. Other bits stay.
  for (let ci = n - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) continue;
    b.cflags[ci] = b.cflags[ci]! & ~2;
    const slots = s.cities[ci]!.slots;
    let fly = false;
    for (let i = 3; i >= 0; i--) {
      const t = slots[i]!;
      if (t >= 0 && aiTypeFlag(w, t, 0) !== 0) fly = true;
    }
    if (fly) b.cflags[ci] = b.cflags[ci]! | 2;
  }
  // FUN_1001f958: a city counts as explored once any tile of its 4x4 has been seen.
  if (s.options.hiddenMap) {
    for (let ci = n - 1; ci >= 0; ci--) {
      if ((b.cflags[ci]! & 1) === 0) continue;
      const c = s.cities[ci]!;
      let seen = false;
      for (let dx = -1; dx <= 2; dx++)
        for (let dy = -1; dy <= 2; dy++)
          if (fogBit(s.fogExplored, p, c.x + dx, c.y + dy)) seen = true;
      if (seen) b.cflags[ci] = b.cflags[ci]! & ~1;
    }
  }
  b.ownCities = 0;
  b.enemyCities = 0;
  b.neutralCities = 0;
  b.enemyUnexplored = 0;
  for (let ci = n - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) {
      b.role[ci] = 0;
      b.turnsOwned[ci] = 0;
      continue;
    }
    const c = s.cities[ci]!;
    if (c.owner === p) {
      b.ownCities++;
      b.turnsOwned[ci] = (b.turnsOwned[ci]! + 1) & 0xff;
      if (b.role[ci] === 0) b.role[ci] = 1;
    } else {
      if (b.cflags[ci]! & 1) b.enemyUnexplored++;
      b.role[ci] = 0;
      b.turnsOwned[ci] = 0;
      // AICityOwner maps an owner outside 0..7 to 0x0F, which is a neutral.
      if (c.owner < 0 || c.owner > 7) b.neutralCities++;
      else b.enemyCities++;
    }
  }
  if (b.ownCities !== 0) {
    for (let ci = n - 1; ci >= 0; ci--) {
      if (b.role[ci] === 8 && b.enemyUnexplored !== 0 && b.releasedOther < 5 && (b.cflags[ci]! & 2) !== 0)
        b.role[ci] = 11;
      // FUN_1001f9e4's role-1 line: AINeutralNeighbours finds one -> 3, else 5
      if (b.role[ci] === 1) b.role[ci] = aiNeutralNeighbours(s, w, p, ci).found > 0 ? 3 : 5;
    }
    b.rolesPassCount++;
  }
}


/** main.c AIClaimOrphanCity (FUN_10011590). One real city per call: the nearest
 *  to the home city, strictly inside 40, higher index on a tie, whose original
 *  owner is not a living side. No dice. Not AISetupZones. Diplomacy is not required. */
export function aiClaimOrphan(s: GameState, w: World, p: number): void {
  const h = s.players[p]!.home;
  const n = Math.min(s.cityCount, AI_CITIES);
  let homeCi = -1;
  for (let ci = 0; ci < n; ci++) {
    const c = s.cities[ci]!;
    if ((c.x === h.x || c.x === h.x - 1) && (c.y === h.y || c.y === h.y - 1)) { homeCi = ci; break; }
  }
  if (homeCi < 0) return;
  const hx = s.cities[homeCi]!.x, hy = s.cities[homeCi]!.y;
  let best = -1, bestD = 10000;
  for (let ci = n - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) continue;
    const o = s.aiOrigValid && ci < s.aiOrig.length ? s.aiOrig[ci]! : 0x0f;
    if (o === p) continue;
    const living = o >= 0 && o < 8 && s.players[o]!.alive;
    if (living) continue;
    const c = s.cities[ci]!;
    const d = aiDist(c.x, c.y, hx, hy);
    if (d < 40 && d < bestD) { best = ci; bestD = d; }
  }
  if (best !== -1) s.aiOrig[best] = p;
}


/** main.c NotorietyOnStanceDrop (FUN_10027448). Proposed state is bits 2-3,
 *  effective is bits 0-1. For each other side, in order, a proposal strictly
 *  below this side's effective state and below the other side's proposal rolls
 *  once: Peace from Hostile is Dice(1,2,0)+1, Peace from War is Dice(1,10,0)+10,
 *  Hostile from War is Dice(1,2,0)+1. Any other pair rolls nothing. The bytes stay.
 *  Not rolled once the game is over. */
export function notorietyOnStanceDrop(s: GameState, me: number): void {
  if (s.over || me < 0 || me > 7) return;
  const pl = s.players[me]!;
  for (let j = 0; j < 8; j++) {
    if (j === me) continue;
    const d = s.diplomacy[me * 8 + j]!;
    const d2 = s.diplomacy[j * 8 + me]!;
    const prop = (d >> 2) & 3;
    const eff = d & 3;
    if (!(prop < eff) || !(prop < ((d2 >> 2) & 3))) continue;
    if (prop === 0 && eff === 1) pl.notoriety += dice(s, 1, 2, 0) + 1;
    else if (prop === 0 && eff === 2) pl.notoriety += dice(s, 1, 10, 0) + 10;
    else if (prop === 1 && eff === 2) pl.notoriety += dice(s, 1, 2, 0) + 1;
  }
}



/** main.c AIMayAllyHuman (FUN_10011734). True when Diplomacy is on, this side
 *  has allyHumans, this side is a computer, and some living human q is at
 *  effective War with p while aiAllyFlag[q] is set. No writes. No dice. */
export function aiMayAllyHuman(s: GameState, me: number, p: number): boolean {
  if (!s.options.diplomacy) return false;
  if (!s.ai[me] || s.ai[me]!.allyHumans === 0) return false;
  if (s.players[me]!.human) return false;
  for (let q = 7; q >= 0; q--) {
    if (!s.players[q]!.alive || !s.players[q]!.human) continue;
    if ((s.diplomacy[p * 8 + q]! & 3) === 2 && s.aiAllyFlag[q] !== 0) return true;
  }
  return false;
}

/** main.c AIHeroList (FUN_10014e44) plus the questCity clear at the start of
 *  AIStepHeroes (FUN_100164e4). At most six of this side's records, highest
 *  index first: owner this side, types[0] not 0xFF, x >= 0, some slot 0x1C.
 *  No quest record on the web, so questCity stays -1. No search, garrison,
 *  estimate or move. No dice. */
export function aiHeroCensus(s: GameState, p: number): void {
  const b = s.ai[p]!;
  b.questCity = aiQuestCityHook(s, p);
  b.heroCount = 0;
  for (let i = s.armies.length - 1; i >= 0 && b.heroCount < 6; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p || a.types[0] === 0xff || a.x < 0) continue;
    if (!a.types.some(t => t === 0x1c)) continue;
    b.heroCount++;
  }
}

// main.c kAIWmove / kAIWstr / kAIWtime (PEF 0xadd0 / 0xade0 / 0xadf0).
const W_MOVE = [0, 1, 1, 1, 1, 1, 10, 0];
const W_STR = [0, 4, 10, 10, 10, 10, 1, 0];
const W_TIME = [0, 10, 10, 5, 5, 5, 10, 0];

/** The slot's own strength (ext+0x44+k). A blank slot (strength and moves both 0)
 *  falls back to the army set, as CitySlotStat does. Indexed by slot: two slots
 *  may share a type, and CitySlotStat would return only the first. */
function slotStrengthAt(s: GameState, w: World, ci: number, k: number): number {
  const c = s.cities[ci];
  if (!c) return 0;
  const t = c.slots[k] ?? -1;
  if (t < 0) return 0;
  if ((c.slotStrength[k] ?? 0) !== 0 || (c.slotMove[k] ?? 0) !== 0) return c.slotStrength[k] ?? 0;
  return (w.units[t]?.stats[0] ?? 0) & 0xff;
}

/** main.c AICityProducing (FUN_1001e4b0). False when production is idle, the
 *  countdown has not started, or progress still equals the slot's full turn
 *  count (just set). No dice. */
export function aiCityProducing(s: GameState, w: World, ci: number): boolean {
  const c = s.cities[ci];
  if (!c) return false;
  const cur = c.production;
  const turns = c.progress;
  if (cur < 0 || turns <= 0) return false;
  if (turns === citySlotStat(s, w, ci, cur, 1)) return false;
  return true;
}

/** main.c AIWeakestSlot (FUN_1001e9d0). The first empty slot wins at once;
 *  else the slot of least strength, class 1 (AITypeFlag 5) adding 2. bestS
 *  starts at 10, so a city of four filled slots returns -1 only when none
 *  scored below 10. No dice. */
export function aiWeakestSlot(s: GameState, w: World, ci: number): number {
  const c = s.cities[ci];
  if (!c) return -1;
  let best = -1;
  let bestS = 10;
  for (let k = 0; k < 4; k++) {
    const t = c.slots[k] ?? -1;
    if (t < 0) return k;
    let str = slotStrengthAt(s, w, ci, k);
    if (aiTypeFlag(w, t, 5) === 1) str += 2;
    if (str < bestS) { bestS = str; best = k; }
  }
  return best;
}

/** main.c AIChooseProduction (FUN_1001e794), dry only. Walks slots 3..0.
 *  Strength is citySlotStat 0, plus 2 with the tech flag, capped at 9, plus 2
 *  for class 1. Turns are citySlotStat 1, plus 1 when mode is not 6 and that
 *  strength is below 3, capped at 10. Mode 4 keeps flyers only. Score is
 *  (10-turns)*Wtime + strength*Wstr + trunc(moves*Wmove/2), weights at mode&7.
 *  Strictly greater replaces; a tie keeps the earlier (higher-index) winner.
 *  Returns the type, or -1. Does not set production. No dice. */
export function aiChooseProduction(s: GameState, w: World, p: number, ci: number, mode: number): number {
  const c = s.cities[ci];
  if (!c) return -1;
  const mi = mode & 7;
  const tech = techFlag(w, p);
  let best = -1;
  let bestScore = 0;
  for (let k = 3; k >= 0; k--) {
    const t = c.slots[k] ?? -1;
    if (t < 0) continue;
    let str = citySlotStat(s, w, ci, t, 0) + (tech ? 2 : 0);
    if (str > 9) str = 9;
    if (aiTypeFlag(w, t, 5) === 1) str += 2;
    let turns = citySlotStat(s, w, ci, t, 1);
    if (mode !== 6 && str < 3) turns++;
    if (turns > 10) turns = 10;
    if (mode === 4 && aiTypeFlag(w, t, 0) === 0) continue;
    const mv = citySlotStat(s, w, ci, t, 3) * W_MOVE[mi]!;
    let score = (10 - turns) * W_TIME[mi]! + str * W_STR[mi]! + Math.trunc(mv / 2);
    score = (score << 16) >> 16;
    if (bestScore < score) { bestScore = score; best = t; }
  }
  return best;
}

/** main.c AICityGoodSlot (FUN_1001f648), the boolean only. Dry-chooses mode 3.
 *  False when that is -1. Strength of the winning type, plus 2 for class 1:
 *  false when ownCities >= 9 and strength <= 3, or ownCities >= 5 and
 *  strength <= 2. The slot index is not returned. No dice. */
export function aiCityGoodSlot(s: GameState, w: World, p: number, ci: number): boolean {
  const best = aiChooseProduction(s, w, p, ci, 3);
  if (best === -1) return false;
  let str = citySlotStat(s, w, ci, best, 0);
  if (aiTypeFlag(w, best, 5) === 1) str += 2;
  const own = s.ai[p]?.ownCities ?? 0;
  if (own >= 9 && str <= 3) return false;
  if (own >= 5 && str <= 2) return false;
  return true;
}

/** main.c AISetProduction (FUN_1001e674). Refuses when gold is below the slot
 *  cost plus 30 and the turn is past 5 (a turn below 2 counts as 1). Otherwise
 *  production becomes t and progress the slot's full turn count, so the city is
 *  not yet producing; the vector word clears (AIVectorOff: every caller passes
 *  vecCity -1; step 18 vectors the feeders afterwards). Gold stays. No dice. */
export function aiSetProduction(s: GameState, w: World, p: number, ci: number, t: number): boolean {
  const c = s.cities[ci];
  if (!c) return false;
  const turn = s.turn < 2 ? 1 : s.turn;
  const cost = citySlotStat(s, w, ci, t, 2);
  if (s.players[p]!.gold < cost + 30 && turn > 5) return false;
  c.production = t;
  c.progress = citySlotStat(s, w, ci, t, 1);
  c.vector = -1;                     // AIVectorOff: every caller passes vecCity -1 (vec false)
  return true;
}

/** main.c AIChooseProduction non-dry (FUN_1001e794) with vecCity fixed at -1,
 *  which is what every arm of the production switch passes. Dry-chooses, and
 *  a result of -1 writes nothing. Otherwise AISetProduction of that type.
 *  No vector field. No dice. Not called from aiTurn. */
export function aiApplyProduction(s: GameState, w: World, p: number, ci: number, mode: number): boolean {
  const best = aiChooseProduction(s, w, p, ci, mode);
  if (best === -1) return false;
  return aiSetProduction(s, w, p, ci, best);
}

/** main.c AIStepProduction (FUN_1000d384), the per-city loop only. Real cities
 *  from cityCount-1 down to 0. Not own, or already producing: leave it. An
 *  idle own city whose gold is below 40 and whose income snapshot is below
 *  upkeep aborts the rest of the scan, before any buy. Role 8 zeroes progress
 *  and does not choose. Roles 2 and 13 call aiBuyFlyerSlot when cflags bit 1
 *  is clear, then mode 4 either way. A buy that spends the treasury does not
 *  abort the scan. Role 11 is mode 4 with no buy. Role 3 uses mode 2 when
 *  neutrals are not Average, else mode 1. Role 4 uses mode 2. Roles 5, 6, 7
 *  and anything else use mode 3. A refused set does not abort. No feeder
 *  pre-pass, no AIRolesNoNeutral, no vector field. Not called from aiTurn. */
export function aiStepProduction(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  for (let ci = s.cityCount - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || s.cities[ci]!.owner !== p) continue;
    s.cities[ci]!.vector = -1;       // AIVectorOff, every own city first
    if (aiCityProducing(s, w, ci)) continue;
    if (s.players[p]!.gold < 40 && b.incomeAt < b.upkeepAt) return;
    const role = b.role[ci] ?? 0;
    if (role === 8) {
      s.cities[ci]!.progress = 0;
      continue;
    }
    if ((role === 2 || role === 13) && ((b.cflags[ci] ?? 0) & 2) === 0) aiBuyFlyerSlot(s, w, p, ci);
    const mode = role === 2 || role === 13 || role === 11 ? 4
      : role === 3 ? (s.options.neutral !== 0 ? 2 : 1)
      : role === 4 ? 2
      : 3;
    aiApplyProduction(s, w, p, ci, mode);
  }
}


/** main.c AIBuyFlyerSlot (FUN_1001eaa4). The first type from 0..0x1C that flies
 *  (flag 0) and whose flag 4 is 0. Flag 4 is stat 13, the ally byte, not naval,
 *  so a negative-price flyer is not bought. The afford check and the gold read
 *  are signed shorts; the spend clamps to 0..30000. The weakest slot takes the
 *  type and that type's base stats, then this city's slots are re-sorted by
 *  |price| with each slot's stats riding along. Defence is 1 below 3 filled
 *  slots, else 2. cflags bit 1 is set and progress becomes 0. No jitter, no
 *  naval drop, no vector field, no dice. Called from roles 2 and 13 in
 *  aiStepProduction when cflags bit 1 is clear. Not called from aiTurn. */
export function aiBuyFlyerSlot(s: GameState, w: World, p: number, ci: number): void {
  const c = s.cities[ci];
  if (!c) return;
  const slot = aiWeakestSlot(s, w, ci);
  if (slot < 0) return;
  const gold = (s.players[p]!.gold << 16) >> 16;
  for (let t = 0; t <= 0x1c; t++) {
    if (aiTypeFlag(w, t, 0) === 0 || aiTypeFlag(w, t, 4) !== 0) continue;
    const u = w.units[t];
    if (!u) continue;
    const price = u.stats[S.PRICE]!;
    if ((((price + 30) << 16) >> 16) > gold) continue;
    c.slots[slot] = t;
    c.slotStrength[slot] = u.stats[S.STRENGTH]! & 0xff;
    c.slotTurns[slot] = u.stats[S.TURNS]! & 0xff;
    c.slotCost[slot] = (u.stats[S.COST]! << 24) >> 24;
    c.slotMove[slot] = u.stats[S.MOVE]! & 0xff;
    let next = gold - price;
    if (next < 0) next = 0;
    if (next > 30000) next = 30000;
    s.players[p]!.gold = next;
    let filled = 0;
    for (let k = 0; k < 4; k++) if ((c.slots[k] ?? -1) >= 0) filled++;
    c.defence = filled < 3 ? 1 : 2;
    sortCitySlotsByPrice(c, w);
    const b = s.ai[p]!;
    b.cflags[ci] = (b.cflags[ci] ?? 0) | 2;
    c.progress = 0;
    c.vector = -1;                   // AIVectorOff
    return;
  }
}

/** FUN_100496c8's city-slot half, this city only: stable by |stat 4|, empties
 *  last, stats riding with the slot. Not the new-game jitter, and not the
 *  naval filter. */
function sortCitySlotsByPrice(c: { slots: number[]; slotStrength: number[]; slotTurns: number[]; slotMove: number[]; slotCost: number[] }, w: World): void {
  const idx = [0, 1, 2, 3];
  const keyOf = (k: number): [number, number] => {
    const t = c.slots[k] ?? -1;
    if (t < 0) return [1, k];
    return [0, Math.abs(w.units[t]!.stats[S.PRICE]!)];
  };
  for (let i = 1; i < 4; i++) {
    const key = idx[i]!;
    const kk = keyOf(key);
    let j = i - 1;
    while (j >= 0) {
      const a = idx[j]!;
      const ak = keyOf(a);
      const before = kk[0] < ak[0] || (kk[0] === ak[0] && kk[1] < ak[1]) || (kk[0] === ak[0] && kk[1] === ak[1] && key < a);
      if (!before) break;
      idx[j + 1] = a;
      j--;
    }
    idx[j + 1] = key;
  }
  const slots = idx.map(k => c.slots[k]!);
  const str = idx.map(k => c.slotStrength[k]!);
  const turns = idx.map(k => c.slotTurns[k]!);
  const move = idx.map(k => c.slotMove[k]!);
  const cost = idx.map(k => c.slotCost[k]!);
  for (let k = 0; k < 4; k++) {
    if (slots[k]! < 0) {
      c.slots[k] = -1;
      c.slotStrength[k] = c.slotTurns[k] = c.slotMove[k] = c.slotCost[k] = 0;
    } else {
      c.slots[k] = slots[k]!;
      c.slotStrength[k] = str[k]!;
      c.slotTurns[k] = turns[k]!;
      c.slotMove[k] = move[k]!;
      c.slotCost[k] = cost[k]!;
    }
  }
}


/** main.c AIPickTypeToBuy (FUN_10020f94). Budget 1500 and strength floor 5
 *  when big, else 800 and 4. Types 0..28. Stat 13 non-zero, type 5, type
 *  0x1C, a negative price, and a price above the budget are skipped. Type 5
 *  is the Navy index, not a naval test. Score is the signed short of
 *  strength minus turns; bonuses apply only at the strength floor, and a
 *  price at or below budget-200 replaces the score with that difference
 *  plus 1. A score above 1 adds Dice(1, score*2). A higher score replaces;
 *  an equal score replaces when Dice(1, 2, -1) is not 0. A miss raises the
 *  budget by 500 and lowers the floor, not below 1, at most five passes.
 *  Writes nothing. Not called from aiTurn or from aiStepProduction. */
export function aiPickTypeToBuy(s: GameState, w: World, big: boolean): number {
  let budget = big ? 1500 : 800;
  let minStr = big ? 5 : 4;
  let tries = 0;
  const s16 = (n: number) => (n << 16) >> 16;
  for (;;) {
    let best = -1;
    let bestScore = 0;
    for (let t = 0; t < 29; t++) {
      const st = w.units[t]?.stats;
      if (!st) continue;
      const price = st[S.PRICE]!;
      const str = st[S.STRENGTH]!;
      const turns = st[S.TURNS]!;
      const mv = st[S.MOVE]!;
      if (st[S.ALLY]! !== 0 || t === 0x1c || t === 5 || price < 0 || price > budget) continue;
      let sc = s16(str - turns);
      if (str >= minStr) {
        if (price <= budget - 200) sc = s16(str - turns + 1);
        if (price <= budget - 400) sc = s16(sc + 1);
        if (mv > 11) sc = s16(sc + 1);
        if (mv > 15) sc = s16(sc + 1);
        if (st[S.FLY]) sc = s16(sc + 1);
        if (st[S.FOREST] || st[S.HILLS]) sc = s16(sc + 1);
        if (st[10] || st[11] || st[12]) sc = s16(sc + 1);
        if (st[S.STACK]) sc = s16(sc + 1);
        if (st[S.SITE]) sc = s16(sc + 1);
        if (st[S.PENALTY]) sc = s16(sc + 2);
      }
      if (sc > 1) sc = s16(sc + dice(s, 1, s16(sc * 2), 0));
      if (bestScore < sc || (sc === bestScore && dice(s, 1, 2, -1) !== 0)) {
        best = t;
        bestScore = sc;
      }
    }
    if (best !== -1 || tries > 3) return best;
    tries++;
    budget += 500;
    minStr--;
    if (minStr < 1) minStr = 1;
  }
}


/** main.c AIPickCityForType (FUN_1000cf78). Real cities from cityCount-1
 *  down to 0. Not own: leave it. A city that already has the type in any
 *  slot is not lacking it. An empty slot is -1, so a search for -1 does
 *  not treat an empty slot as lacking. Role 2 is skipped. A city whose
 *  aiCityGoodSlot is true is skipped, including a dry mode-3 choice of -1
 *  (that test is false, so the city stays eligible). Among the rest, the
 *  turnsOwned byte strictly greater than the best wins. The best starts
 *  at -1, so a byte of 0 wins. A tie keeps the higher index. Returns -1
 *  when none qualify. Writes nothing. No dice. Not called from aiTurn. */
export function aiPickCityForType(s: GameState, w: World, p: number, type: number): number {
  const b = s.ai[p];
  if (!b) return -1;
  let best = -1;
  let bestOwned = -1;
  for (let ci = s.cityCount - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || s.cities[ci]!.owner !== p) continue;
    const slots = s.cities[ci]!.slots;
    let lacks = true;
    for (let k = 3; k >= 0; k--) if ((slots[k] ?? -1) === type) lacks = false;
    if (!lacks || (b.role[ci] ?? 0) === 2) continue;
    if (aiCityGoodSlot(s, w, p, ci)) continue;
    const owned = (b.turnsOwned[ci] ?? 0) & 0xff;
    if (owned > bestOwned) { best = ci; bestOwned = owned; }
  }
  return best;
}


/** main.c AIStepBuyProduction (FUN_1000d1a4 / FUN_1000d0c0). No hero, or
 *  signed-short gold below 400: return, no dice, lastBoughtType stays.
 *  Otherwise one budget die (Dice(1, 10) > 7 is big), then AIPickTypeToBuy,
 *  and the result is stored, including -1 and a type the next tests refuse.
 *  Return without a slot when the type is -1, its signed-short strength is
 *  2 or less, or its signed-short price plus 100 is greater than the
 *  signed-short gold. boughtCount stays. Otherwise the longest-held weak
 *  city, then its weakest slot. Either -1 returns; lastBoughtType is
 *  already stored. The slot takes the type and that type's base stats
 *  (strength, turns and moves the low byte, cost the signed byte of stat
 *  2). Gold loses the signed-short price and clamps to 0..30000. Defence
 *  is 1 below 3 filled slots, else 2. This city's slots re-sort by |stat
 *  4|, stable, empties last. boughtCount increments, progress becomes 0,
 *  role becomes 5. production and cflags stay. No other city. No naval
 *  drop, no jitter, no vector field, no neighbour table. Not called from
 *  aiTurn. */
export function aiStepBuyProduction(s: GameState, w: World, p: number): void {
  const b = s.ai[p];
  const pl = s.players[p];
  if (!b || !pl) return;
  const s16 = (n: number) => (n << 16) >> 16;
  const gold = s16(pl.gold);
  if (b.heroCount === 0 || gold < 400) return;
  const big = dice(s, 1, 10, 0) > 7;
  const t = aiPickTypeToBuy(s, w, big);
  b.lastBoughtType = t;
  const u = t >= 0 ? w.units[t] : undefined;
  const str = s16(u?.stats[S.STRENGTH] ?? 0);
  const price = s16(u?.stats[S.PRICE] ?? 0);
  if (t === -1 || str <= 2 || price + 100 > gold) return;
  const ci = aiPickCityForType(s, w, p, t);
  if (ci < 0) return;
  const slot = aiWeakestSlot(s, w, ci);
  if (slot < 0) return;
  const c = s.cities[ci]!;
  c.slots[slot] = t;
  c.slotStrength[slot] = (u!.stats[S.STRENGTH] ?? 0) & 0xff;
  c.slotTurns[slot] = (u!.stats[S.TURNS] ?? 0) & 0xff;
  c.slotCost[slot] = ((u!.stats[S.COST] ?? 0) << 24) >> 24;
  c.slotMove[slot] = (u!.stats[S.MOVE] ?? 0) & 0xff;
  let next = gold - price;
  if (next < 0) next = 0;
  if (next > 30000) next = 30000;
  pl.gold = next;
  let filled = 0;
  for (let k = 0; k < 4; k++) if ((c.slots[k] ?? -1) >= 0) filled++;
  c.defence = filled < 3 ? 1 : 2;
  sortCitySlotsByPrice(c, w);
  b.boughtCount++;
  c.progress = 0;
  c.vector = -1;                     // AIVectorOff
  b.role[ci] = 5;
}


export function aiRecMine(s: GameState, p: number, i: number): boolean {
  const a = s.armies[i];
  if (!a) return false;
  return a.owner === p && (a.types[0] ?? 0xff) !== 0xff && a.x >= 0;
}

export function aiRecUnits(a: { types: number[] }): number {
  let n = 0;
  for (let k = 0; k < 4; k++) if ((a.types[k] ?? 0xff) !== 0xff) n++;
  return n;
}

/** The record's base moves: the minimum filled slot, low byte. None is 0. */
export function aiRecMaxMoves(a: { types: number[]; baseMove: number[] }): number {
  let m = 127;
  for (let k = 0; k < 4; k++) {
    if ((a.types[k] ?? 0xff) === 0xff) continue;
    const mv = (a.baseMove[k] ?? 0) & 0xff;
    if (mv < m) m = mv;
  }
  return m === 127 ? 0 : m;
}

/** main.c AIStackAt (the gather before FUN_1001e014). Own records on (x, y)
 *  whose order front and type match, from the last record down, at most
 *  eight records and eight units. A record that would put the unit count
 *  past 8 is skipped, and the scan continues. minMoves 0 does not test
 *  moves; otherwise the record's minimum base-move byte must be at least
 *  that. A lead slot of 0xFF, an x below 0, or another owner is not ours.
 *  The scan stops at 100 records (80c0b12 is rejected). A missing order
 *  word is not front 0 / type 0. Writes nothing. No dice. Not called from
 *  aiTurn. */
export function aiStackAt(s: GameState, p: number, x: number, y: number, front: number, type: number, minMoves: number): { recs: number[]; units: number } {
  const n = Math.min(s.armies.length, 100);
  const recs: number[] = [];
  let units = 0;
  for (let i = n - 1; i >= 0 && recs.length < 8; i--) {
    const a = s.armies[i]!;
    if (!aiRecMine(s, p, i) || a.x !== x || a.y !== y) continue;
    const o = s.aiOrders[i];
    if (!o || o.front !== front || o.type !== type) continue;
    if (minMoves !== 0 && aiRecMaxMoves(a) < minMoves) continue;
    const u = aiRecUnits(a);
    if (units + u > 8) continue;
    recs.push(i);
    units += u;
    if (units >= 8) break;
  }
  return { recs, units };
}

/** main.c AIStackAtAny (FUN_1001ed3c). The same gather as AIStackAt with no
 *  order test. minMP 0 does not read MP; otherwise the record's mp low byte
 *  must be at least that. A record that would pass eight units is skipped.
 *  The scan stops at 100 records. Writes nothing. No dice. Not called from
 *  aiTurn. */
export function aiStackAtAny(s: GameState, p: number, x: number, y: number, minMP: number): { recs: number[]; units: number } {
  const n = Math.min(s.armies.length, 100);
  const recs: number[] = [];
  let units = 0;
  for (let i = n - 1; i >= 0 && recs.length < 8; i--) {
    const a = s.armies[i]!;
    if (!aiRecMine(s, p, i) || a.x !== x || a.y !== y) continue;
    if (minMP !== 0 && (a.mp & 0xff) < minMP) continue;
    const u = aiRecUnits(a);
    if (units + u > 8) continue;
    recs.push(i);
    units += u;
    if (units >= 8) break;
  }
  return { recs, units };
}

export function aiRecHasHero(a: { types: number[] }): boolean {
  for (let k = 0; k < 4; k++) if ((a.types[k] ?? 0xff) === 0x1c) return true;
  return false;
}

/** A filled slot whose AITypeFlag 0 (flies) is non-zero. */
export function aiRecHasFlyer(w: World, a: { types: number[] }): boolean {
  for (let k = 0; k < 4; k++) {
    const t = a.types[k] ?? 0xff;
    if (t !== 0xff && aiTypeFlag(w, t, 0) !== 0) return true;
  }
  return false;
}

/** main.c AIStepHeroCities (FUN_10014d14), the role-13 line only.
 *  Own real cities, high index first. cflags bit 0x20 and a role other
 *  than 7, with a stack on (x+1, y) of front 0 and type 0. A hero and no
 *  flyer, and the city not already producing, becomes role 13. A flyer
 *  is not sent (AIExpedition's return 2 stays out). No orders, no
 *  coordinates, no dice, no neighbour table. Not called from aiTurn. */
export function aiStepHeroCities(s: GameState, w: World, p: number): void {
  const b = s.ai[p];
  if (!b) return;
  for (let ci = s.cityCount - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) continue;
    const c = s.cities[ci]!;
    if (c.owner !== p) continue;
    if ((b.cflags[ci]! & 0x20) === 0 || b.role[ci] === 7) continue;
    const stack = aiStackAt(s, p, c.x + 1, c.y, 0, 0, 0);
    if (stack.units === 0) continue;
    let hero = false;
    let fly = false;
    for (const i of stack.recs) {
      const a = s.armies[i]!;
      if (!hero && aiRecHasHero(a)) hero = true;
      if (!fly && aiRecHasFlyer(w, a)) fly = true;
    }
    if (!hero || fly) continue;
    if (!aiCityProducing(s, w, ci)) b.role[ci] = 13;
  }
}

/** main.c AINewGroup (FUN_10021d50). The first group id from 1 through 254
 *  that this side does not already hold. A counted record is owner p with
 *  a lead slot other than 0xFF, even when x < 0 (not AIRecMine). The group
 *  byte is the order's low 8 bits; a missing order is 0. Group 0 and 255
 *  are never issued. The scan stops at 100 records. If 1..254 are all
 *  taken the result is 0 (unreachable at this cap). Writes nothing. No
 *  dice. Not called from aiTurn. */
export function aiNewGroup(s: GameState, p: number): number {
  const used = new Uint8Array(256);
  const n = Math.min(s.armies.length, 100);
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i];
    if (!a || a.owner !== p || (a.types[0] ?? 0xff) === 0xff) continue;
    used[(s.aiOrders[i]?.group ?? 0) & 0xff] = 1;
  }
  for (let i = 1; i < 0xff; i++) if (used[i] === 0) return i;
  return 0;
}

/** main.c AIOrderDest (FUN_1001e014). Writes destX and destY only.
 *  Type 4 returns before any write. A missing order word is not created
 *  and the table does not grow. Type 1 or 3 with a target inside the
 *  city-and-site table (cities.length, at most 140; ruins sit past
 *  cityCount) takes that record's tile. This side's city, owner in 0..7
 *  and equal to p, is the far corner (x+1, y+1). Any other owner,
 *  including a site, steps one tile toward the record on each axis that
 *  is strictly short of it. Type 3 does not step. Anything else starts
 *  at (-1, -1) and each -1 becomes the record's own coordinate. No dice.
 *  Not called from aiTurn. */
export function aiOrderDest(s: GameState, p: number, rec: number, type: number, target: number): void {
  if (type === 4) return;
  const o = s.aiOrders[rec];
  if (!o) return;
  const a = s.armies[rec];
  if (!a) return;
  let dx = -1;
  let dy = -1;
  const n = Math.min(s.cities.length, AI_CITIES);
  if ((type === 1 || type === 3) && target >= 0 && target < n) {
    const c = s.cities[target]!;
    dx = c.x;
    dy = c.y;
    if (type === 1) {
      const owner = c.owner;
      if (owner >= 0 && owner < 8 && owner === p) {
        dx++;
        dy++;
      } else {
        if (dx < a.x) dx++;
        if (dy < a.y) dy++;
      }
    }
  }
  if (dx === -1) dx = a.x;
  if (dy === -1) dy = a.y;
  o.destX = dx;
  o.destY = dy;
}

/** main.c AISetOrders (FUN_1001e160). Writes type, target, group, dest,
 *  and flags. An empty list writes nothing. One filled slot across the
 *  records, or none, stores group 0. More than one takes one aiNewGroup
 *  id, read before any order is written, and every record gets that id.
 *  Type and target are stored as low bytes, then aiOrderDest runs, so a
 *  type of 4 keeps its destination. Bits 0x80 (continue) and 0x20
 *  (released) are cleared, then flags is ORed in. A missing order word
 *  is not created. Front, home, coordinates, and MP stay. No dice.
 *  Not called from aiTurn. Not AIClearOrders, AIRetarget, or AIMoveStack. */
export function aiSetOrders(s: GameState, p: number, recs: number[], type: number, target: number, flags: number): void {
  if (recs.length === 0) return;
  let units = 0;
  for (const r of recs) {
    const a = s.armies[r];
    if (a) units += aiRecUnits(a);
  }
  const group = units > 1 ? aiNewGroup(s, p) : 0;
  for (const r of recs) {
    const o = s.aiOrders[r];
    if (!o) continue;
    o.type = type & 0xff;
    o.target = target & 0xff;
    o.group = group;
    aiOrderDest(s, p, r, type, target);
    o.flags &= ~(0x80 | 0x20);
    o.flags |= flags;
  }
}

/** main.c AIClearOrders. Zeroes type and target. The destination
 *  becomes (-1, -1) only when clearDest is set; otherwise it stays.
 *  flags is ORed with setFlags and no bit is cleared. Group, front, and
 *  home stay. An empty list writes nothing. A missing order word is not
 *  created. Does not call aiOrderDest. Coordinates and MP stay. No dice.
 *  Not called from aiTurn. Not AIRetarget or AIMoveStack. */
export function aiClearOrders(s: GameState, recs: number[], clearDest: boolean, setFlags: number): void {
  if (recs.length === 0) return;
  for (const r of recs) {
    const o = s.aiOrders[r];
    if (!o) continue;
    o.type = 0;
    o.target = 0;
    if (clearDest) {
      o.destX = -1;
      o.destY = -1;
    }
    o.flags |= setFlags;
  }
}

/** main.c AIRetarget (FUN_10013150 / FUN_10017ddc). Writes type and target
 *  as low bytes. Group, flags, front, and home stay, so continue and
 *  released are not cleared and a group id already on the record is not
 *  replaced. When setDest is true, aiOrderDest runs with the same type
 *  and target (type 4 writes no destination). An empty list writes
 *  nothing. A missing order word is not created. Coordinates and MP
 *  stay. No dice. Not called from aiTurn. Not AIMoveStack. */
export function aiRetarget(s: GameState, p: number, recs: number[], type: number, target: number, setDest: boolean): void {
  if (recs.length === 0) return;
  for (const r of recs) {
    const o = s.aiOrders[r];
    if (!o) continue;
    o.type = type & 0xff;
    o.target = target & 0xff;
    if (setDest) aiOrderDest(s, p, r, type, target);
  }
}


/** main.c AIDisbandUnit (FUN_1000fc38). Clears one slot and slides the
 *  later filled slots down. An empty slot writes nothing. A hero slot
 *  drops the record's items at its own tile first (terrain 2 sinks them)
 *  and zeroes the item ids. No history line. The name-slot table, the
 *  hero-instance byte and the quest record are not in this state and are
 *  not added. When a unit remains, sprite becomes the lead type's id and
 *  power is the sum of strength times 2. An emptied record keeps sprite
 *  and power and stays in the table. Coordinates, MP, name, group, and
 *  the order word stay. No dice. Not called from aiTurn. Not
 *  AIDisbandRecord, AICompactEmpty, or AIMoveStack. */
export function aiDisbandUnit(s: GameState, w: World, rec: number, slot: number): void {
  const a = s.armies[rec];
  if (!a || slot < 0 || slot > 3) return;
  if ((a.types[slot] ?? 0xff) === 0xff) return;
  if (a.types[slot] === HERO) {
    const water = a.x >= 0 && a.x < MAP_W && a.y >= 0 && a.y < MAP_H && terrainAt(s, w, a.x, a.y) === 2;
    for (const id of a.items) {
      const it = id > 0 ? s.items[id - 1] : undefined;
      if (!it) continue;
      it.carrier = -1;
      if (water) { it.status = ITEM_ST_NONE; it.x = -1; it.y = -1; }
      else { it.status = ITEM_ST_GROUND; it.x = a.x; it.y = a.y; }
    }
    a.items = [0, 0, 0, 0];
  }
  a.types[slot] = 0xff;
  a.baseMove[slot] = 0;
  a.strength[slot] = 0;
  a.upkeep[slot] = 0;
  a.xp[slot] = 0;
  a.medals[slot] = 0;
  const live = [0, 1, 2, 3].filter(k => a.types[k] !== 0xff);
  if (live.length === 0) return;
  if (live.length !== 4 && !live.every((k, i) => k === i)) {
    const take = (arr: number[], empty: number): number[] => {
      const out = live.map(k => arr[k]!);
      while (out.length < 4) out.push(empty);
      return out;
    };
    a.types = take(a.types, 0xff);
    a.baseMove = take(a.baseMove, 0);
    a.strength = take(a.strength, 0);
    a.upkeep = take(a.upkeep, 0);
    a.xp = take(a.xp, 0);
    a.medals = take(a.medals, 0);
  }
  a.sprite = a.types[0]!;
  recalcArmyStrength(a);
}

/** main.c AIDisbandRecord. Slots 3, 2, 1, then 0, because clearing
 *  slot 0 slides the next unit into it. A missing record returns. Does
 *  not remove the record and does not move it. No dice. Not called from
 *  aiTurn. */
export function aiDisbandRecord(s: GameState, w: World, rec: number): void {
  if (!s.armies[rec]) return;
  for (let k = 3; k >= 0; k--) aiDisbandUnit(s, w, rec, k);
}

/** main.c AICompactEmpty. Highest index first, removeArmy each record
 *  whose owner is p and whose lead slot is 0xFF. Another side's empty
 *  record stays. Orders and carried-item carriers follow removeArmy. A
 *  hero's items were already dropped, so this does not drop them again.
 *  No dice. Not called from aiTurn. Not AIMoveStack. */
export function aiCompactEmpty(s: GameState, w: World, p: number): void {
  for (let i = s.armies.length - 1; i >= 0; i--) {
    const a = s.armies[i]!;
    if (a.owner !== p) continue;
    if ((a.types[0] ?? 0xff) === 0xff) removeArmy(s, w, i);
  }
}

/** main.c AIDisbandStack (FUN_1000fccc / FUN_1000fde4). Disbands each
 *  listed record, including another side's, then always compacts p's
 *  emptied records. An empty list still compacts. A survivor's
 *  coordinates and MP stay. No dice. Not called from aiTurn. Not
 *  AIMoveStack. */
export function aiDisbandStack(s: GameState, w: World, p: number, recs: number[]): void {
  for (const r of recs) aiDisbandRecord(s, w, r);
  aiCompactEmpty(s, w, p);
}

/** main.c AIStackUnits. The filled slots of the listed records.
 *  A missing record adds nothing. An empty list is 0. Writes nothing.
 *  No dice. Not called from aiTurn. Not AIMoveStack. */
export function aiStackUnits(s: GameState, recs: number[]): number {
  let n = 0;
  for (const r of recs) {
    const a = s.armies[r];
    if (!a) continue;
    n += aiRecUnits(a);
  }
  return n;
}

/** main.c AIStackHasHero. True when any listed slot is 0x1C. 0x1D is not
 *  a hero. A missing record is not one. An empty list is false. Writes
 *  nothing. No dice. Not called from aiTurn. Not AIMoveStack. */
export function aiStackHasHero(s: GameState, recs: number[]): boolean {
  for (const r of recs) {
    const a = s.armies[r];
    if (a && aiRecHasHero(a)) return true;
  }
  return false;
}

/** main.c AIStackMinMP (the minimum FUN_1001ec20 keeps, not its stack
 *  setup). The minimum of each record's mp low byte, starting at 100,
 *  and it only falls. A missing record is not a minimum. An empty list
 *  is 100. Writes nothing. No dice. Not called from aiTurn. Not
 *  AIStackLead or AIMoveStack. */
export function aiStackMinMP(s: GameState, recs: number[]): number {
  let m = 100;
  for (const r of recs) {
    const a = s.armies[r];
    if (!a) continue;
    const mp = a.mp & 0xff;
    if (mp < m) m = mp;
  }
  return m;
}

/** main.c AIStackLead (the pick inside FUN_1001e160, not the order write
 *  and not FUN_10055c64). The listed record whose filled slot below 29 has
 *  the highest signed fight-order byte. row is p in 0..7, otherwise 8.
 *  A tie stays with the earlier record. 0xFF is signed -1 and never wins.
 *  An empty list is -1. A missing record is skipped. Nothing scored still
 *  returns the first index. Writes nothing. No dice. Not called from
 *  aiTurn. Not AIMoveStack. */
export function aiStackLead(s: GameState, p: number, recs: number[]): number {
  if (recs.length === 0) return -1;
  const row = p >= 0 && p < 8 ? p : 8;
  let best = -1;
  let bestV = -1;
  for (const r of recs) {
    const a = s.armies[r];
    if (!a) continue;
    for (let k = 0; k < 4; k++) {
      const t = a.types[k] ?? 0xff;
      if (t === 0xff || t >= 29) continue;
      const b = (s.fightOrder[row * 29 + t] ?? 0) & 0xff;
      const v = b >= 128 ? b - 256 : b;
      if (bestV < v) { bestV = v; best = r; }
    }
  }
  return best >= 0 ? best : recs[0]!;
}

/** main.c kAIGarrisonT and the free adjustment at the start of
 *  AIGarrisonSort (FUN_1000ffe0). Not the pick, not the return
 *  min(g, fast picks), not AIIdealGarrison. A count below 13 indexes
 *  {0,0,0,0,3,3,4,5,5,6,7,7,7}; 13 and above start at 8. free is
 *  3 - trunc(turnsOwned / 3), and g becomes count - free only when
 *  free > 0, free < count, and count - g < free. Writes nothing.
 *  No dice. Not called from aiTurn. Not a move. */
const GARRISON_T = [0, 0, 0, 0, 3, 3, 4, 5, 5, 6, 7, 7, 7];

export function aiGarrisonStrike(count: number, turnsOwned: number): number {
  let g = count < 13 ? GARRISON_T[count] ?? 0 : 8;
  const free = 3 - Math.trunc(turnsOwned / 3);
  if (free > 0 && free < count && count - g < free) g = count - free;
  return g;
}


/** main.c AIGarrisonSort (FUN_1000ffe0) after g. The pick order, then
 *  min(g, fast picks). Copies the list and walks that copy from the last
 *  index down. A rec of -1 or a missing record is skipped and still counts
 *  toward the length. Role 7 may set thr and slowLand; any other role
 *  leaves thr at 0 and slowLand false. A fast unit is taken over a slow
 *  one even when the slow score is higher. The caller's list, the records,
 *  the role, the turns owned, and the fronts stay. No dice. Not called
 *  from aiTurn. Not the quadrant, not the disband, not a move. */
export function aiGarrisonSort(
  s: GameState, w: World, p: number, ci: number,
  list: { rec: number; slot: number }[],
): { kept: number; order: { rec: number; slot: number }[] } {
  const work = list.map(u => ({ rec: u.rec, slot: u.slot }));
  const count = work.length;
  const b = s.ai[p]!;
  const g = aiGarrisonStrike(count, b.turnsOwned[ci] ?? 0);
  let picked = 0, fastPicked = 0, thr = 0, mask = 0;
  let slowLand = false;
  if (b.role[ci] === 7) {
    let fl = 0, heroes = 0;
    for (let i = count - 1; i >= 0; i--) {
      const u = work[i]!;
      if (u.rec === -1) continue;
      const a = s.armies[u.rec];
      if (!a) continue;
      const type = a.types[u.slot] ?? 0xff;
      const str = a.strength[u.slot] ?? 0;
      if (type === 0x1c) heroes++;
      else if (aiTypeFlag(w, type, 0) !== 0 && (str > 3 || fl === 0)) fl++;
    }
    if (fl !== 0 && heroes !== 0) fl += heroes;
    if ((fl > 3 && count < 17) || (fl > 2 && count < 9)) slowLand = true;
    for (let f = 3; f >= 0; f--) {
      const fr = b.fronts[f]!;
      if (fr.active !== 0 && fr.staging === ci) {
        thr = (fr.flags & 0x10) ? 12 : (fr.flags & 8) ? 16 : fr.minMoves;
        if (fr.flags & 0x20) slowLand = true;
      }
    }
  }
  const order: { rec: number; slot: number }[] = [];
  for (;;) {
    let bestFast = -1, bestFastScore = -1, bestSlow = -1, bestSlowScore = -1;
    for (let i = count - 1; i >= 0; i--) {
      const u = work[i]!;
      if (u.rec === -1) continue;
      const a = s.armies[u.rec];
      if (!a) continue;
      const str = a.strength[u.slot] ?? 0;
      let score = str;
      const type = a.types[u.slot] ?? 0xff;
      const cls = aiTypeFlag(w, type, 5);
      const moves = (a.baseMove[u.slot] ?? 0) & 0xff;
      if (picked < g) {
        if ((mask & 1) === 0 && type === 0x1c) score = str + 1000;
        else if (moves >= thr) {
          if ((mask & 0x10) === 0 && aiTypeFlag(w, type, 0) !== 0) score = str + 900;
          else if (!slowLand) {
            if ((mask & 2) === 0 && cls === 2) score = str + 800;
            else if ((mask & 4) === 0 && cls === 3) score = str + 700;
            else if ((mask & 0x80) === 0 && aiTypeFlag(w, type, 4) !== 0) score = str + 600;
            else if ((mask & 8) === 0 && cls === 1) score = str + 500;
            else if ((mask & 0x20) === 0 && aiTypeFlag(w, type, 1) !== 0) score = str + 400;
            else if ((mask & 0x40) === 0 && aiTypeFlag(w, type, 2) !== 0) score = str + 300;
          }
        }
      } else mask = 0xfff;
      if ((mask & 1) !== 0 && type === 0x1c) score = 1;
      if ((mask & 0x80) !== 0 && aiTypeFlag(w, type, 4) !== 0) score = 2;
      const slow = moves < thr || (slowLand && aiTypeFlag(w, type, 0) === 0 && type !== 0x1c);
      if (slow) {
        if (bestSlowScore < score) { bestSlow = i; bestSlowScore = score; }
      } else if (bestFastScore < score) { bestFast = i; bestFastScore = score; }
    }
    if (bestSlow === -1 && bestFast === -1) break;
    if (mask !== 0xfff) {
      const u = work[bestFast !== -1 ? bestFast : bestSlow]!;
      const a = s.armies[u.rec]!;
      const type = a.types[u.slot] ?? 0xff;
      const cls = aiTypeFlag(w, type, 5);
      if (type === 0x1c) mask |= 1;
      else {
        if (cls === 2) mask |= 2;
        if (cls === 3) mask |= 4;
        if (aiTypeFlag(w, type, 0) !== 0) mask |= 0x10;
        if (aiTypeFlag(w, type, 4) !== 0) mask |= 0x80;
        if (cls === 1) mask |= 8;
        if (aiTypeFlag(w, type, 1) !== 0) mask |= 0x20;
        if (aiTypeFlag(w, type, 2) !== 0) mask |= 0x40;
      }
    }
    const pick = bestFast === -1 ? bestSlow : bestFast;
    const chosen = work[pick]!;
    order.push({ rec: chosen.rec, slot: chosen.slot });
    chosen.rec = -1;
    picked++;
    if (bestFast !== -1) fastPicked++;
  }
  return { kept: fastPicked < g ? fastPicked : g, order };
}


/** main.c AIGarrison (FUN_10010b30), the collect only. Walks records from
 *  the last index down and stops before index 100. A record outside the
 *  city's 2x2 or a lead slot of 0xFF is skipped. A record of another
 *  owner in the 2x2 is disbanded (PPC FUN_10010b30 calls FUN_1000fc38(unit,
 *  1) for it: a hero drops its items) and its units still count in
 *  unitCount; it is not listed (main.c's reading: the PPC goes on to list
 *  the emptied unit, whose type byte is then 0xFF) and `disbanded` is set,
 *  so the emptied record is compacted with the rest. unitCount is an unsigned byte, added before
 *  any overflow disband. A type-1 order aimed at this city loses type and
 *  target and nothing else. The first 32 slots are the list. A later slot
 *  is disbanded and the index is retried, so a unit that slides down is
 *  counted too. The record stays. cflags bit 2 is set, bits 0x30 are
 *  cleared, and the hero and spec bits follow the counts. No pickup, no
 *  handover, no dice. Not called from aiTurn. Not a move. */
export function aiGarrisonList(
  s: GameState, w: World, p: number, ci: number,
): {
  ok: boolean;
  list: { rec: number; slot: number }[];
  ordered: number;
  heroes: number;
  flyers: number;
  spec: number;
  heroRec: number;
  disbanded: boolean;
} {
  const empty = {
    ok: false, list: [] as { rec: number; slot: number }[],
    ordered: 0, heroes: 0, flyers: 0, spec: 0, heroRec: -1, disbanded: false,
  };
  const limit = Math.min(s.cityCount, 140);
  if (ci < 0 || ci >= limit) return empty;
  const city = s.cities[ci];
  const b = s.ai[p];
  if (!city || !b) return empty;
  const cx = city.x, cy = city.y;
  b.cflags[ci] = (b.cflags[ci] ?? 0) | 4;
  b.unitCount[ci] = 0;
  const list: { rec: number; slot: number }[] = [];
  let ordered = 0, heroes = 0, flyers = 0, spec = 0, heroRec = -1;
  let disbanded = false;
  const n = Math.min(s.armies.length, 100);
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i];
    if (!a) continue;
    if (a.x < cx || a.x > cx + 1 || a.y < cy || a.y > cy + 1) continue;
    if ((a.types[0] ?? 0xff) === 0xff) continue;
    if (a.owner !== p) {
      b.unitCount[ci] = ((b.unitCount[ci] ?? 0) + aiRecUnits(a)) & 0xff;
      for (let k = 3; k >= 0; k--) aiDisbandUnit(s, w, i, k);
      disbanded = true;
      continue;
    }
    const units = aiRecUnits(a);
    b.unitCount[ci] = ((b.unitCount[ci] ?? 0) + units) & 0xff;
    const o = s.aiOrders[i];
    if (o && o.type === 1 && o.target === ci) { o.type = 0; o.target = 0; }
    if (o && o.type !== 0) ordered += units;
    for (let k = 0; k < 4; k++) {
      const t = a.types[k] ?? 0xff;
      if (t === 0xff) continue;
      if (t === 0x1c) { heroes++; heroRec = i; }
      if (aiTypeFlag(w, t, 0) !== 0) flyers++;
      if (aiTypeFlag(w, t, 4) !== 0) spec++;
      if (list.length < 32) list.push({ rec: i, slot: k });
      else {
        aiDisbandUnit(s, w, i, k);
        disbanded = true;
        k--;
      }
    }
  }
  let flags = (b.cflags[ci] ?? 0) & ~0x30;
  if (heroes !== 0) flags |= 0x20;
  if (spec !== 0) flags |= 0x10;
  b.cflags[ci] = flags;
  return { ok: true, list, ordered, heroes, flyers, spec, heroRec, disbanded };
}


/** main.c AITileHasUnits. Any record below index 100, of any owner,
 *  whose lead slot is not 0xFF and whose x, y are this tile. A lead of
 *  0xFF does not count, and index 100 does not count. Writes nothing. */
export function aiTileHasUnits(s: GameState, x: number, y: number): boolean {
  const n = Math.min(s.armies.length, 100);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i];
    if (!a) continue;
    if (a.x === x && a.y === y && (a.types[0] ?? 0xff) !== 0xff) return true;
  }
  return false;
}

/** main.c AIGarrison (FUN_10010b30), the two returns after listed > 16
 *  wipes the local ordered and prevCount. ordered > 2 and a role other
 *  than 7 returns without a roll. Otherwise, and only when not fromFront,
 *  with no hero, with that local prevCount equal to the stored unitCount,
 *  and with upkeepAt < incomeAt, it rolls dice(1, 6, -1) and returns when
 *  that roll is not 0 and (cx+1, cy+1) has no lead unit. A true return
 *  compacts only when disbanded. A miss returns false and does not
 *  compact. The stored unitCount, the role, and the order words stay.
 *  Not called from aiTurn. Not a move. */
export function aiGarrisonHold(
  s: GameState, w: World, p: number, ci: number,
  fromFront: boolean, prevCount: number, listed: number,
  ordered: number, heroes: number, disbanded: boolean,
): boolean {
  const limit = Math.min(s.cityCount, AI_CITIES);
  if (ci < 0 || ci >= limit) return false;
  const city = s.cities[ci];
  const b = s.ai[p];
  if (!city || !b) return false;
  let pc = prevCount;
  let ord = ordered;
  if (listed > 16) { pc = 0; ord = 0; }
  if (ord > 2 && b.role[ci] !== 7) {
    if (disbanded) aiCompactEmpty(s, w, p);
    return true;
  }
  if (!fromFront && heroes === 0 && pc === (b.unitCount[ci] ?? 0) && b.upkeepAt < b.incomeAt) {
    if (dice(s, 1, 6, -1) !== 0 && !aiTileHasUnits(s, city.x + 1, city.y + 1)) {
      if (disbanded) aiCompactEmpty(s, w, p);
      return true;
    }
  }
  return false;
}


/** main.c AIGarrison (FUN_10010b30), the tail after the surplus. From
 *  index 24 up to listed, and only while the index is in the caller's
 *  array, a rec other than -1 is disbanded at that slot as the record
 *  stands now, then marked -1. An earlier slot is disbanded first, so a
 *  later slot can slide. Then listed below 2 sets role 4 unless quick
 *  start and the turn (a turn below 2 counts as 1) is below 3. An
 *  emptied record stays. No dice, no compact. Not called from aiTurn.
 *  Not a move. */
export function aiGarrisonThin(
  s: GameState, w: World, p: number, ci: number,
  listed: number, out: { rec: number; slot: number }[],
): { rec: number; slot: number }[] {
  const limit = Math.min(s.cityCount, AI_CITIES);
  if (ci < 0 || ci >= limit) return out;
  const city = s.cities[ci];
  const b = s.ai[p];
  if (!city || !b) return out;
  for (let i = 24; i < listed && i < out.length; i++) {
    const u = out[i]!;
    if (u.rec === -1) continue;
    aiDisbandUnit(s, w, u.rec, u.slot);
    u.rec = -1;
  }
  const turn = s.turn < 2 ? 1 : s.turn;
  if (!(s.options.quickStart && turn < 3) && listed < 2) b.role[ci] = 4;
  return out;
}


/** main.c CheckGroundItemPickup (FUN_100169c0) and GiveItemToHero.
 *  A record with no type 0x1C writes nothing; 0x1D is not a hero.
 *  Item ids 1..22: status 1 at this record's own tile becomes status 3,
 *  carrier is the record, and x, y stay. The id is also written into
 *  the first items slot that is 0, unless that id is already slotted.
 *  A full hero is still a carrier. No sound, no quest, no dice. Not
 *  called from aiTurn or from the movement step. Not a move. */
export function aiGroundPickup(s: GameState, rec: number): boolean {
  const a = s.armies[rec];
  if (!a) return false;
  let hero = false;
  for (let k = 0; k < 4; k++) if ((a.types[k] ?? 0xff) === 0x1c) hero = true;
  if (!hero) return false;
  let picked = false;
  const n = Math.min(s.items.length, 22);
  for (let ii = 0; ii < n; ii++) {
    const it = s.items[ii];
    if (!it || it.status !== ITEM_ST_GROUND || it.x !== a.x || it.y !== a.y) continue;
    it.status = ITEM_ST_CARRIED;
    it.carrier = rec;
    const id = ii + 1;
    if (!a.items.includes(id)) {
      const slot = a.items.indexOf(0);
      if (slot >= 0) a.items[slot] = id;
    }
    picked = true;
  }
  return picked;
}


/** main.c AIHeroHandover (FUN_10016df0) and AIHandoverKind (FUN_10016cc4).
 *  Fewer than two indexes writes nothing. Only the first eight are
 *  used. Movement (6), then flying (5), then gold (7): a count below 2
 *  at the start of the visit gives nothing, and that test is not
 *  repeated inside the visit. Then types 1, 2 and 8 share one count,
 *  one gift per hero per pass to the strictly smallest count, earlier
 *  index on a tie. A received item counts and is not on the give-list.
 *  The carrier changes. A slot that held the id becomes 0 and is not
 *  slid; the receiver's first 0 slot takes it when the giver had the
 *  slot. No dice. Not called from aiTurn. Not a move. */
export function aiHeroHandover(s: GameState, heroes: number[]): void {
  if (heroes.length < 2) return;
  const nh = Math.min(heroes.length, 8);
  const lists: number[][] = [];
  const bat: number[] = [];
  const c5: number[] = [];
  const c6: number[] = [];
  const c7: number[] = [];
  const nItems = Math.min(s.items.length, 22);
  for (let i = 0; i < nh; i++) {
    const row = Array<number>(22).fill(-1);
    let n = 0;
    let b = 0, f = 0, m = 0, g = 0;
    for (let id = 1; id <= nItems; id++) {
      const r = s.items[id - 1];
      if (!r || r.status !== ITEM_ST_CARRIED || r.carrier !== heroes[i]) continue;
      row[n++] = id;
      if (r.type === 1 || r.type === 2 || r.type === 8) b++;
      else if (r.type === 5) f++;
      else if (r.type === 6) m++;
      else if (r.type === 7) g++;
    }
    lists.push(row);
    bat.push(b); c5.push(f); c6.push(m); c7.push(g);
  }
  const moveId = (from: number, to: number, id: number): void => {
    const it = s.items[id - 1];
    if (it) it.carrier = heroes[to]!;
    const giver = s.armies[heroes[from]!];
    if (!giver) return;
    const k = giver.items.indexOf(id);
    if (k < 0) return;
    giver.items[k] = 0;
    const recv = s.armies[heroes[to]!];
    if (!recv) return;
    const slot = recv.items.indexOf(0);
    if (slot >= 0) recv.items[slot] = id;
  };
  const kind = (cnt: number[], type: number): void => {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < nh; i++) {
        if (cnt[i]! < 2) continue;
        for (let j = 0; j < nh; j++) {
          if (j === i || cnt[j] !== 0) continue;
          const row = lists[i]!;
          for (let k = 0; k < 22; k++) {
            const id = row[k]!;
            if (id <= 0) continue;
            const r = s.items[id - 1];
            if (!r || r.type !== type) continue;
            moveId(i, j, id);
            row[k] = -1;
            cnt[i]!--;
            cnt[j]!++;
            changed = true;
            break;
          }
        }
      }
    }
  };
  kind(c6, 6);
  kind(c5, 5);
  kind(c7, 7);
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 0; i < nh; i++) {
      if (bat[i] === 0) continue;
      let m = -1;
      let c = bat[i]!;
      for (let j = 0; j < nh; j++) {
        if (j !== i && bat[j]! < c) { m = j; c = bat[j]!; }
      }
      if (m === -1) continue;
      const row = lists[i]!;
      for (let k = 0; k < 22; k++) {
        const id = row[k]!;
        if (id <= 0) continue;
        const r = s.items[id - 1];
        if (!r) continue;
        const ty = r.type;
        if (ty !== 1 && ty !== 2 && ty !== 8) continue;
        moveId(i, m, id);
        row[k] = -1;
        bat[i]!--;
        bat[m]!++;
        changed = true;
        break;
      }
    }
  }
}


/** main.c AIGarrison (FUN_10010b30), the hero gather before AIHeroHandover.
 *  Up to eight records, highest index below 100 first. Kept when the
 *  owner is this side, the lead slot is not 0xFF, x is at least 0, the
 *  record stands in the city's 2x2, and some slot is 0x1C. 0x1D is not
 *  a hero. A missing block or city returns nothing. No pickup, no
 *  handover, no dice. Not called from aiTurn. Not a move. */
export function aiGarrisonHeroes(s: GameState, p: number, ci: number): number[] {
  const limit = Math.min(s.cityCount, AI_CITIES);
  if (ci < 0 || ci >= limit) return [];
  const city = s.cities[ci];
  const b = s.ai[p];
  if (!city || !b) return [];
  const cx = city.x, cy = city.y;
  const out: number[] = [];
  const n = Math.min(s.armies.length, 100);
  for (let i = n - 1; i >= 0 && out.length < 8; i--) {
    const a = s.armies[i];
    if (!a || a.owner !== p) continue;
    if ((a.types[0] ?? 0xff) === 0xff) continue;
    if (a.x < 0) continue;
    if (a.x < cx || a.x > cx + 1 || a.y < cy || a.y > cy + 1) continue;
    let hero = false;
    for (let k = 0; k < 4; k++) if ((a.types[k] ?? 0xff) === 0x1c) hero = true;
    if (!hero) continue;
    out.push(i);
  }
  return out;
}

/** main.c AIGarrison (FUN_10010b30), the two calls after the list.
 *  A missing block or city does neither. Otherwise a heroRec of at
 *  least 0 is aiGroundPickup and no other record is. heroes above 1
 *  then hands that side's aiGarrisonHeroes over. The count is the
 *  caller's hero-slot count, not the gathered length. Pickup is first,
 *  so an item just taken can move. No role write, no dice of its own.
 *  Not called from aiTurn. Not a move. */
export function aiGarrisonItems(
  s: GameState, p: number, ci: number, heroRec: number, heroes: number,
): void {
  const limit = Math.min(s.cityCount, AI_CITIES);
  if (ci < 0 || ci >= limit) return;
  const city = s.cities[ci];
  const b = s.ai[p];
  if (!city || !b) return;
  if (heroRec >= 0) aiGroundPickup(s, heroRec);
  if (heroes > 1) aiHeroHandover(s, aiGarrisonHeroes(s, p, ci));
}

/** main.c AIExploredNear (FUN_1001f174). Hidden Map off does not read
 *  the fog. Otherwise some tile of the 3x3, inside the map, is explored
 *  for this side. */
export function aiExploredNear(s: GameState, p: number, x: number, y: number): boolean {
  if (!s.options.hiddenMap) return true;
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const tx = x + dx, ty = y + dy;
      if (tx < 0 || ty < 0 || tx >= MAP_W || ty >= MAP_H) continue;
      if (fogBit(s.fogExplored, p, tx, ty)) return true;
    }
  }
  return false;
}

/** main.c AINearestEnemyUnit (FUN_100186cc). The distance to the nearest
 *  record below index 100 that is not this side, not owner 0x0F, and
 *  not an empty lead. Hidden Map applies AIExploredNear. Starts at 1000
 *  and replaces only on a strictly smaller aiDist, highest index first.
 *  Writes nothing. No dice. Not called from aiTurn. Not a move. */
export function aiNearestEnemy(s: GameState, p: number, x: number, y: number): number {
  let best = 1000;
  const n = Math.min(s.armies.length, 100);
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i];
    if (!a || a.owner === 0x0f || a.owner === p) continue;
    if ((a.types[0] ?? 0xff) === 0xff) continue;
    if (!aiExploredNear(s, p, a.x, a.y)) continue;
    const d = aiDist(x, y, a.x, a.y);
    if (d < best) best = d;
  }
  return best;
}

/** main.c AINearestCityDist (FUN_1001acdc). The distance to the nearest
 *  real city (sType < 2 and corner terrain 10) from the last index below
 *  min(cityCount, 140). Owner -1 keeps every remaining city. Any other
 *  owner keeps a city only when its owner, mapped to 0x0F outside 0..7,
 *  matches, so a stored 8 matches 0x0F and does not match 8. aiDist is
 *  to the city's corner. Starts at 10000 and replaces only on a strictly
 *  smaller distance, highest index first. Writes nothing. No dice. Not
 *  called from aiTurn. Not AICityAt. Not a move. */
export function aiNearestCity(s: GameState, w: World, x: number, y: number, owner: number): number {
  let best = 10000;
  const n = Math.min(s.cityCount, AI_CITIES);
  for (let ci = n - 1; ci >= 0; ci--) {
    const c = s.cities[ci];
    if (!c || c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;
    if (owner !== -1) {
      const o = c.owner >= 0 && c.owner < 8 ? c.owner : 0x0f;
      if (o !== owner) continue;
    }
    const d = aiDist(x, y, c.x, c.y);
    if (d < best) best = d;
  }
  return best;
}

/** main.c AICityAttackable (FUN_100121f8). A missing city, and an owner
 *  outside 0..7, are 0x0F, and 0x0F is attackable. No sType check and no
 *  terrain check. me outside 0..7 does not read diplomacy and returns
 *  false for a player-owned city. Living sides other than me are walked
 *  from 7 down to 0; effective state 2 adds a war and lastWar becomes
 *  that side. State 2 is attackable. State 1 needs ai[me].flags bit 0.
 *  State 0 needs that bit and either no wars or lastWar == owner. Any
 *  other state is not. A missing block has flags 0. Writes nothing.
 *  No dice. Not called from aiTurn. Not a move. */
export function aiCityAttackable(s: GameState, me: number, ci: number): boolean {
  const c = s.cities[ci];
  const raw = c ? c.owner : 0x0f;
  const owner = raw >= 0 && raw < 8 ? raw : 0x0f;
  if (owner === 0x0f) return true;
  if (me < 0 || me > 7) return false;
  let wars = 0;
  let lastWar = -1;
  for (let p = 7; p >= 0; p--) {
    if (p === me || !s.players[p]?.alive) continue;
    if ((s.diplomacy[me * 8 + p]! & 3) === 2) { wars++; lastWar = p; }
  }
  const st = s.diplomacy[me * 8 + owner]! & 3;
  const flags = s.ai[me]?.flags ?? 0;
  if (st === 2) return true;
  if (st === 1) return (flags & 1) !== 0;
  if (st === 0 && (wars === 0 || (wars === 1 && lastWar === owner)) && (flags & 1) !== 0) return true;
  return false;
}

/** main.c AISiteAt (FUN_1002bef8). The merged table from index 0 up to
 *  but not including min(cities.length, 140). main.c walks AICityCount()
 *  after the ruin load has included sites; the web's cityCount does not,
 *  so a site past cityCount still counts. sType >= 2 and the exact x, y.
 *  A city does not count. The lowest index wins. None is -1. Index 140
 *  is not a record. Writes nothing. No dice. Not called from aiTurn.
 *  Not a move. Not AICityAt. */
export function aiSiteAt(s: GameState, x: number, y: number): number {
  const n = Math.min(s.cities.length, 140);
  for (let i = 0; i < n; i++) {
    const c = s.cities[i];
    if (!c || c.sType < 2) continue;
    if (c.x === x && c.y === y) return i;
  }
  return -1;
}

/** PPC FUN_10015904. Temples strictly before si, capped at 4. Kind 1
 *  (record+0x18), not sType 2. The walk is min(cities.length, 140),
 *  and si itself does not count. A query the walk never reaches,
 *  including a negative one, is -1. main.c's sType count is not this.
 *  Writes nothing. No dice. Not called from aiTurn. Not FUN_10015980.
 *  Not a move. */
export function aiTempleRank(s: GameState, si: number): number {
  const n = Math.min(s.cities.length, 140);
  let rank = 0;
  for (let i = 0; i < n; i++) {
    if (i === si) return rank;
    const c = s.cities[i];
    if (c && c.site.kind === 1 && rank < 4) rank++;
  }
  return -1;
}


/** PPC FUN_10015030. May this hero go for this site. A turn below 2
 *  counts as 1. Range is 2*turn+10, or 2*turn+22 when site.hard is
 *  nonzero, then 2*turn when ai[me].passive is nonzero. A missing
 *  block is not passive. The distance (aiDist) must be strictly
 *  smaller. Hidden Map off does not read the fog; on, the 3x3 must
 *  be explored. The corner terrain must be 11. Kind 1 (record+0x18)
 *  is allowed with tileFlags bit 0x40 set. Any other kind needs that
 *  bit clear. main.c's sType-2 temple and searchable/kind-0 search
 *  are not this. Writes nothing. No dice. Not called from aiTurn.
 *  Not a move. */
export function aiRuinValid(s: GameState, w: World, me: number, si: number, heroRec: number): boolean {
  if (me < 0 || me > 7) return false;
  const site = si >= 0 && si < s.cities.length ? s.cities[si] : undefined;
  const hero = heroRec >= 0 && heroRec < s.armies.length ? s.armies[heroRec] : undefined;
  if (!site || !hero) return false;
  const turn = s.turn < 2 ? 1 : s.turn;
  let range = turn * 2 + 10;
  if (site.site.hard) range = turn * 2 + 22;
  if (s.ai[me]?.passive) range = turn * 2;
  if (aiDist(site.x, site.y, hero.x, hero.y) >= range) return false;
  if (!aiExploredNear(s, me, site.x, site.y)) return false;
  const x = site.x, y = site.y;
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  if (terrainAt(s, w, x, y) !== 11) return false;
  if (site.site.kind === 1) return true;
  return (s.tileFlags[y * MAP_W + x]! & 0x40) === 0;
}


/** PPC FUN_100164e4's type-3 clear, not the send. A missing hero, a
 *  missing order word, or a type other than 3 writes nothing. A type
 *  of 3 that aiRuinValid accepts also writes nothing: FUN_10015554
 *  stays out. Otherwise records below index 100, from the top down,
 *  whose owner byte is me, whose tile is the hero's, and whose type
 *  is 3, lose the type and target bits 0-6. Target bit 7 stays.
 *  Both destination fields become -1. Front, flags, group, and home
 *  stay. The target passed to aiRuinValid is bits 0-6. Writes no
 *  other field. No dice. Not called from aiTurn. Not a move. */
export function aiDropInvalidRuin(s: GameState, w: World, me: number, heroRec: number): void {
  const hero = heroRec >= 0 && heroRec < s.armies.length ? s.armies[heroRec] : undefined;
  const ho = hero ? s.aiOrders[heroRec] : undefined;
  if (!hero || !ho || ho.type !== 3) return;
  if (aiRuinValid(s, w, me, ho.target & 0x7f, heroRec)) return;
  const n = Math.min(s.armies.length, 100);
  for (let i = n - 1; i >= 0; i--) {
    const a = s.armies[i];
    const o = s.aiOrders[i];
    if (!a || !o || a.owner !== me || a.x !== hero.x || a.y !== hero.y || o.type !== 3) continue;
    o.type = 0;
    o.target &= 0x80;
    o.destX = -1;
    o.destY = -1;
  }
}


/** PPC FUN_10015c48. A ground item this side may go for. Status must
 *  be 1. A coordinate outside 0..111 x 0..155 is false. Hidden Map off
 *  does not read the fog; on, the 3x3 must be explored. Terrain 10 is
 *  allowed only when cityAt's city has owner byte me. A missing city
 *  is not this side. Any other terrain is false only when tileFlags
 *  bit 0x10 is set and the owner nibble is not me. main.c's army-table
 *  walk is not this. Writes nothing. No dice. Not called from aiTurn.
 *  Not a pick. Not a move. */
export function aiItemReachable(s: GameState, w: World, me: number, itemId: number): boolean {
  const it = itemId >= 0 && itemId < s.items.length ? s.items[itemId] : undefined;
  if (!it || it.status !== 1) return false;
  const x = it.x, y = it.y;
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return false;
  if (!aiExploredNear(s, me, x, y)) return false;
  if (terrainAt(s, w, x, y) === 10) {
    const ci = cityAt(s, x, y);
    const city = ci >= 0 ? s.cities[ci] : undefined;
    return !!city && city.owner === me;
  }
  const flags = s.tileFlags[y * MAP_W + x] ?? 0;
  if ((flags & 0x10) !== 0 && (flags & 0x0f) !== me) return false;
  return true;
}


/** PPC FUN_10015dc8. The ground item this hero may go for. A missing
 *  slot returns item -1 and no distance. Status 3 carried by this
 *  record is counted from item 21 down; three or more return item -1
 *  and do not report a distance. Otherwise the range is 25 for order
 *  type 0 and 5 otherwise. Items from 21 down that aiItemReachable
 *  accepts, and that no other of the six slots has claimed with a
 *  type-2 order (target bits 0-6), replace a best of 100 only when
 *  the aiDist is within the range and strictly smaller. main.c's
 *  distance write on the full-hands path is not this. Writes nothing.
 *  No dice. Not called from aiTurn. Not a move. */
export function aiHeroPickItem(
  s: GameState, w: World, me: number, recs: number[], idx: number,
): { item: number; dist: number | null } {
  const heroRec = idx >= 0 && idx < 6 ? recs[idx] : undefined;
  const hero = heroRec !== undefined && heroRec >= 0 && heroRec < s.armies.length ? s.armies[heroRec] : undefined;
  if (heroRec === undefined || heroRec < 0 || !hero) return { item: -1, dist: null };
  const n = Math.min(s.items.length, 22);
  let carried = 0;
  for (let i = n - 1; i >= 0; i--) {
    const it = s.items[i];
    if (it && it.status === 3 && it.carrier === heroRec) carried++;
  }
  if (carried >= 3) return { item: -1, dist: null };
  const range = s.aiOrders[heroRec]?.type === 0 ? 25 : 5;
  let item = -1;
  let dist = 100;
  for (let id = n - 1; id >= 0; id--) {
    if (!aiItemReachable(s, w, me, id)) continue;
    let free = true;
    for (let j = 5; j >= 0; j--) {
      if (j === idx) continue;
      const r = j < recs.length ? recs[j] : -1;
      if (r === undefined || r < 0) continue;
      const o = s.aiOrders[r];
      if (o && o.type === 2 && (o.target & 0x7f) === id) free = false;
    }
    if (!free) continue;
    const it = s.items[id]!;
    const d = aiDist(it.x, it.y, hero.x, hero.y);
    if (d <= range && d < dist) { item = id; dist = d; }
  }
  return { item, dist };
}


/** PPC FUN_100161fc. Chooses among picks the caller already made.
 *  Always rolls dice(1, 20, 20) twice. Choice is 1 when temple is
 *  not -1, else 0, and the best score starts at 0. The temple score
 *  is that first roll minus templeDist plus 100. The ruin score is
 *  the second roll minus ruinDist plus 100, and it replaces only when
 *  ruin is not -1 and the score is strictly greater. The city and
 *  item dice, both dice(1, 20, 0), run only when citySlot is -1, the
 *  block is missing, the slot is outside 0..139, or unitCount's low
 *  byte is greater than 4. A byte of 4 rolls neither. The item score
 *  is not kept. FUN_10015f98 stays out. Writes nothing. Not called
 *  from aiTurn. Not a move. */
export function aiHeroChoose(
  s: GameState, me: number, citySlot: number,
  picks: { temple: number; templeDist: number; ruin: number; ruinDist: number; city: number; cityDist: number; item: number; itemDist: number },
): number {
  const templeRoll = dice(s, 1, 20, 20);
  const ruinRoll = dice(s, 1, 20, 20);
  let choice = picks.temple !== -1 ? 1 : 0;
  let best = 0;
  if (picks.temple !== -1) best = templeRoll - picks.templeDist + 100;
  const ruinScore = ruinRoll - picks.ruinDist + 100;
  if (picks.ruin !== -1 && best < ruinScore) {
    choice = 3;
    best = ruinScore;
  }
  const block = me >= 0 && me < s.ai.length ? s.ai[me] : undefined;
  const open = citySlot === -1 || !block || citySlot < 0 || citySlot > 139 || ((block.unitCount[citySlot] ?? 0) & 0xff) > 4;
  if (open) {
    const cityRoll = dice(s, 1, 20, 0);
    if (picks.city !== -1 && best < cityRoll - picks.cityDist + 100) {
      choice = 4;
      best = cityRoll - picks.cityDist + 100;
    }
    const itemRoll = dice(s, 1, 20, 0);
    if (picks.item !== -1 && best < itemRoll - picks.itemDist + 100) choice = 2;
  }
  return choice;
}

/** main.c AIIdealGarrison (PPC FUN_1000fe90). The ideal garrison of a real city
 *  from the neighbour table: a neighbour that is a real city (PPC FUN_1001132c:
 *  sType < 2 and terrain 10), whose signed owner byte is neither 0x0F nor this
 *  side, is foreign; a foreign neighbour is at war when the diplomacy word's
 *  bits 26-27 (the web's byte bits 0-1) are 2. Any war is 8; two or more
 *  foreign is 4; one is 3; none is 2. The row is read verbatim: a stale 0xFF
 *  slot outside cityCount is not a city, and the PPC's diplomacy read runs for
 *  any owner nibble that survives the filter. Writes nothing. No dice. Not
 *  called from aiTurn. Not AIGarrisonSort's g. */
export function aiIdealGarrison(s: GameState, w: World, p: number, ci: number): number {
  const { idx } = aiNeighbours(s, ci);
  let foreign = 0;
  let war = 0;
  for (let k = AI_NB - 1; k >= 0; k--) {
    const nb = idx[k]!;
    if (nb === 0xff) continue;
    const c = s.cities[nb];
    if (!c || c.sType >= 2 || terrainAt(s, w, c.x, c.y) !== 10) continue;   // AIIsCity
    const o = (c.owner << 24) >> 24;                                       // the signed byte
    if (o === 0x0f || o === p) continue;
    foreign++;
    if (o >= 0 && o < 8 && (s.diplomacy[p * 8 + o]! & 3) === 2) war++;     // bits 26-27 of the word
  }
  if (war !== 0) return 8;
  if (foreign >= 2) return 4;
  return foreign !== 0 ? 3 : 2;
}

/** main.c AIGarrisonSurplus (PPC FUN_1001072c). Disbands a long-held city's
 *  garrison down to the adjusted ideal. ideal starts at aiIdealGarrison; a
 *  live foreign unit within 9 of the corner adds 4 (FUN_100186cc, hidden map
 *  keeps only explored stacks); the poor treasury (incomeAt < upkeepAt) takes
 *  4, not below 2. total, heroes and spec count the list's rec slots. The
 *  PPC's gate (main.c's `heroes != 0 && total <= 15` is not it): with no
 *  hero at all, or a total above 15, a spec (flag 4) lifts the ideal to 4,
 *  and the disband runs only when the ideal is below the total. Each pass
 *  scores the PPC's eligible slots — heroes never, a strength of 4 or more
 *  only when poor (the PPC's stat-3 byte) — and the score adds 1 at stat 4
 *  above 399 and 799, 1 at stat 3 above 11 and 15, 1 each for stats 16,
 *  17|18, 12|11|10, 9, 5, and 2 for stat 14, and loses 1 at stat 2 above
 *  5, 10 and 15 — with one Dice(1,2,0) rolled per scored slot, inside the
 *  scan. The strictly smallest score wins; an equal score keeps the earlier
 *  pick (higher slot index). The pick's own entry is then disbanded at its
 *  slot (FUN_1000fc38; the PPC's records are one unit, so main.c's
 *  translation passes out[worst].slot) and only that entry is marked -1.
 *  A sibling entry of the same record re-reads its slot after the slide;
 *  one the slide emptied reads 0xFF — AITypeFlag 0 and UnitStatLE 0, so it
 *  skips the strength gate and scores just the die — and can win a pass.
 *  The break test (the total, never re-read, at most the ideal plus the
 *  removed — the PPC's iVar13 <= iVar3 + iVar12) runs after the scan and
 *  before the disband, so the final pass's winning die can roll for
 *  nothing. No compact, no move of a live record, and no roll anywhere
 *  else (End Turn's 29 stays when the caller's sites stay). Not called
 *  from aiTurn. */
export function aiGarrisonSurplus(
  s: GameState, w: World, p: number, ci: number,
  out: { rec: number; slot: number }[],
): void {
  const block = s.ai[p];
  const city = ci >= 0 && ci < Math.min(s.cityCount, AI_CITIES) ? s.cities[ci] : undefined;
  if (!block || !city) return;
  let ideal = aiIdealGarrison(s, w, p, ci);                    // PPC FUN_1000fe90
  const near = aiNearestEnemy(s, p, city.x, city.y);           // PPC FUN_100186cc(x, y, -1)
  if (near < 10) ideal += 4;
  if (block.incomeAt < block.upkeepAt) {                       // DAT_3bc00000 < DAT_2c9d0000
    ideal -= 4;
    if (ideal < 2) ideal = 2;
  }
  let total = 0;
  let heroes = 0;
  let spec = 0;
  for (let i = out.length - 1; i >= 0; i--) {
    const u = out[i]!;
    if (u.rec === -1) continue;
    const a = s.armies[u.rec];
    if (!a) continue;
    const t = a.types[u.slot] ?? 0xff;
    if (t === 0x1c) heroes++;
    if (aiTypeFlag(w, t, 4) !== 0) spec++;
    total++;
  }
  let removed = 0;
  if (heroes === 0 || total > 15) {                            // PPC: sVar10 == 0 || 0xf < iVar13
    if (spec !== 0 && ideal < 4) ideal = 4;                    // local_3e = 4
    if (ideal >= total) return;
    const poor = block.incomeAt < block.upkeepAt;              // the PPC re-reads it per slot; fixed within the call
    for (;;) {
      let worst = -1;
      let worstScore = 10000;
      for (let i = out.length - 1; i >= 0; i--) {
        const u = out[i]!;
        if (u.rec === -1) continue;
        const a = s.armies[u.rec];
        if (!a) continue;
        const t = a.types[u.slot] ?? 0xff;                     // a slide-emptied slot reads 0xFF
        if (t !== 0xff && (t === 0x1c || aiTypeFlag(w, t, 4) !== 0)) continue;
        const str = a.strength[u.slot] ?? 0;                   // the PPC's +8 of the entry's slot
        if (!poor && t !== 0xff && str >= 4) continue;
        let sc = str;
        const st = t !== 0xff ? w.units[t]?.stats : undefined; // main.c UnitStatLE(0xFF) is 0: no adjustments
        if (st && st[S.PRICE]! > 399) sc++;
        if (st && st[S.PRICE]! > 799) sc++;
        if (st && st[S.MOVE]! > 11) sc++;
        if (st && st[S.MOVE]! > 15) sc++;
        if (st && st[16]) sc++;
        if (st && (st[17] || st[18])) sc++;
        if (st && (st[12] || st[11] || st[10])) sc++;
        if (st && st[9]) sc++;
        if (st && st[5]) sc++;
        if (st && st[14]) sc += 2;
        if (st && (st[2] ?? 0) > 5) sc--;
        if (st && (st[2] ?? 0) > 10) sc--;
        if (st && (st[2] ?? 0) > 15) sc--;
        sc += dice(s, 1, 2, 0);                                // FUN_1005f230(1,2,0), inside the scan
        if (sc < worstScore) { worst = i; worstScore = sc; }
      }
      if (total <= ideal + removed || worst === -1) break;     // iVar13 is never re-read
      const u = out[worst]!;
      aiDisbandUnit(s, w, u.rec, u.slot);                      // FUN_1000fc38(rec, 0): the entry's slot
      u.rec = -1;                                              // main.c 28781: only this entry
      removed++;
    }
  }
}

/** main.c AIGarrison (FUN_10010b30): the whole pass, composed from the
 *  helpers in the PPC's order — the collect, the hold returns, the
 *  rewrite, the sort, the surplus, the thin. prevCount is the stored
 *  unitCount read before the collect resets it (main.c 28840). The
 *  rewrite is PPC_0001.c 8628-8641: poolCount cleared, then a role of
 *  4, 5 or 8 is set again from the count this pass listed against
 *  AIIdealGarrison — below 2 is 4, below the ideal is 5, at or above it
 *  is 8. Any other role stays; main.c 28896-28900 is the same three
 *  lines. The surplus runs only when the city was held more than 8
 *  turns and the role is 4, 5, 6 or 8 (main.c 28902-28904; the PPC's
 *  block sits at the same place and is gated the same way). The pickup,
 *  the handover, the compact and the placement stay out. Not called
 *  from aiTurn. Not a move. */
export function aiGarrison(s: GameState, w: World, p: number, ci: number): void {
  const b = s.ai[p];
  const city = ci >= 0 && ci < Math.min(s.cityCount, AI_CITIES) ? s.cities[ci] : undefined;
  if (!b || !city) return;
  const prevCount = b.unitCount[ci] ?? 0;                     // main.c 28840, before the reset
  const got = aiGarrisonList(s, w, p, ci);
  if (!got.ok) return;
  if (
    aiGarrisonHold(s, w, p, ci, false, prevCount, got.list.length, got.ordered, got.heroes, got.disbanded)
  ) return;
  b.poolCount[ci] = 0;                                        // PPC 8628
  const r = b.role[ci] ?? 0;
  if (r === 4 || r === 5 || r === 8) {                        // PPC 8629-8641
    const ideal = aiIdealGarrison(s, w, p, ci);
    b.role[ci] = got.list.length < 2 ? 4 : got.list.length < ideal ? 5 : 8;
  }
  const { kept, order } = aiGarrisonSort(s, w, p, ci, got.list);
  if (b.turnsOwned[ci]! > 8 && (r === 4 || r === 5 || r === 6 || r === 8)) {   // main.c 28902
    aiGarrisonSurplus(s, w, p, ci, order);
  }
  aiGarrisonThin(s, w, p, ci, order.length, order);
  void kept;
}

/** main.c AIStepHiddenRoles (PPC FUN_10020ec4, step 12, hidden map): cities with a seen 4x4
 *  surround count as explored (FUN_1001f958); an interior city (role 2) with an explored neutral
 *  neighbour expands again (role 3). */
export function aiStepHiddenRoles(s: GameState, w: World, p: number): void {
  if (!s.options.hiddenMap) return;
  const b = s.ai[p]!;
  const n = Math.min(s.cityCount, AI_CITIES);
  for (let ci = n - 1; ci >= 0; ci--) {
    if (!(b.cflags[ci]! & 1)) continue;
    const c = s.cities[ci]!;
    let seen = false;
    for (let dx = -1; dx <= 2; dx++) for (let dy = -1; dy <= 2; dy++) if (fogBit(s.fogExplored, p, c.x + dx, c.y + dy)) seen = true;
    if (seen) b.cflags[ci] = b.cflags[ci]! & ~1;
  }
  for (let ci = n - 1; ci >= 0; ci--) {
    if (b.role[ci] !== 2) continue;
    const nb = aiNeutralNeighbours(s, w, p, ci).idx;
    for (let k = 5; k >= 0; k--) if (nb[k] !== 0xff && !(b.cflags[nb[k]!]! & 1)) { b.role[ci] = 3; break; }
  }
}

/** main.c AIRolesNoNeutral (PPC FUN_1001ab94, hidden map, before production): an expanding city
 *  (role 3) whose neutral neighbours are all unexplored becomes interior (role 2). */
export function aiRolesNoNeutral(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || s.cities[ci]!.owner !== p || b.role[ci] !== 3) continue;
    const nb = aiNeutralNeighbours(s, w, p, ci);
    if (nb.found === 0) continue;
    let any = false;
    for (let k = 5; k >= 0; k--) {
      const c = nb.idx[k]!;
      if (c === 0xff) continue;
      const o = s.cities[c]!.owner;
      if ((o < 0 || o > 7) && !(b.cflags[c]! & 1)) any = true;
    }
    if (!any) b.role[ci] = 2;
  }
}

/** main.c AIStepHeroCities (PPC FUN_10014d14, step 14): a city with a hero (cflags 0x20), not
 *  staging, whose strike tile holds a stack with no orders: a hero with a flyer sets off at once
 *  (AIExpedition); a hero alone asks an idle city for flyers (role 13). */
export function aiStepHeroCitiesFull(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  const b = s.ai[p]!;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci) || s.cities[ci]!.owner !== p) continue;
    if (!(b.cflags[ci]! & 0x20) || b.role[ci] === 7) continue;
    const c = s.cities[ci]!;
    const st = aiStackAt(s, p, c.x + 1, c.y, 0, 0, 0);
    if (st.units === 0) continue;
    const r = aiExpedition(s, w, p, st.recs, ev);
    if (r === 1 && !aiCityProducing(s, w, ci)) b.role[ci] = 13;
  }
}

/** main.c AIStepProduction (PPC FUN_1000d384, step 17) complete: the feeders back to role 8
 *  (FUN_1000fac4) and re-picked per active front, the hidden map's AIRolesNoNeutral, then the
 *  per-city choice (aiStepProduction). */
export function aiStepProductionFull(s: GameState, w: World, p: number): void {
  const b = s.ai[p]!;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--)
    if (realCity(s, w, ci) && s.cities[ci]!.owner === p && b.role[ci] === 6) { b.role[ci] = 8; s.cities[ci]!.vector = -1; }
  for (let f = 3; f >= 0; f--) if (b.fronts[f]!.active) aiPickFeeders(s, w, p, f);
  if (s.options.hiddenMap) aiRolesNoNeutral(s, w, p);
  aiStepProduction(s, w, p);
}

/** main.c ExecuteAITurn (PPC dispatcher FUN_1000c9c8 .. FUN_1000d808): the block, the orders,
 *  the turn totals, then the twenty steps in the original's order with its progress values
 *  (AISetProgress), and the cleanup (FUN_1000d808: the stance-drop notoriety). The turn-start hero
 *  offer ran at the side's start of turn (processStartOfTurn, PPC FUN_100651cc step 1). Events:
 *  aiTurn first, aiProgress per step, the moves (aiShow / aiStep), the battles, aiTurnEnd. */
export function aiTurn(s: GameState, w: World, p: number, ev: GameEvent[]): void {
  ev.push({ type: 'aiTurn', player: p });
  // FUN_1000c9c8: blocks never set up (a save from before newGame set them up at Begin Game)
  // -> FUN_1000c724(1) -> FUN_1000c67c: all eight, sides 7..0; a save with some blocks set up
  // keeps main.c's per-side AIInitBlock for the rest
  if (s.ai.every(k => !k?.inited)) aiInitAllBlocks(s);
  else if (!s.ai[p] || !s.ai[p]!.inited) initAIBlock(s, p);
  ensureAIOrig(s, w);
  syncAIOrders(s);
  const b = s.ai[p]!;
  b.incomeAt = playerIncome(s, p);     // main.c AITurnTotals
  b.upkeepAt = playerUpkeep(s, p);
  const progress = (n: number) => ev.push({ type: 'aiProgress', player: p, progress: n });
  copyAIAllyFlag(s, p);                // sAIAllyFlag[p] = allyHumans, before step 0
  aiStep0(s, w, p);                    // step 0 (FUN_1000c9c8)
  progress(10);
  aiStepDiplomacy(s, w, p);            // step 1 (FUN_1000cafc): FUN_10011804
  syncAIOrders(s);
  aiStepHeroes(s, w, p, ev);           //   and FUN_100164e4
  syncAIOrders(s);
  progress(15);
  if (s.options.hiddenMap) aiStepRelease(s, w, p, ev);   // step 2 (FUN_1000cb54): FUN_10013774
  syncAIOrders(s);
  progress(20);
  aiStepExpeditions(s, w, p, ev);      // step 3 (FUN_1000cbb8): FUN_10014214
  syncAIOrders(s);
  progress(25);
  aiStepAttackGroups(s, w, p, ev);     // step 4 (FUN_1000cc08): FUN_1001d014
  syncAIOrders(s);
  progress(30);
  aiStepExecute(s, w, p, ev);          // step 5 (FUN_1000cc58): FUN_10013484
  syncAIOrders(s);
  progress(40);
  aiStepRedispatch(s, w, p, false, ev);   // step 6 (FUN_1000cca8): FUN_1001497c
  syncAIOrders(s);
  progress(45);
  aiStep7(s, w, p);                    // step 7 (FUN_1000ccf8): FUN_1001f9e4
  progress(50);
  aiStepGarrisons(s, w, p, ev);        // step 8 (FUN_1000cd54): FUN_100114d4
  syncAIOrders(s);
  progress(55);
  aiStepExpand(s, w, p, ev);           // step 9 (FUN_1000cda4): FUN_1001aa9c
  syncAIOrders(s);
  progress(60);
  aiStepExecute(s, w, p, ev);          // step 10 (FUN_1000cdf4): FUN_10013484
  syncAIOrders(s);
  progress(65);
  aiStepRaids(s, w, p, ev);            // step 11 (FUN_1000ce44): FUN_10013040
  syncAIOrders(s);
  aiStepHiddenRoles(s, w, p);          // step 12 (FUN_1000ce88): FUN_10020ec4
  aiStepOpenFront(s, w, p);            // step 13 (FUN_1000ced8): FUN_1000f410
  progress(70);
  aiStepHeroCitiesFull(s, w, p, ev);   // step 14 (FUN_1000cf28): FUN_10014d14
  syncAIOrders(s);
  progress(75);
  aiStepBuyProduction(s, w, p);        // step 15 (FUN_1000d2e8): FUN_1000d1a4
  progress(80);
  aiStepRedispatch(s, w, p, true, ev);    // step 16 (FUN_1000d334): FUN_10014bcc
  syncAIOrders(s);
  progress(85);
  aiStepProductionFull(s, w, p);       // step 17 (FUN_1000d654): FUN_1000d384
  progress(90);
  aiStepVectoring(s, w, p);            // step 18 (FUN_1000d7bc): FUN_1000d6a0
  progress(95);
  syncAIOrders(s);                     // step 19 (FUN_1000d808)
  notorietyOnStanceDrop(s, p);         // FUN_10027448
  ev.push({ type: 'aiTurnEnd', player: p });
}

import { aiStepDiplomacy } from './aiDiplo';
import { aiStepHeroes } from './aiHeroes';
import { aiExpedition, aiStepExpeditions, aiStepRelease } from './aiRoam';
import { aiPickFeeders, aiStepAttackGroups, aiStepOpenFront, aiStepRaids, aiStepVectoring } from './aiFront';
import { aiStepExecute, aiStepRedispatch } from './aiExec';
import { aiStepExpand, aiStepGarrisons } from './aiExpand';
import { aiQuestCityHook } from './aiHeroes';
