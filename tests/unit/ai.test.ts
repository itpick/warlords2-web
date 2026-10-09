import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { aiApplyProduction, aiBuyFlyerSlot, aiChooseProduction, aiCityGoodSlot, aiCityProducing, aiClaimOrphan, aiSetProduction, aiHeroCensus, aiMayAllyHuman, aiPickCityForType, aiPickTypeToBuy, aiStackAt, aiStackAtAny, aiStepHeroCities, aiNewGroup, aiOrderDest, aiSetOrders, aiClearOrders, aiRetarget, aiDisbandUnit, aiDisbandStack, aiGarrisonHold, aiGarrisonList, aiGarrisonThin, aiGroundPickup, aiHeroHandover, aiGarrisonHeroes, aiGarrisonItems, aiNearestEnemy, aiNearestCity, aiCityAttackable, aiSiteAt, aiTempleRank, aiRuinValid, aiDropInvalidRuin, aiItemReachable, aiHeroPickItem, aiHeroChoose, aiGarrisonSort, aiGarrisonStrike, aiStackHasHero, aiStackLead, aiStackMinMP, aiStackUnits, aiStepBuyProduction, aiStep0, aiStep7, aiStepProduction, aiTurn, aiTypeFlag, aiWeakestSlot, aiIdealGarrison, aiGarrisonSurplus, aiInitAllBlocks, blankAIBlocks, blankAIOrig, clearAIOrder, copyAIAllyFlag, ensureAIOrig, initAIBlock, notorietyOnStanceDrop, syncAIOrders } from '../../src/engine/ai';
import { FOG_BYTES_PER_PLAYER, FOG_MAP_W, fogBit, fogReveal } from '../../src/engine/fog';
import { terrainAt } from '../../src/engine/terrain';
import type { World } from '../../src/data/world';
import { aiDist } from '../../src/engine/move';
import { S } from '../../src/data/units';
import { MAP_H, MAP_W } from '../../src/data/scenario';
import { cityAt, removeArmy } from '../../src/engine/armies';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { dice } from '../../src/engine/rng';
import { aiNeighbourEnsure } from '../../src/engine/aiNb';
import { turn1, END_TURN_T1_CALLS } from '../util/game';
import { aiSetupZones } from '../../src/engine/init';
import { razeCity } from '../../src/engine/victory';
import type { AIOrder, GameState } from '../../src/engine/state';

const biases = (s: GameState, p: number) => {
  const b = s.ai[p]!;
  return [b.biasA, b.biasB, b.biasC, b.biasD];
};

describe('AIInitBlock (FUN_10020ae8 / FUN_10020640)', () => {
  test('a Knight rolls biasA, biasD, biasB as Dice(1,4) and nothing else', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.rng = 1; t.rngCalls = 0;
    t.players[1]!.level = 0; t.players[1]!.human = false;
    // roll order is biasA, biasD, biasB; biasC stays 0
    const again = { rng: 1, rngCalls: 0 };
    const a = dice(again, 1, 4, 0), d = dice(again, 1, 4, 0), b = dice(again, 1, 4, 0);
    initAIBlock(t, 1);
    const k = t.ai[1]!;
    expect(t.rngCalls).toBe(3);
    expect(t.rng).toBe(again.rng);
    expect([k.biasA, k.biasB, k.biasC, k.biasD]).toEqual([a, b, 0, d]);
    expect(k.pPersonality).toBe(30);
    expect(k.passive).toBe(1);
    expect(k.frontCount).toBe(1);
    expect(k.allyHumans).toBe(0);
    expect(k.flags).toBe(0);
    expect([k.pRaze, k.pPillage, k.pSack, k.pMulCity, k.pPoor, k.warlordRaze, k.dominancePct])
      .toEqual([0, 0, 0, 0, 0, 0, 80]);
    expect(k.lastBoughtType).toBe(-1);
    expect(k.releasedFlyers).toBe(-1);
    expect(k.winSamples).toBe(10);
    expect(k.questCity).toBe(-1);
    expect(k.inited).toBe(true);
    expect(k.role.every(r => r === 0)).toBe(true);
    expect(k.cflags.every(c => c === 0)).toBe(true);
    expect(k.role).toHaveLength(140);
    expect(k.fronts).toHaveLength(4);
    expect(k.fronts.every(f => f.active === 0 && f.minMoves === 8 && f.staging === -1 && f.targetPlayer === -1)).toBe(true);
    expect(k.fronts[0]!.targets).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(k.battleMem).toEqual(Array.from({ length: 6 }, () => [0, 0, 0, 0, 0, 0, 0, 0]));
  });

  test('a Lord rolls Dice(1,4), Dice(1,4), Dice(1,8); a Warlord Dice(1,10), Dice(1,8), Dice(1,6)', () => {
    const { s } = turn1();
    const lord = structuredClone(s);
    lord.rng = 1; lord.rngCalls = 0;
    lord.players[2]!.level = 1; lord.players[2]!.human = false;
    initAIBlock(lord, 2);
    const L = lord.ai[2]!;
    expect(lord.rngCalls).toBe(3);
    expect(L.pPersonality).toBe(20);
    expect(L.passive).toBe(0);
    expect(L.frontCount).toBe(2);
    expect(L.flags).toBe(1);
    expect(L.biasB).toBe(0);
    expect(L.biasA).toBeGreaterThanOrEqual(1); expect(L.biasA).toBeLessThanOrEqual(4);
    expect(L.biasD).toBeGreaterThanOrEqual(1); expect(L.biasD).toBeLessThanOrEqual(4);
    expect(L.biasC).toBeGreaterThanOrEqual(1); expect(L.biasC).toBeLessThanOrEqual(8);
    expect([L.pRaze, L.pPillage, L.pSack, L.pMulCity, L.pLv0, L.dominancePct]).toEqual([5, 10, 20, 1, 5, 35]);

    const war = structuredClone(s);
    war.rng = 1; war.rngCalls = 0;
    war.players[3]!.level = 2; war.players[3]!.human = false;
    initAIBlock(war, 3);
    const W = war.ai[3]!;
    expect(war.rngCalls).toBe(3);
    expect(W.pPersonality).toBe(10);
    expect(W.frontCount).toBe(4);
    expect(W.allyHumans).toBe(1);
    expect(W.flags).toBe(1);
    expect(W.biasD).toBe(0);
    expect(W.biasA).toBeGreaterThanOrEqual(1); expect(W.biasA).toBeLessThanOrEqual(10);
    expect(W.biasB).toBeGreaterThanOrEqual(1); expect(W.biasB).toBeLessThanOrEqual(8);
    expect(W.biasC).toBeGreaterThanOrEqual(1); expect(W.biasC).toBeLessThanOrEqual(6);
    expect([W.pRaze, W.pPillage, W.pSack, W.pMulCity, W.pLv0, W.pPoor, W.warlordRaze, W.dominancePct])
      .toEqual([5, 10, 20, 5, 50, 50, 1, 35]);
  });

  test('a human side is a Warlord whatever its level word is; quick start and the hidden map set the city bytes', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.rng = 1; t.rngCalls = 0;
    t.players[0]!.human = true; t.players[0]!.level = 0;
    initAIBlock(t, 0);
    expect(t.ai[0]!.pPersonality).toBe(10);
    expect(t.ai[0]!.frontCount).toBe(4);
    const q = structuredClone(s);
    q.rng = 1; q.rngCalls = 0;
    q.options.quickStart = true; q.options.hiddenMap = true;
    q.players[1]!.human = false; q.players[1]!.level = 0;
    initAIBlock(q, 1);
    expect(q.ai[1]!.role.every(r => r === 4)).toBe(true);
    expect(q.ai[1]!.cflags.every(c => c === 1)).toBe(true);
  });
});

describe('the blocks are set up once, at Begin Game (PPC FUN_1005a6ac -> FUN_1000c67c)', () => {
  test('every side has its block before the first End Turn, which rolls no personality dice and does not move', () => {
    const { w, s } = turn1();
    for (let p = 0; p < 8; p++) expect(s.ai[p]!.inited).toBe(true);
    expect(s.ai[0]!.pPersonality).toBe(10);           // the human side's block is a Warlord's
    const placed = s.armies.map(a => [a.x, a.y, a.owner]);
    const r = apply(s, { type: 'endTurn' }, w);
    expect(r.state.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
    expect(r.state.players[0]!.gold).toBe(268);
    const ownedReal = (st: GameState, side: number) => {
      let n = 0;
      for (let ci = 0; ci < st.cityCount; ci++) {
        const c = st.cities[ci]!;
        if (c.sType < 2 && terrainAt(st, w, c.x, c.y) === 10 && c.owner === side) n++;
      }
      return n;
    };
    for (let p = 1; p < 8; p++) {
      expect(r.state.ai[p]!.inited).toBe(true);
      expect(r.state.ai[p]!.pPersonality).toBe(30);
      expect(r.state.ai[p]!.frontCount).toBe(1);
      expect(r.state.diplomacy[p * 8 + p]).toBe(0);   // beginner War 0x0A, low nibble cleared
      const nOwn = ownedReal(r.state, p);
      // step 7 is complete: the pass counted when the side owns a city
      expect(r.state.ai[p]!.rolesPassCount).toBe(nOwn > 0 ? 1 : 0);
      expect(r.state.ai[p]!.ownCities).toBe(nOwn);
      for (let ci = 0; ci < r.state.cityCount; ci++) {
        const c = r.state.cities[ci]!;
        if (c.sType < 2 && terrainAt(r.state, w, c.x, c.y) === 10 && c.owner === p) {
          expect(r.state.ai[p]!.turnsOwned[ci]).toBe(1);
        }
      }
    }
    expect(r.state.diplomacy[0]).toBe(0x0A);          // the human's self byte is not this step
    expect(r.state.ai[0]!.inited).toBe(true);
    expect(r.state.aiOrders).toHaveLength(r.state.armies.length);
    // no orders on turn 1 (the Knights stay home); a garrisoned record's home is its city
    expect(r.state.aiOrders.every(o => o.type === 0 && o.destX === -1 && o.destY === -1)).toBe(true);
    expect(r.state.aiOrders.every((o, i) => o.home === 0xff || r.state.cities[o.home]!.owner === r.state.armies[i]!.owner)).toBe(true);
    placed.forEach((xy, i) => expect([r.state.armies[i]!.x, r.state.armies[i]!.y, r.state.armies[i]!.owner]).toEqual(xy));
    const again = apply(r.state, { type: 'endTurn' }, w);
    for (let p = 1; p < 8; p++) {
      expect(biases(again.state, p)).toEqual(biases(r.state, p));
      expect(again.state.ai[p]!.rolesPassCount).toBe(r.state.ai[p]!.rolesPassCount + (ownedReal(again.state, p) > 0 ? 1 : 0));
      for (let ci = 0; ci < again.state.cityCount; ci++) {
        const c = again.state.cities[ci]!;
        if (c.sType < 2 && terrainAt(again.state, w, c.x, c.y) === 10 && c.owner === p)
          expect(again.state.ai[p]!.turnsOwned[ci]).toBe(2);
      }
    }
    // (the second End Turn rolls the computer turns' own dice, not the personality again: the
    // biases above are unchanged)
  });

  test('a save with no block set up gets all eight at the first computer turn (FUN_1000c9c8 -> FUN_1000c724(1)), sides 7..0', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    t.ai = blankAIBlocks();
    const r = apply(t, { type: 'endTurn' }, w).state;
    for (let p = 0; p < 8; p++) expect(r.ai[p]!.inited).toBe(true);   // the human's too: not per side
    const u = structuredClone(t);
    const c = u.rngCalls;
    aiInitAllBlocks(u);
    expect(u.rngCalls - c).toBe(24);                   // three personality dice a block
  });

  test('removeArmy shifts the order of the records above it', () => {
    const { w, s } = turn1();
    const t = apply(s, { type: 'endTurn' }, w).state;
    const i = t.armies.findIndex((a, idx) => a.owner === 1 && a.types[0] !== 0x1c && idx + 1 < t.aiOrders.length);
    expect(i).toBeGreaterThan(0);
    t.aiOrders[i]!.destX = 3;
    t.aiOrders[i + 1]!.destX = 4;
    const before = t.aiOrders.length;
    removeArmy(t, w, i);
    expect(t.aiOrders).toHaveLength(before - 1);
    expect(t.aiOrders[i]!.destX).toBe(4);
  });

  test('a save from before the field decodes as eight uninited blocks', () => {
    const { w, s } = turn1();
    const doc = JSON.parse(encodeSave(s)) as { v: number; state: Record<string, unknown> };
    delete doc.state.ai;
    delete doc.state.aiOrders;
    const back = decodeSave(JSON.stringify(doc), w);
    expect(back.ai).toHaveLength(8);
    expect(back.ai.every(b => !b.inited)).toBe(true);
    expect(back.aiOrders).toEqual([]);
    const played = apply(s, { type: 'endTurn' }, w).state;
    const kept = decodeSave(encodeSave(played), w);
    expect(kept.ai[1]!.inited).toBe(true);
    expect(kept.ai[1]!.biasA).toBe(played.ai[1]!.biasA);
  });
});

test('aiDist is the truncated Euclidean distance, and 0 for a point and itself', () => {
  expect(aiDist(0, 0, 3, 4)).toBe(5);
  expect(aiDist(0, 0, 0, 0)).toBe(0);          // A1-13's 10000 threshold is not invented
  expect(aiDist(10, 10, 10, 12)).toBe(2);
});

test('aiTypeFlag reads stats 16, 17, 18, 19, 13, 15 as a signed low byte', () => {
  const { w, s } = turn1();
  const stats = [S.FLY, S.FOREST, S.HILLS, S.NAVAL, S.ALLY, S.SPECIAL];
  for (let t = 0; t < w.units.length; t++) {
    for (let k = 0; k < 6; k++) {
      const raw = w.units[t]!.stats[stats[k]!]! & 0xff;
      const signed = (raw << 24) >> 24;
      expect(aiTypeFlag(w, t, k)).toBe(signed);
    }
  }
  expect(aiTypeFlag(w, -1, 0)).toBe(0);
  expect(aiTypeFlag(w, 0, 6)).toBe(0);
  const r = apply(s, { type: 'endTurn' }, w).state;
  for (let p = 1; p < 8; p++) {
    // the snapshot is what playerIncome/playerUpkeep say at the AI turn, after turn start
    expect(r.ai[p]!.incomeAt).toBeGreaterThan(0);
    expect(typeof r.ai[p]!.upkeepAt).toBe('number');
  }
  const income = r.ai[1]!.incomeAt;
  r.cities.find(c => c.owner === 1)!.income += 50;
  expect(r.ai[1]!.incomeAt).toBe(income);      // later steps must not see the live recount
});

test('step 0 clears the self diplomacy nibble and resets roles 13 and 11', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[1]!.human = false;
  initAIBlock(t, 1);                 // burns 3 dice; step 0 burns none
  const calls = t.rngCalls;
  t.diplomacy[1 * 8 + 1] = 0x3a;     // bits 4-5 set, low nibble 0xA
  t.diplomacy[1 * 8 + 2] = 0x0a;
  const mine = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && terrainAt(t, w, c.x, c.y) === 10);
  expect(mine).toBeGreaterThanOrEqual(0);
  t.ai[1]!.role[mine] = 13;
  t.ai[1]!.cflags[mine] = 0xff;
  t.turn = 1;
  aiStep0(t, w, 1);
  expect(t.rngCalls).toBe(calls);
  expect(t.diplomacy[1 * 8 + 1]).toBe(0x30);
  expect(t.diplomacy[1 * 8 + 2]).toBe(0x0a);
  expect(t.ai[1]!.role[mine]).toBe(4);          // turn < 5
  expect(t.ai[1]!.cflags[mine]! & 4).toBe(0);
  expect(t.ai[1]!.cflags[mine]! & 0xfb).toBe(0xfb);
  t.ai[1]!.role[mine] = 11;
  t.turn = 6;
  aiStep0(t, w, 1);
  expect(t.ai[1]!.role[mine]).toBe(8);
  t.options.quickStart = true; t.options.hiddenMap = true;
  t.turn = 1;
  aiStep0(t, w, 1);
  expect(t.ai[1]!.role[mine]).toBe(13);
  t.turn = 2;
  aiStep0(t, w, 1);
  expect(t.ai[1]!.role[mine]).toBe(11);
  t.turn = 3;
  t.ai[1]!.role[mine] = 5;
  aiStep0(t, w, 1);
  expect(t.ai[1]!.role[mine]).toBe(5);          // quick+hidden only rewrites on turns 1 and 2
});

test('a new game claims the zones (PPC FUN_1001db60): capitals, then the computer sides round-robin with a Dice(1,10,-1) per city', () => {
  const { w, s } = turn1();
  expect(s.aiOrigValid).toBe(true);
  const real = (ci: number) => realCity(s, w, ci);
  for (let p = 0; p < 8; p++) {
    const c = s.players[p]!.capital, ci = s.cities.findIndex((k, i) => i < s.cityCount && k.x === c.x && k.y === c.y);
    if (s.players[p]!.alive) expect(s.aiOrig[ci]).toBe(p);
  }
  // the human side (0) is not in the round-robin: only its capital is its own
  expect(s.aiOrig.filter(o => o === 0)).toHaveLength(1);
  for (let ci = 0; ci < 140; ci++) if (!real(ci)) expect(s.aiOrig[ci]).toBe(0x0f);
  const claimed = s.aiOrig.filter((o, ci) => real(ci) && o !== 0x0f).length;
  expect(claimed).toBe(Array.from({ length: s.cityCount }, (_, ci) => ci).filter(real).length);   // every real city
  // replayed from blank: the first claim is side 7's city nearest its capital (last index on a tie),
  // one Dice(1,10,-1) per city claimed (80 cities - 8 capitals)
  const t = structuredClone(s);
  const calls = t.rngCalls;
  aiSetupZones(t, w);
  expect(t.rngCalls - calls).toBe(claimed - 8);
  const c7 = t.players[7]!.capital;
  let first = -1, bd = 1000;
  for (let ci = t.cityCount - 1; ci >= 0; ci--) {
    const c = t.cities[ci]!;
    if (!real(ci) || (c.x === c7.x && c.y === c7.y) || t.players.some(pl => pl.alive && pl.capital.x === c.x && pl.capital.y === c.y)) continue;
    const d = Math.trunc(Math.hypot(c.x - c7.x, c.y - c7.y));
    if (d < bd) { bd = d; first = ci; }
  }
  expect(t.aiOrig[first]).toBe(7);
  // no computer side: every living side but the best of one Dice(1,100,0) each claims
  const h = structuredClone(s);
  for (const pl of h.players) if (pl.alive) pl.human = true;
  const hc = h.rngCalls;
  aiSetupZones(h, w);
  expect(h.rngCalls - hc).toBe(8 + claimed - 8);
  const lone = [0, 1, 2, 3, 4, 5, 6, 7].filter(p => h.aiOrig.filter(o => o === p).length === 1);
  expect(lone).toHaveLength(1);
  // a raze leaves the city in no one's zone (FUN_1004f438: city+0x2f = 0x0F)
  const r = structuredClone(s);
  razeCity(r, first, 7);
  expect(r.aiOrig[first]).toBe(0x0f);
});

test('without zones (a save from before them) the original owner of each city is taken once, on the first computer turn, and rolls nothing', () => {
  const base = turn1(), w = base.w, s = structuredClone(base.s);
  s.aiOrigValid = false;
  s.aiOrig = blankAIOrig();
  expect(s.aiOrigValid).toBe(false);
  expect(s.aiOrig).toEqual(blankAIOrig());
  const t = structuredClone(s);
  const calls = t.rngCalls;
  ensureAIOrig(t, w);
  expect(t.rngCalls).toBe(calls);
  expect(t.aiOrigValid).toBe(true);
  expect(t.aiOrig).toHaveLength(140);
  for (let ci = 0; ci < 140; ci++) {
    const c = t.cities[ci];
    const real = ci < t.cityCount && !!c && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10;
    const want = real && c!.owner >= 0 && c!.owner < 8 ? c!.owner : 0x0f;
    expect(t.aiOrig[ci]).toBe(want);
  }
  const mine = t.aiOrig.findIndex(o => o === 1);
  expect(mine).toBeGreaterThanOrEqual(0);
  t.cities[mine]!.owner = 4;          // the map may change; the snapshot may not
  t.aiOrig[mine] = 3;
  ensureAIOrig(t, w);
  expect(t.aiOrig[mine]).toBe(3);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.aiOrigValid).toBe(true);
  expect(played.aiOrig[mine]).toBe(s.cities[mine]!.owner);
  played.cities[mine]!.owner = 4;
  const again = apply(played, { type: 'endTurn' }, w).state;
  expect(again.aiOrig[mine]).toBe(played.aiOrig[mine]);
  const doc = JSON.parse(encodeSave(s)) as { v: number; state: Record<string, unknown> };
  delete doc.state.aiOrig;
  delete doc.state.aiOrigValid;
  const back = decodeSave(JSON.stringify(doc), w);
  expect(back.aiOrigValid).toBe(false);
  expect(back.aiOrig).toEqual(blankAIOrig());
  const kept = decodeSave(encodeSave(played), w);
  expect(kept.aiOrigValid).toBe(true);
  expect(kept.aiOrig[mine]).toBe(played.aiOrig[mine]);
});


const realCity = (s: GameState, w: World, ci: number) =>
  ci < s.cityCount && s.cities[ci]!.sType < 2 && terrainAt(s, w, s.cities[ci]!.x, s.cities[ci]!.y) === 10;

test('step 7 tallies cities, sets the flyer bit, and classifies new cities', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[1]!.human = false;
  initAIBlock(t, 1);
  const calls = t.rngCalls;
  const fly = w.units.findIndex((_u, i) => aiTypeFlag(w, i, 0) !== 0);
  const land = w.units.findIndex((_u, i) => aiTypeFlag(w, i, 0) === 0 && i !== 0x1c);
  expect(fly).toBeGreaterThanOrEqual(0);
  expect(land).toBeGreaterThanOrEqual(0);
  const owned = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner === 1);
  const other = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner !== 1);
  expect(owned).toBeGreaterThanOrEqual(0);
  expect(other).toBeGreaterThanOrEqual(0);
  t.cities[owned]!.slots[0] = fly;
  t.cities[other]!.slots[0] = land;
  t.ai[1]!.cflags[owned] = 0xff;
  t.ai[1]!.cflags[other] = 0x1;            // unexplored, no flyer bit
  t.ai[1]!.role[owned] = 0;
  t.ai[1]!.turnsOwned[owned] = 255;        // unsigned byte wraps
  aiStep7(t, w, 1);
  expect(t.rngCalls).toBe(calls);
  expect(t.ai[1]!.cflags[owned]! & 2).toBe(2);
  expect(t.ai[1]!.cflags[owned]! & 0xfd).toBe(0xfd);
  expect(t.ai[1]!.cflags[other]! & 2).toBe(0);
  // role 0 became 1 in the tally loop and was classified in the same pass
  // (3 with a neutral neighbour, 5 without) — FUN_1001f9e4's two loops
  expect([3, 5]).toContain(t.ai[1]!.role[owned]);
  expect(t.ai[1]!.turnsOwned[owned]).toBe(0);
  expect(t.ai[1]!.role[other]).toBe(0);
  expect(t.ai[1]!.turnsOwned[other]).toBe(0);
  expect(t.ai[1]!.rolesPassCount).toBe(1);
  expect(t.ai[1]!.ownCities).toBe(t.cities.filter((c, i) => realCity(t, w, i) && c.owner === 1).length);
  expect(t.ai[1]!.ownCities).toBeGreaterThan(0);
  const neutrals = t.cities.filter((c, i) => realCity(t, w, i) && (c.owner < 0 || c.owner > 7)).length;
  const enemies = t.cities.filter((c, i) => realCity(t, w, i) && c.owner !== 1 && c.owner >= 0 && c.owner < 8).length;
  expect(t.ai[1]!.neutralCities).toBe(neutrals);
  expect(t.ai[1]!.enemyCities).toBe(enemies);
  // hidden map is off: the unexplored bit is not cleared, and it counts
  expect(t.ai[1]!.cflags[other]! & 1).toBe(1);
  expect(t.ai[1]!.enemyUnexplored).toBe(1);
  t.ai[1]!.role[owned] = 1;
  aiStep7(t, w, 1);
  // role 1 is now rewritten with the neighbour table: 3 with a neutral
  // neighbour, 5 without; each call counts one more pass
  expect([3, 5]).toContain(t.ai[1]!.role[owned]);
  expect(t.ai[1]!.rolesPassCount).toBe(2);
  expect(t.ai[1]!.turnsOwned[owned]).toBe(1);
});

test('step 7 classifies role 1 by the neutral neighbours the table reports', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner === 1);
  expect(owned).toBeGreaterThanOrEqual(0);
  aiStep7(t, w, 1);
  expect(t.ai[1]!.rolesPassCount).toBe(1);
  const withNeutral = t.ai[1]!.role[owned] === 3;
  // the second call counts one more pass; the role is stable on a static map
  aiStep7(t, w, 1);
  expect(t.ai[1]!.rolesPassCount).toBe(2);
  expect(t.ai[1]!.role[owned]).toBe(withNeutral ? 3 : 5);
});

test('step 7 sends role 8 to 11 only with an unexplored enemy, room for flyers, and the flyer bit', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const fly = w.units.findIndex((_u, i) => aiTypeFlag(w, i, 0) !== 0);
  const owned = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner === 1);
  const other = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner !== 1);
  t.cities[owned]!.slots = [fly, -1, -1, -1];
  t.ai[1]!.role[owned] = 8;
  t.ai[1]!.cflags[other] = 1;
  t.ai[1]!.releasedOther = 0;
  aiStep7(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(11);
  t.ai[1]!.role[owned] = 8;
  t.ai[1]!.releasedOther = 5;
  aiStep7(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(8);
});

test('the hidden map clears cflags bit 0 once a tile of the 4x4 has been seen', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  t.options.hiddenMap = true;
  t.fogExplored.fill(0);   // turn 1 with the hidden map off is already all seen
  const other = t.cities.findIndex((c, i) => realCity(t, w, i) && c.owner !== 1);
  const c = t.cities[other]!;
  t.ai[1]!.cflags[other] = 1;
  aiStep7(t, w, 1);
  expect(t.ai[1]!.cflags[other]! & 1).toBe(1);       // nothing explored
  fogReveal(t, 1, c.x, c.y);
  expect(fogBit(t.fogExplored, 1, c.x, c.y)).toBe(true);
  t.ai[1]!.cflags[other] = 1;
  aiStep7(t, w, 1);
  expect(t.ai[1]!.cflags[other]! & 1).toBe(0);
  expect(t.ai[1]!.enemyUnexplored).toBe(0);
});

const homeCity = (s: GameState, p: number) => {
  const h = s.players[p]!.home;
  for (let ci = 0; ci < s.cityCount; ci++) {
    const c = s.cities[ci]!;
    if ((c.x === h.x || c.x === h.x - 1) && (c.y === h.y || c.y === h.y - 1)) return ci;
  }
  return -1;
};

test('a computer turn claims the nearest orphan within 40 and does not roll', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[1]!.human = false;
  t.options.diplomacy = false;
  ensureAIOrig(t, w);
  const calls = t.rngCalls;
  const home = homeCity(t, 1);
  expect(home).toBeGreaterThanOrEqual(0);
  const hx = t.cities[home]!.x, hy = t.cities[home]!.y;
  const owners = t.cities.map(c => c.owner);
  for (let ci = 0; ci < t.aiOrig.length; ci++) t.aiOrig[ci] = 0x0f;
  aiClaimOrphan(t, w, 1);
  expect(t.rngCalls).toBe(calls);
  expect(t.cities.map(c => c.owner)).toEqual(owners);
  const claimed = t.aiOrig.map((o, i) => o === 1 ? i : -1).filter(i => i >= 0);
  expect(claimed).toHaveLength(1);
  const best = claimed[0]!;
  expect(realCity(t, w, best)).toBe(true);
  const bestD = aiDist(t.cities[best]!.x, t.cities[best]!.y, hx, hy);
  expect(bestD).toBeLessThan(40);
  for (let ci = 0; ci < t.cityCount; ci++) {
    if (!realCity(t, w, ci) || ci === best) continue;
    const d = aiDist(t.cities[ci]!.x, t.cities[ci]!.y, hx, hy);
    expect(d < 40 && (d < bestD || (d === bestD && ci > best))).toBe(false);
  }
  aiClaimOrphan(t, w, 1);
  expect(t.aiOrig[best]).toBe(1);             // already this side's: not a candidate
  const again = t.aiOrig.map((o, i) => o === 1 ? i : -1).filter(i => i >= 0);
  expect(again.length).toBeLessThanOrEqual(2);
  expect(again).toContain(best);
});

test('a living side is not claimed; a dead side is; no home city changes nothing', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  ensureAIOrig(t, w);
  const home = homeCity(t, 1);
  for (let ci = 0; ci < t.aiOrig.length; ci++) t.aiOrig[ci] = 4;
  t.players[4]!.alive = true;
  t.aiOrig[home] = 2;
  t.players[2]!.alive = false;
  aiClaimOrphan(t, w, 1);
  expect(t.aiOrig[home]).toBe(1);             // distance 0, original owner dead
  expect(t.aiOrig.filter(o => o === 1)).toEqual([1]);
  for (let ci = 0; ci < t.aiOrig.length; ci++) if (ci !== home) expect(t.aiOrig[ci]).toBe(4);
  const nowhere = structuredClone(s);
  ensureAIOrig(nowhere, w);
  nowhere.players[1]!.home = { x: -20, y: -20 };
  const before = nowhere.aiOrig.slice();
  aiClaimOrphan(nowhere, w, 1);
  expect(nowhere.aiOrig).toEqual(before);
});

test('a dropped proposal raises notoriety in side order, and equal stances roll nothing', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.rng = 1; t.rngCalls = 0;
  t.players[1]!.notoriety = 10;
  // side 0: Peace proposed, War effective, and 0's proposal back is War (2), so 0 < 2
  t.diplomacy[1 * 8 + 0] = 0x02;          // proposed 0, effective 2
  t.diplomacy[0 * 8 + 1] = 0x0a;          // proposed 2
  // side 3: Hostile proposed, War effective, 3 proposes War back
  t.diplomacy[1 * 8 + 3] = 0x06;          // proposed 1, effective 2
  t.diplomacy[3 * 8 + 1] = 0x08;          // proposed 2
  // side 4: Peace from Hostile, but 4 proposes Peace, which is not strictly above
  t.diplomacy[1 * 8 + 4] = 0x01;          // proposed 0, effective 1
  t.diplomacy[4 * 8 + 1] = 0x00;          // proposed 0
  const again = { rng: 1, rngCalls: 0 };
  const peaceFromWar = dice(again, 1, 10, 0) + 10;
  const hostileFromWar = dice(again, 1, 2, 0) + 1;
  notorietyOnStanceDrop(t, 1);
  expect(t.players[1]!.notoriety).toBe(10 + peaceFromWar + hostileFromWar);
  expect(t.rngCalls).toBe(2);
  expect(t.rng).toBe(again.rng);
  expect(t.diplomacy[1 * 8 + 0]).toBe(0x02);   // the bytes stay
  const quiet = structuredClone(s);
  const calls = quiet.rngCalls;
  notorietyOnStanceDrop(quiet, 1);
  expect(quiet.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a computer turn copies allyHumans into that side ally flag and rolls nothing', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[1]!.human = false;
  t.players[1]!.level = 2;
  initAIBlock(t, 1);
  expect(t.ai[1]!.allyHumans).toBe(1);
  t.aiAllyFlag = [3, 4, 5, 6, 7, 8, 9, 10];
  t.diplomacy[1 * 8 + 1] = 0x0a;
  const calls = t.rngCalls;
  copyAIAllyFlag(t, 1);
  expect(t.aiAllyFlag).toEqual([3, 1, 5, 6, 7, 8, 9, 10]);
  expect(t.diplomacy[1 * 8 + 1]).toBe(0x0a);   // step 0 has not run
  expect(t.rngCalls).toBe(calls);
  aiTurn(t, w, 1, []);                          // the whole computer turn rolls its own dice
  expect(t.aiAllyFlag[1]).toBe(1);
  expect(t.diplomacy[1 * 8 + 1]! & 0x0f).toBe(0);   // step 0 ran after the copy
  const knight = structuredClone(s);
  knight.players[2]!.human = false;
  knight.players[2]!.level = 0;
  initAIBlock(knight, 2);
  expect(knight.ai[2]!.allyHumans).toBe(0);
  knight.aiAllyFlag[2] = 1;
  const kCalls = knight.rngCalls;
  aiTurn(knight, w, 2, []);
  expect(knight.aiAllyFlag[2]).toBe(0);
  void kCalls;
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.aiAllyFlag).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);   // seven Knights, the human never copied
  const doc = JSON.parse(encodeSave(played)) as { state: Record<string, unknown> };
  delete doc.state.aiAllyFlag;
  const back = decodeSave(JSON.stringify(doc), w);
  expect(back.aiAllyFlag).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
});

test('the hero census counts at most six of this side, highest index first, and rolls nothing', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.players[1]!.human = false;
  const mine = t.armies.map((a, i) => a.owner === 1 ? i : -1).filter(i => i >= 0);
  expect(mine).toHaveLength(1);                 // turn 1 has one stack; the rest are built here
  const proto = t.armies[mine[0]!]!;
  proto.types = [0xff, 0x1c, 0xff, 0xff];       // lead slot empty: not on the list
  proto.x = 10;
  t.ai[1]!.questCity = 4;
  t.ai[1]!.heroCount = 9;
  const calls = t.rngCalls;
  const orders = t.aiOrders.map(o => ({ ...o }));
  aiHeroCensus(t, 1);
  expect(t.ai[1]!.heroCount).toBe(0);
  expect(t.ai[1]!.questCity).toBe(-1);
  expect(t.rngCalls).toBe(calls);
  expect(t.aiOrders).toEqual(orders);
  proto.types = [0x1c, 0xff, 0xff, 0xff];
  aiHeroCensus(t, 1);
  expect(t.ai[1]!.heroCount).toBe(1);
  proto.x = -1;                                 // off the map: not on the list
  aiHeroCensus(t, 1);
  expect(t.ai[1]!.heroCount).toBe(0);
  proto.x = 10;
  for (let n = 0; n < 6; n++) t.armies.push(structuredClone(proto));
  aiHeroCensus(t, 1);
  expect(t.ai[1]!.heroCount).toBe(6);           // seven heroes; the lowest index is the one dropped
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('AIMayAllyHuman is true only for a computer Warlord shielding a human ally flag', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.options.diplomacy = true;
  t.players[1]!.human = false;
  t.players[1]!.level = 2;
  initAIBlock(t, 1);
  expect(t.ai[1]!.allyHumans).toBe(1);
  t.aiAllyFlag = [0, 0, 0, 0, 0, 0, 0, 0];
  t.players[0]!.human = true; t.players[0]!.alive = true;
  t.players[3]!.human = false; t.players[3]!.alive = true;
  t.diplomacy[3 * 8 + 0] = 0x0a;          // 3's effective War with human 0
  const calls = t.rngCalls;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);   // flag[0] still 0
  t.aiAllyFlag[0] = 1;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(true);
  expect(t.rngCalls).toBe(calls);
  expect(t.aiAllyFlag).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
  t.options.diplomacy = false;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);
  t.options.diplomacy = true;
  t.ai[1]!.allyHumans = 0;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);
  t.ai[1]!.allyHumans = 1;
  t.players[1]!.human = true;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);   // this side is human
  t.players[1]!.human = false;
  t.diplomacy[3 * 8 + 0] = 0x00;                 // Peace effective
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);
  t.diplomacy[3 * 8 + 0] = 0x0a;
  t.players[0]!.alive = false;
  expect(aiMayAllyHuman(t, 1, 3)).toBe(false);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('dry production scoring picks by mode weights and does not set production', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  // four known types: weak slow, strong slow, flyer, empty
  const land = w.units.findIndex((_u, i) => i !== 0x1c && aiTypeFlag(w, i, 0) === 0 && (w.units[i]!.stats[0]! & 0xff) >= 1);
  const fly = w.units.findIndex((_u, i) => aiTypeFlag(w, i, 0) !== 0);
  expect(land).toBeGreaterThanOrEqual(0);
  expect(fly).toBeGreaterThanOrEqual(0);
  c.slots = [land, land, fly, -1];
  c.slotStrength = [2, 6, 4, 0];
  c.slotTurns = [4, 4, 5, 0];
  c.slotMove = [10, 10, 16, 0];
  c.slotCost = [4, 8, 10, 0];
  c.production = land;
  c.progress = c.slotTurns[0]!;                 // just set: not yet producing
  const before = { production: c.production, progress: c.progress, slots: c.slots.slice() };
  const calls = t.rngCalls;
  expect(aiCityProducing(t, w, owned)).toBe(false);
  c.progress = c.slotTurns[0]! - 1;
  expect(aiCityProducing(t, w, owned)).toBe(true);
  expect(aiWeakestSlot(t, w, owned)).toBe(3);   // empty first
  c.slots[3] = land;
  c.slotStrength[3] = 1;
  c.slotTurns[3] = 4;
  c.slotMove[3] = 10;
  expect(aiWeakestSlot(t, w, owned)).toBe(3);   // strength 1
  const mode3 = aiChooseProduction(t, w, 1, owned, 3);
  expect(mode3).toBeGreaterThanOrEqual(0);
  const mode4 = aiChooseProduction(t, w, 1, owned, 4);
  expect(mode4).toBe(fly);                      // flyers only
  expect(c.production).toBe(before.production);
  expect(c.progress).toBe(c.slotTurns[0]! - 1);
  expect(c.slots).toEqual([land, land, fly, land]);
  expect(t.rngCalls).toBe(calls);
  t.ai[1]!.ownCities = 5;
  c.slots = [land, -1, -1, -1];
  c.slotStrength = [2, 0, 0, 0];
  c.slotTurns = [4, 0, 0, 0];
  c.slotMove = [10, 0, 0, 0];
  expect(aiCityGoodSlot(t, w, 1, owned)).toBe(false);  // ownCities >= 5 and s <= 2
  c.slotStrength[0] = 6;
  expect(aiCityGoodSlot(t, w, 1, owned)).toBe(true);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  // step 17 (FUN_1000d384) now runs in the computer turn: the idle city chose a production
  expect(s.cities[owned]!.production).toBe(-1);
  expect(played.cities[owned]!.production).toBeGreaterThanOrEqual(0);
});

test('setting production restarts the countdown and refuses a poor treasury after turn 5', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  const land = w.units.findIndex((_u, i) => i !== 0x1c && (w.units[i]!.stats[0]! & 0xff) >= 1);
  expect(land).toBeGreaterThanOrEqual(0);
  c.slots = [land, -1, -1, -1];
  c.slotStrength = [4, 0, 0, 0];
  c.slotTurns = [7, 0, 0, 0];
  c.slotMove = [10, 0, 0, 0];
  c.slotCost = [4, 0, 0, 0];
  c.production = -1;
  c.progress = 0;
  const calls = t.rngCalls;
  t.turn = 1;
  t.players[1]!.gold = 0;                         // turn 1 is not past 5
  expect(aiSetProduction(t, w, 1, owned, land)).toBe(true);
  expect(c.production).toBe(land);
  expect(c.progress).toBe(7);
  expect(aiCityProducing(t, w, owned)).toBe(false);
  expect(t.players[1]!.gold).toBe(0);
  t.turn = 5;                                     // past 5 is strict
  c.production = -1; c.progress = 3;
  expect(aiSetProduction(t, w, 1, owned, land)).toBe(true);
  expect(c.production).toBe(land);
  t.turn = 6;
  t.players[1]!.gold = 33;                        // cost 4 + 30 = 34
  c.production = -1; c.progress = 3;
  expect(aiSetProduction(t, w, 1, owned, land)).toBe(false);
  expect(c.production).toBe(-1);
  expect(c.progress).toBe(3);
  t.players[1]!.gold = 34;
  expect(aiSetProduction(t, w, 1, owned, land)).toBe(true);
  expect(c.production).toBe(land);
  expect(c.progress).toBe(7);
  expect(t.players[1]!.gold).toBe(34);
  expect(c.slots).toEqual([land, -1, -1, -1]);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  // step 17 (FUN_1000d384) now runs in the computer turn: the idle city chose a production
  expect(s.cities[owned]!.production).toBe(-1);
  expect(played.cities[owned]!.production).toBeGreaterThanOrEqual(0);
});

test('the production switch sets an idle city, stops a full one, and does not buy or roll', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const real = (i: number) => i < t.cityCount && t.cities[i]!.sType < 2 && terrainAt(t, w, t.cities[i]!.x, t.cities[i]!.y) === 10;
  // Turn 1 gives a computer side its capital only. The switch walks two own cities.
  const donor = t.cities.findIndex((c, i) => real(i) && c.owner !== 1);
  expect(donor).toBeGreaterThanOrEqual(0);
  t.cities[donor]!.owner = 1;
  const mine = t.cities.map((c, i) => real(i) && c.owner === 1 ? i : -1).filter(i => i >= 0);
  expect(mine.length).toBeGreaterThanOrEqual(2);
  const lo = mine[0]!;
  const hi = mine[mine.length - 1]!;
  const plain: number[] = [];
  for (let i = 0; i < w.units.length && plain.length < 2; i++) {
    if (i === 0x1c || aiTypeFlag(w, i, 0) !== 0 || aiTypeFlag(w, i, 5) === 1) continue;
    plain.push(i);
  }
  const fly = w.units.findIndex((_u, i) => aiTypeFlag(w, i, 0) !== 0);
  expect(plain).toHaveLength(2);
  expect(fly).toBeGreaterThanOrEqual(0);
  const [weak, strong] = plain;
  const arm = (ci: number, slots: number[], str: number[], turns: number[], move: number[]) => {
    const c = t.cities[ci]!;
    c.slots = slots; c.slotStrength = str; c.slotTurns = turns; c.slotMove = move; c.slotCost = [4, 4, 4, 0];
    c.production = -1; c.progress = 0;
  };
  // mode 1 prefers the quick weak type; mode 2 prefers the strong slow type. Moves match, so they cancel.
  arm(hi, [weak!, strong!, -1, -1], [2, 9, 0, 0], [1, 8, 0, 0], [8, 8, 0, 0]);
  arm(lo, [weak!, -1, -1, -1], [4, 0, 0, 0], [6, 0, 0, 0], [10, 0, 0, 0]);
  t.ai[1]!.role[hi] = 3;
  t.ai[1]!.role[lo] = 8;
  t.cities[lo]!.production = weak!;
  t.cities[lo]!.progress = 6;                  // full count: not yet producing, role 8 stops it
  t.options.neutral = 0;                       // role 3 uses mode 1
  t.players[1]!.gold = 100;
  t.ai[1]!.incomeAt = 20;
  t.ai[1]!.upkeepAt = 5;
  t.turn = 1;
  const calls = t.rngCalls;
  aiStepProduction(t, w, 1);
  expect(t.cities[hi]!.production).toBe(weak);
  expect(t.cities[hi]!.progress).toBe(1);      // the slot's full count; the scorer's +1 is not stored
  expect(t.ai[1]!.role[hi]).toBe(3);
  expect(t.cities[lo]!.production).toBe(weak);
  expect(t.cities[lo]!.progress).toBe(0);
  expect(t.ai[1]!.role[lo]).toBe(8);
  expect(t.players[1]!.gold).toBe(100);
  expect(t.rngCalls).toBe(calls);
  t.options.neutral = 1;                       // role 3 uses mode 2
  t.cities[hi]!.production = -1; t.cities[hi]!.progress = 0;
  aiStepProduction(t, w, 1);
  expect(t.cities[hi]!.production).toBe(strong);
  // role 2 does not buy a flyer into an empty slot
  arm(hi, [weak!, -1, -1, -1], [4, 0, 0, 0], [6, 0, 0, 0], [10, 0, 0, 0]);
  t.ai[1]!.role[hi] = 2;
  t.ai[1]!.cflags[hi] = 0;
  aiStepProduction(t, w, 1);
  expect(t.cities[hi]!.slots[0]).toBe(15);     // Giant Bats, |price| 30, sorts ahead of Giants
  expect(t.cities[hi]!.slots[1]).toBe(weak);
  expect(t.cities[hi]!.production).toBe(15);
  expect(t.cities[hi]!.progress).toBe(1);      // the bat slot's base turns, then mode 4
  expect(t.ai[1]!.cflags[hi]! & 2).toBe(2);
  expect(t.ai[1]!.role[hi]).toBe(2);
  expect(t.players[1]!.gold).toBe(70);
  t.players[1]!.gold = 100;
  // role 11 keeps flyers only
  arm(hi, [weak!, fly, -1, -1], [4, 4, 0, 0], [4, 5, 0, 0], [10, 16, 0, 0]);
  t.ai[1]!.role[hi] = 11;
  aiStepProduction(t, w, 1);
  expect(t.cities[hi]!.production).toBe(fly);
  // a role 6 is not folded back to 8 by the feeder pre-pass
  arm(hi, [strong!, -1, -1, -1], [6, 0, 0, 0], [4, 0, 0, 0], [10, 0, 0, 0]);
  t.ai[1]!.role[hi] = 6;
  aiStepProduction(t, w, 1);
  expect(t.ai[1]!.role[hi]).toBe(6);
  expect(t.cities[hi]!.production).toBe(strong);
  // poor snapshot: the first idle own city aborts the rest of the descending scan
  t.players[1]!.gold = 0;
  t.ai[1]!.incomeAt = 1;
  t.ai[1]!.upkeepAt = 5;
  t.cities[hi]!.production = -1; t.cities[hi]!.progress = 0;
  t.cities[lo]!.production = weak!; t.cities[lo]!.progress = 2;
  t.ai[1]!.role[lo] = 4;
  aiStepProduction(t, w, 1);
  expect(t.cities[hi]!.production).toBe(-1);
  expect(t.cities[lo]!.progress).toBe(2);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  // step 17 (FUN_1000d384) now runs in the computer turn: the idle city chose a production
  expect(s.cities[hi]!.production).toBe(-1);
  expect(played.cities[hi]!.production).toBeGreaterThanOrEqual(0);
});

test('roles 2 and 13 buy a flyer before mode 4, and role 11 does not', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  const land = w.units.findIndex((_u, i) => i !== 0x1c && aiTypeFlag(w, i, 0) === 0);
  expect(land).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  const quiet = () => {
    c.slots = [land, -1, -1, -1];
    c.slotStrength = [4, 0, 0, 0];
    c.slotTurns = [6, 0, 0, 0];
    c.slotMove = [10, 0, 0, 0];
    c.slotCost = [4, 0, 0, 0];
    c.production = -1;
    c.progress = 0;
    t.ai[1]!.cflags[owned] = 0;
    t.players[1]!.gold = 100;
  };
  t.ai[1]!.incomeAt = 20;
  t.ai[1]!.upkeepAt = 5;
  t.turn = 1;
  const calls = t.rngCalls;
  quiet();
  t.ai[1]!.cflags[owned] = 2;                  // bit 1 already set: no second buy
  t.ai[1]!.role[owned] = 2;
  aiStepProduction(t, w, 1);
  expect(c.slots).toEqual([land, -1, -1, -1]);
  expect(c.production).toBe(-1);               // mode 4, and the slot does not fly
  expect(t.players[1]!.gold).toBe(100);
  quiet();
  t.ai[1]!.role[owned] = 13;
  aiStepProduction(t, w, 1);
  expect(c.slots[0]).toBe(15);
  expect(c.production).toBe(15);
  expect(t.ai[1]!.role[owned]).toBe(13);
  expect(t.players[1]!.gold).toBe(70);
  quiet();
  t.ai[1]!.role[owned] = 11;                   // mode 4, no buy
  aiStepProduction(t, w, 1);
  expect(c.slots).toEqual([land, -1, -1, -1]);
  expect(c.production).toBe(-1);
  expect(t.players[1]!.gold).toBe(100);
  quiet();
  t.ai[1]!.role[owned] = 2;
  c.production = land;
  c.progress = 1;                              // already producing: the buy is not reached
  aiStepProduction(t, w, 1);
  expect(c.slots).toEqual([land, -1, -1, -1]);
  expect(t.players[1]!.gold).toBe(100);
  expect(t.ai[1]!.cflags[owned]).toBe(0);
  quiet();
  t.ai[1]!.role[owned] = 2;
  t.players[1]!.gold = 0;
  t.ai[1]!.incomeAt = 1;
  t.ai[1]!.upkeepAt = 5;                       // the poor return is before the buy
  aiStepProduction(t, w, 1);
  expect(c.slots).toEqual([land, -1, -1, -1]);
  expect(t.players[1]!.gold).toBe(0);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  // step 17 (FUN_1000d384) now runs in the computer turn: the idle city chose a production
  expect(s.cities[owned]!.production).toBe(-1);
  expect(played.cities[owned]!.production).toBeGreaterThanOrEqual(0);
});

test('buying a flyer takes the first affordable non-ally flyer and does not roll', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  const other = t.cities.findIndex((c, i) => i !== owned && i < t.cityCount && c.sType < 2);
  expect(other).toBeGreaterThanOrEqual(0);
  const price = (i: number) => w.units[i]!.stats[S.PRICE]!;
  const firstAt = (gold: number) => {
    for (let i = 0; i <= 0x1c; i++) {
      if (aiTypeFlag(w, i, 0) === 0 || aiTypeFlag(w, i, 4) !== 0) continue;
      if ((((price(i) + 30) << 16) >> 16) <= ((gold << 16) >> 16)) return i;
    }
    return -1;
  };
  const pegasi = firstAt(1030), bats = firstAt(60);
  expect(price(pegasi)).toBe(1000);
  expect(price(bats)).toBe(30);
  expect(firstAt(0)).toBe(-1);                 // ally flyers have a negative price and must not match
  expect(aiTypeFlag(w, pegasi, 4)).toBe(0);
  const elephants = w.units.findIndex((u, i) => price(i) === 1500 && aiTypeFlag(w, i, 0) === 0);
  const navy = w.units.findIndex((_u, i) => i !== 0x1c && price(i) < 0 && aiTypeFlag(w, i, 0) === 0);
  expect(elephants).toBeGreaterThanOrEqual(0);
  expect(navy).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  const o = t.cities[other]!;
  o.slots = [elephants, navy, -1, -1];
  o.slotStrength = [9, 7, 0, 0];
  const arm = (slots: number[], str: number[]) => {
    c.slots = slots;
    c.slotStrength = str;
    c.slotTurns = [4, 4, 4, 4];
    c.slotMove = [16, 30, 0, 0];
    c.slotCost = [15, 20, 0, 0];
    c.production = elephants;
    c.progress = 9;
    c.defence = 5;
  };
  arm([elephants, navy, -1, -1], [9, 7, 3, 0]);
  t.ai[1]!.cflags[owned] = 1;
  t.players[1]!.gold = 0;                      // a negative price must not be taken
  const calls = t.rngCalls;
  aiBuyFlyerSlot(t, w, 1, owned);
  expect(c.slots).toEqual([elephants, navy, -1, -1]);
  expect(t.players[1]!.gold).toBe(0);
  expect(c.progress).toBe(9);
  expect(t.ai[1]!.cflags[owned]).toBe(1);
  t.players[1]!.gold = 59;                     // Giant Bats need 60
  aiBuyFlyerSlot(t, w, 1, owned);
  expect(c.slots).toEqual([elephants, navy, -1, -1]);
  expect(t.players[1]!.gold).toBe(59);
  t.players[1]!.gold = 60;                     // Bats, not Pegasi
  c.slots = [-1, -1, -1, -1];
  c.slotStrength = [0, 0, 0, 0];
  c.slotTurns = [0, 0, 0, 0];
  c.slotMove = [0, 0, 0, 0];
  c.slotCost = [0, 0, 0, 0];
  aiBuyFlyerSlot(t, w, 1, owned);
  expect(c.slots).toEqual([bats, -1, -1, -1]);
  expect(c.slotStrength[0]).toBe(w.units[bats]!.stats[S.STRENGTH]! & 0xff);
  expect(c.slotTurns[0]).toBe(w.units[bats]!.stats[S.TURNS]! & 0xff);
  expect(c.slotMove[0]).toBe(w.units[bats]!.stats[S.MOVE]! & 0xff);
  expect(c.slotCost[0]).toBe((w.units[bats]!.stats[S.COST]! << 24) >> 24);
  expect(c.defence).toBe(1);
  expect(t.players[1]!.gold).toBe(30);
  expect(c.progress).toBe(0);
  expect(c.production).toBe(elephants);
  expect(t.ai[1]!.cflags[owned]).toBe(3);      // bit 1 set, the old bit kept
  t.players[1]!.gold = 1030;                   // Pegasi, and the slots re-sort by |price|
  arm([elephants, navy, -1, -1], [9, 7, 3, 0]);
  t.ai[1]!.cflags[owned] = 1;
  aiBuyFlyerSlot(t, w, 1, owned);
  expect(c.slots).toEqual([navy, pegasi, elephants, -1]);
  expect(c.slotStrength.slice(0, 3)).toEqual([7, w.units[pegasi]!.stats[S.STRENGTH]! & 0xff, 9]);
  expect(c.slotMove.slice(0, 3)).toEqual([30, w.units[pegasi]!.stats[S.MOVE]! & 0xff, 16]);
  expect(c.defence).toBe(2);
  expect(t.players[1]!.gold).toBe(30);
  expect(c.progress).toBe(0);
  expect(c.production).toBe(elephants);
  expect(o.slots).toEqual([elephants, navy, -1, -1]);
  expect(o.slotStrength).toEqual([9, 7, 0, 0]);
  c.slots = [elephants, elephants, elephants, elephants];
  c.slotStrength = [10, 10, 10, 10];
  t.players[1]!.gold = 1030;
  aiBuyFlyerSlot(t, w, 1, owned);              // no slot scores below 10
  expect(c.slots).toEqual([elephants, elephants, elephants, elephants]);
  expect(t.players[1]!.gold).toBe(1030);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.cities[owned]!.slots).toEqual(s.cities[owned]!.slots);
});

test('picking a type to buy rolls the score and does not spend', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  t.rng = 1;
  t.rngCalls = 0;
  const gold = t.players[1]!.gold;
  const slots = t.cities.map(c => c.slots.slice());
  expect(aiPickTypeToBuy(t, w, false)).toBe(7);   // Wolfriders, budget 800, seed 1
  expect(t.rngCalls).toBe(5);
  t.rng = 1;
  t.rngCalls = 0;
  expect(aiPickTypeToBuy(t, w, true)).toBe(18);   // Elephants, budget 1500, seed 1
  expect(t.rngCalls).toBe(8);
  expect(t.players[1]!.gold).toBe(gold);
  expect(t.ai[1]!.lastBoughtType).toBe(-1);
  expect(t.ai[1]!.boughtCount).toBe(0);
  expect(t.cities.map(c => c.slots)).toEqual(slots);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.ai[1]!.lastBoughtType).toBe(-1);
});


test('the city for a bought type is the longest-held weak city that lacks it', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const real = (i: number) => i < t.cityCount && t.cities[i]!.sType < 2 && terrainAt(t, w, t.cities[i]!.x, t.cities[i]!.y) === 10;
  const donor = t.cities.findIndex((c, i) => real(i) && c.owner !== 1);
  expect(donor).toBeGreaterThanOrEqual(0);
  t.cities[donor]!.owner = 1;
  const mine = t.cities.map((c, i) => real(i) && c.owner === 1 ? i : -1).filter(i => i >= 0);
  expect(mine.length).toBeGreaterThanOrEqual(2);
  const lo = mine[0]!;
  const hi = mine[mine.length - 1]!;
  const arm = (ci: number, slots: number[]) => {
    const c = t.cities[ci]!;
    c.slots = slots;
    c.slotStrength = [1, 0, 0, 0];
    c.slotTurns = [1, 0, 0, 0];
    c.slotMove = [8, 0, 0, 0];
    c.slotCost = [1, 0, 0, 0];
  };
  arm(hi, [-1, -1, -1, -1]);
  arm(lo, [-1, -1, -1, -1]);
  t.ai[1]!.role[hi] = 4;
  t.ai[1]!.role[lo] = 4;
  t.ai[1]!.turnsOwned[hi] = 2;
  t.ai[1]!.turnsOwned[lo] = 9;          // held longer, but seen second; 9 wins
  t.ai[1]!.ownCities = 1;               // a strength-1 slot is not a good slot
  const calls = t.rngCalls;
  expect(aiPickCityForType(t, w, 1, 7)).toBe(lo);
  t.ai[1]!.turnsOwned[hi] = 9;
  t.ai[1]!.turnsOwned[lo] = 9;          // tie: the higher index, scanned first
  expect(aiPickCityForType(t, w, 1, 7)).toBe(hi);
  t.ai[1]!.role[hi] = 2;                // interior is never the city
  expect(aiPickCityForType(t, w, 1, 7)).toBe(lo);
  t.ai[1]!.role[hi] = 4;
  t.cities[hi]!.slots[0] = 7;           // already has the type
  expect(aiPickCityForType(t, w, 1, 7)).toBe(lo);
  t.cities[hi]!.slots[0] = -1;
  t.ai[1]!.ownCities = 1;
  t.cities[hi]!.slots = [4, -1, -1, -1];
  t.cities[hi]!.slotStrength = [9, 0, 0, 0];
  t.cities[hi]!.slotTurns = [3, 0, 0, 0];
  t.cities[hi]!.slotMove = [16, 0, 0, 0];
  // mode 3 of a strong slot is a good slot: not eligible
  expect(aiCityGoodSlot(t, w, 1, hi)).toBe(true);
  expect(aiPickCityForType(t, w, 1, 7)).toBe(lo);
  expect(t.rngCalls).toBe(calls);
  expect(t.ai[1]!.lastBoughtType).toBe(-1);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('installing a bought type spends the price, sets role 5, and is not the turn', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  const other = t.cities.findIndex((c, i) => i !== owned && i < t.cityCount && c.sType < 2);
  expect(other).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  const o = t.cities[other]!;
  const navy = 5;
  o.slots = [navy, -1, -1, -1];
  o.slotStrength = [4, 0, 0, 0];
  const quiet = () => {
    c.slots = [-1, -1, -1, -1];
    c.slotStrength = [0, 0, 0, 0];
    c.slotTurns = [0, 0, 0, 0];
    c.slotMove = [0, 0, 0, 0];
    c.slotCost = [0, 0, 0, 0];
    c.production = 4;
    c.progress = 3;
    c.defence = 5;
    t.ai[1]!.role[owned] = 4;
    t.ai[1]!.cflags[owned] = 1;
    t.ai[1]!.turnsOwned[owned] = 3;
    t.ai[1]!.lastBoughtType = -1;
    t.ai[1]!.boughtCount = 0;
    t.ai[1]!.ownCities = 1;
    t.ai[1]!.heroCount = 0;
  };
  quiet();
  t.players[1]!.gold = 5000;
  const calls = t.rngCalls;
  aiStepBuyProduction(t, w, 1);            // no hero: no roll, no buy
  expect(t.rngCalls).toBe(calls);
  expect(c.slots).toEqual([-1, -1, -1, -1]);
  expect(t.ai[1]!.lastBoughtType).toBe(-1);
  quiet();
  t.ai[1]!.heroCount = 1;
  t.players[1]!.gold = 399;                // signed-short gold below 400
  t.rng = 1;
  t.rngCalls = 0;
  aiStepBuyProduction(t, w, 1);
  expect(t.rngCalls).toBe(0);
  expect(c.slots).toEqual([-1, -1, -1, -1]);
  quiet();
  t.ai[1]!.heroCount = 1;
  t.players[1]!.gold = 899;                // Giants are 800; 900 does not fit
  t.rng = 1;
  t.rngCalls = 0;
  aiStepBuyProduction(t, w, 1);
  expect(t.rngCalls).toBe(6);              // budget die 6, then five score dice
  expect(t.ai[1]!.lastBoughtType).toBe(0); // seed 1 after that die is Giants, not Wolfriders
  expect(c.slots).toEqual([-1, -1, -1, -1]);
  expect(t.players[1]!.gold).toBe(899);
  expect(t.ai[1]!.boughtCount).toBe(0);
  expect(t.ai[1]!.role[owned]).toBe(4);
  quiet();
  t.ai[1]!.heroCount = 1;
  t.players[1]!.gold = 900;
  t.rng = 1;
  t.rngCalls = 0;
  aiStepBuyProduction(t, w, 1);
  expect(c.slots).toEqual([0, -1, -1, -1]);
  expect(c.slotStrength[0]).toBe(5);
  expect(c.slotTurns[0]).toBe(2);
  expect(c.slotMove[0]).toBe(16);
  expect(c.slotCost[0]).toBe(10);
  expect(c.defence).toBe(1);
  expect(c.progress).toBe(0);
  expect(c.production).toBe(4);            // the countdown was cleared; the type was not selected
  expect(t.players[1]!.gold).toBe(100);
  expect(t.ai[1]!.role[owned]).toBe(5);
  expect(t.ai[1]!.boughtCount).toBe(1);
  expect(t.ai[1]!.lastBoughtType).toBe(0);
  expect(t.ai[1]!.cflags[owned]).toBe(1);
  expect(o.slots).toEqual([navy, -1, -1, -1]);
  expect(o.slotStrength).toEqual([4, 0, 0, 0]);
  expect(t.rngCalls).toBe(6);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.cities[owned]!.slots).toEqual(s.cities[owned]!.slots);
  expect(played.ai[1]!.boughtCount).toBe(0);
});

test('a stack is this side\'s records on the tile, newest first, at most eight units', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const mine = t.armies.findIndex(a => a.owner === 1);
  expect(mine).toBeGreaterThanOrEqual(0);
  const proto = t.armies[mine]!;
  proto.x = 4;
  proto.y = 5;
  proto.types = [1, 2, 0xff, 0xff];
  proto.baseMove = [12, 6, 0, 0];          // the record's moves are the minimum, 6
  syncAIOrders(t);
  const other = t.armies.findIndex((a, i) => i !== mine && a.owner !== 1);
  expect(other).toBeGreaterThanOrEqual(0);
  const stranger = t.armies[other]!;
  stranger.x = 4;
  stranger.y = 5;
  const calls = t.rngCalls;
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 0)).toEqual({ recs: [mine], units: 2 });
  expect(stranger.owner).not.toBe(1);
  expect(stranger.x).toBe(4);
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 7)).toEqual({ recs: [], units: 0 });   // 6 < 7
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 6)).toEqual({ recs: [mine], units: 2 });
  t.aiOrders[mine]!.type = 1;
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 0)).toEqual({ recs: [], units: 0 });
  t.aiOrders[mine]!.type = 0;
  t.aiOrders[mine]!.front = 2;
  expect(aiStackAt(t, 1, 4, 5, 2, 0, 0)).toEqual({ recs: [mine], units: 2 });
  const xBefore = proto.x;
  proto.x = -1;                                 // off the map: not ours
  expect(aiStackAt(t, 1, -1, 5, 2, 0, 0)).toEqual({ recs: [], units: 0 });
  proto.x = xBefore;
  proto.types = [0xff, 1, 0xff, 0xff];          // lead slot empty
  expect(aiStackAt(t, 1, 4, 5, 2, 0, 0)).toEqual({ recs: [], units: 0 });
  proto.types = [1, 0xff, 0xff, 0xff];
  proto.baseMove = [0, 0, 0, 0];
  t.aiOrders[mine]!.front = 0;
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 0)).toEqual({ recs: [mine], units: 1 });   // minMoves 0 does not test moves
  const before = t.armies.length;
  const add = (units: number) => {
    const a = structuredClone(proto);
    a.types = [0, 1, 2, 3].map((v, i) => i < units ? 1 : 0xff);
    a.baseMove = [8, 8, 8, 8];
    a.x = 4; a.y = 5; a.owner = 1;
    t.armies.push(a);
  };
  add(3); add(3); add(3); add(1);
  syncAIOrders(t);
  const hi = t.armies.length - 1;
  // 1 then 3 then 3 fit (7); the next 3 would pass 8 and is skipped; the original record fills the eighth
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 0)).toEqual({ recs: [hi, hi - 1, hi - 2, mine], units: 8 });
  expect(hi - 3).toBe(before);
  expect(t.armies[before]!.x).toBe(4);
  // eight one-unit records: the newest eight, not a ninth
  t.armies.length = before;
  t.aiOrders.length = Math.min(before, t.aiOrders.length);
  for (let n = 0; n < 9; n++) add(1);
  proto.x = 9;
  syncAIOrders(t);
  const top = t.armies.length - 1;
  const eight = aiStackAt(t, 1, 4, 5, 0, 0, 0);
  expect(eight.units).toBe(8);
  expect(eight.recs).toEqual([top, top - 1, top - 2, top - 3, top - 4, top - 5, top - 6, top - 7]);
  // index 100 is past the record table
  t.armies.length = before;
  for (const a of t.armies) { a.x = 0; a.y = 0; }
  while (t.armies.length < 100) {
    const a = structuredClone(proto);
    a.x = 0; a.y = 0; a.owner = 1;
    t.armies.push(a);
  }
  const past = structuredClone(proto);
  past.x = 4; past.y = 5; past.owner = 1; past.types = [1, 0xff, 0xff, 0xff];
  t.armies.push(past);
  syncAIOrders(t);
  expect(t.armies.length).toBe(101);
  expect(aiStackAt(t, 1, 4, 5, 0, 0, 0)).toEqual({ recs: [], units: 0 });
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a stack with movement left ignores orders and still stops at eight units', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const mine = t.armies.findIndex(a => a.owner === 1);
  expect(mine).toBeGreaterThanOrEqual(0);
  const proto = t.armies[mine]!;
  proto.x = 4;
  proto.y = 5;
  proto.types = [1, 2, 0xff, 0xff];
  proto.mp = 3;
  syncAIOrders(t);
  t.aiOrders[mine]!.type = 4;          // orders are not consulted
  t.aiOrders[mine]!.front = 7;
  const calls = t.rngCalls;
  expect(aiStackAtAny(t, 1, 4, 5, 0)).toEqual({ recs: [mine], units: 2 });
  expect(aiStackAtAny(t, 1, 4, 5, 4)).toEqual({ recs: [], units: 0 });   // 3 < 4
  expect(aiStackAtAny(t, 1, 4, 5, 3)).toEqual({ recs: [mine], units: 2 });
  proto.mp = 0;
  expect(aiStackAtAny(t, 1, 4, 5, 0)).toEqual({ recs: [mine], units: 2 });   // minMP 0 does not test MP
  proto.x = -1;
  expect(aiStackAtAny(t, 1, -1, 5, 0)).toEqual({ recs: [], units: 0 });
  proto.x = 4;
  proto.types = [0xff, 1, 0xff, 0xff];
  expect(aiStackAtAny(t, 1, 4, 5, 0)).toEqual({ recs: [], units: 0 });
  proto.types = [1, 0xff, 0xff, 0xff];
  const before = t.armies.length;
  const add = (units: number, mp: number) => {
    const a = structuredClone(proto);
    a.types = [0, 1, 2, 3].map((v, i) => i < units ? 1 : 0xff);
    a.x = 4; a.y = 5; a.owner = 1; a.mp = mp;
    t.armies.push(a);
  };
  add(3, 9); add(3, 1); add(3, 9); add(1, 9);
  const hi = t.armies.length - 1;
  // MP is not a reason to skip the low-MP record of 3; it still does not fit
  expect(aiStackAtAny(t, 1, 4, 5, 0)).toEqual({ recs: [hi, hi - 1, hi - 2, mine], units: 8 });
  expect(hi - 3).toBe(before);
  expect(t.rngCalls).toBe(calls);
  expect(t.aiOrders[mine]!.type).toBe(4);
  expect(proto.x).toBe(4);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('an idle hero city becomes role 13 and the hero is not sent', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  initAIBlock(t, 1);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  expect(owned).toBeGreaterThanOrEqual(0);
  const c = t.cities[owned]!;
  const mine = t.armies.findIndex(a => a.owner === 1);
  expect(mine).toBeGreaterThanOrEqual(0);
  const hero = t.armies[mine]!;
  const homeX = hero.x, homeY = hero.y;
  hero.types = [0x1c, 0xff, 0xff, 0xff];
  hero.x = c.x + 1;
  hero.y = c.y;
  syncAIOrders(t);
  t.aiOrders[mine]!.type = 0;
  t.aiOrders[mine]!.front = 0;
  t.ai[1]!.cflags[owned] = 0x20;
  t.ai[1]!.role[owned] = 4;
  c.production = -1;
  c.progress = 0;
  const orders = t.aiOrders.map(o => ({ ...o }));
  const calls = t.rngCalls;
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(13);
  expect(hero.x).toBe(c.x + 1);
  expect(hero.y).toBe(c.y);
  expect(t.aiOrders).toEqual(orders);
  expect(t.ai[1]!.cflags[owned]).toBe(0x20);
  t.ai[1]!.role[owned] = 4;
  c.production = 7;
  c.progress = 1;                              // Wolfriders take 2: already producing
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(4);
  c.production = -1;
  c.progress = 0;
  t.ai[1]!.role[owned] = 7;                    // staging is not asked
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(7);
  t.ai[1]!.role[owned] = 4;
  t.ai[1]!.cflags[owned] = 0;                  // the hero bit is not invented here
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(4);
  t.ai[1]!.cflags[owned] = 0x20;
  hero.types = [0x1c, 15, 0xff, 0xff];         // Giant Bats fly: do not send, do not retitle
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(4);
  expect(hero.x).toBe(c.x + 1);
  expect(t.aiOrders[mine]!.type).toBe(0);
  hero.types = [1, 0xff, 0xff, 0xff];          // no hero: not role 13
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(4);
  hero.x = homeX;
  hero.y = homeY;
  hero.types = [0x1c, 0xff, 0xff, 0xff];       // on the city tile, not the strike tile
  aiStepHeroCities(t, w, 1);
  expect(t.ai[1]!.role[owned]).toBe(4);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.ai[1]!.role[owned]).not.toBe(13);
});

test('a new group id is the first unused id from 1 and stops at 100 records', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const other = t.armies.findIndex(a => a.owner === 0 && (a.types[0] ?? 0xff) !== 0xff);
  expect(other).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  const x = t.armies[mine]!.x;
  expect(aiNewGroup(t, 1)).toBe(1);
  t.aiOrders[other]!.group = 1;
  expect(aiNewGroup(t, 1)).toBe(1);                 // another side does not take an id
  t.aiOrders[mine]!.group = 1;
  expect(aiNewGroup(t, 1)).toBe(2);
  t.aiOrders[mine]!.group = 257;                    // low byte 1
  expect(aiNewGroup(t, 1)).toBe(2);
  t.aiOrders[mine]!.group = 0;
  expect(aiNewGroup(t, 1)).toBe(1);                 // 0 is not an id
  t.aiOrders[mine]!.group = 255;
  expect(aiNewGroup(t, 1)).toBe(1);                 // 255 is never issued
  t.armies[mine]!.x = -1;
  t.aiOrders[mine]!.group = 1;
  expect(aiNewGroup(t, 1)).toBe(2);                 // off the map still holds the id
  t.armies[mine]!.x = x;
  t.armies[mine]!.types = [0xff, 1, 0xff, 0xff];
  expect(aiNewGroup(t, 1)).toBe(1);                 // an empty lead holds nothing
  t.armies[mine]!.types = [1, 0xff, 0xff, 0xff];
  t.aiOrders[mine]!.group = 2;
  const proto = t.armies[mine]!;
  const extra = structuredClone(proto);
  extra.owner = 1;
  extra.types = [1, 0xff, 0xff, 0xff];
  extra.x = 4;
  t.armies.push(extra);
  syncAIOrders(t);
  const hi = t.armies.length - 1;
  t.aiOrders[hi]!.group = 1;
  expect(aiNewGroup(t, 1)).toBe(3);                 // 1 and 2 taken
  for (const a of t.armies) a.types = [0xff, 0xff, 0xff, 0xff];
  while (t.armies.length < 101) {
    const a = structuredClone(proto);
    a.owner = 1;
    a.types = [0xff, 0xff, 0xff, 0xff];
    t.armies.push(a);
  }
  t.armies[100]!.owner = 1;
  t.armies[100]!.types = [1, 0xff, 0xff, 0xff];
  t.aiOrders[100] = clearAIOrder();
  t.aiOrders[100]!.group = 1;                       // index 100 is past the record table
  expect(t.armies.length).toBeGreaterThan(100);
  expect(aiNewGroup(t, 1)).toBe(1);
  expect(t.aiOrders[mine]!.group).toBe(2);          // nothing was written
  expect(t.armies[mine]!.x).toBe(x);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);

});
test('an order destination is the city corner and type 4 writes nothing', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  const foe = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  const site = t.cities.findIndex((c, i) => i >= t.cityCount && c.sType >= 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  expect(foe).toBeGreaterThanOrEqual(0);
  expect(site).toBeGreaterThanOrEqual(0);
  const a = t.armies[mine]!;
  const o = t.aiOrders[mine]!;
  const homeX = a.x, homeY = a.y;
  const calls = t.rngCalls;
  o.destX = 3; o.destY = 4; o.type = 0; o.front = 6; o.group = 9;
  a.x = t.cities[owned]!.x - 3;
  a.y = t.cities[owned]!.y - 3;                 // northwest of an own city: still the far corner
  aiOrderDest(t, 1, mine, 4, owned);
  expect(o.destX).toBe(3);
  expect(o.destY).toBe(4);                       // type 4 writes nothing
  aiOrderDest(t, 1, mine, 1, owned);
  expect(o.destX).toBe(t.cities[owned]!.x + 1);
  expect(o.destY).toBe(t.cities[owned]!.y + 1);
  expect(o.type).toBe(0);
  expect(o.front).toBe(6);
  expect(o.group).toBe(9);
  a.x = t.cities[foe]!.x - 3;
  a.y = t.cities[foe]!.y - 3;                    // northwest of a foreign city: the near corner
  aiOrderDest(t, 1, mine, 1, foe);
  expect(o.destX).toBe(t.cities[foe]!.x);
  expect(o.destY).toBe(t.cities[foe]!.y);
  a.x = t.cities[foe]!.x + 4;
  a.y = t.cities[foe]!.y;                        // east of it: step x only
  aiOrderDest(t, 1, mine, 1, foe);
  expect(o.destX).toBe(t.cities[foe]!.x + 1);
  expect(o.destY).toBe(t.cities[foe]!.y);
  a.x = t.cities[site]!.x + 4;
  a.y = t.cities[site]!.y;                       // a site is not this side's city
  aiOrderDest(t, 1, mine, 1, site);
  expect(o.destX).toBe(t.cities[site]!.x + 1);
  expect(o.destY).toBe(t.cities[site]!.y);
  aiOrderDest(t, 1, mine, 3, site);              // type 3 is the site tile, past cityCount
  expect(o.destX).toBe(t.cities[site]!.x);
  expect(o.destY).toBe(t.cities[site]!.y);
  a.x = 6; a.y = 7;
  aiOrderDest(t, 1, mine, 1, t.cities.length);  // outside the table: the record itself
  expect(o.destX).toBe(6);
  expect(o.destY).toBe(7);
  aiOrderDest(t, 1, mine, 2, owned);            // an item order has no city corner
  expect(o.destX).toBe(6);
  expect(o.destY).toBe(7);
  expect(a.x).toBe(6);
  expect(t.aiOrders.length).toBeGreaterThan(mine);
  const hole = t.aiOrders[mine];
  t.aiOrders[mine] = undefined as unknown as AIOrder;
  aiOrderDest(t, 1, mine, 1, owned);            // a missing order is not created
  expect(t.aiOrders[mine]).toBeUndefined();
  t.aiOrders[mine] = hole!;
  expect(t.rngCalls).toBe(calls);
  a.x = homeX; a.y = homeY;
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('setting orders groups more than one unit and does not move the stack', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  expect(owned).toBeGreaterThanOrEqual(0);
  const a = t.armies[mine]!;
  const o = t.aiOrders[mine]!;
  const homeX = a.x, homeY = a.y, mp = a.mp;
  for (const ord of t.aiOrders) ord.group = 0;
  o.front = 3; o.home = 0xff; o.flags = 0x2a0; o.destX = 9; o.destY = 8;   // done | continue | released
  a.types = [1, 2, 0xff, 0xff];
  const calls = t.rngCalls;
  aiSetOrders(t, 1, [], 1, owned, 0);
  expect(o.type).toBe(0);                            // an empty list writes nothing
  expect(o.group).toBe(0);
  aiSetOrders(t, 1, [mine], 1, owned, 0x100);
  expect(o.type).toBe(1);
  expect(o.target).toBe(owned & 0xff);
  expect(o.group).toBe(1);                           // two units share a new id
  expect(o.front).toBe(3);
  expect(o.home).toBe(0xff);
  expect(o.flags).toBe(0x300);                       // continue and released cleared, expedition kept, done kept
  expect(o.destX).toBe(t.cities[owned]!.x + 1);
  expect(o.destY).toBe(t.cities[owned]!.y + 1);
  expect(a.x).toBe(homeX);
  expect(a.y).toBe(homeY);
  expect(a.mp).toBe(mp);
  a.types = [1, 0xff, 0xff, 0xff];
  o.group = 4;
  aiSetOrders(t, 1, [mine], 4, owned, 0);
  expect(o.group).toBe(0);                           // one unit is not a group
  expect(o.type).toBe(4);
  expect(o.destX).toBe(t.cities[owned]!.x + 1);     // type 4 keeps the destination
  expect(o.destY).toBe(t.cities[owned]!.y + 1);
  const extra = structuredClone(a);
  extra.types = [1, 0xff, 0xff, 0xff];
  extra.x = homeX; extra.y = homeY; extra.owner = 1;
  t.armies.push(extra);
  syncAIOrders(t);
  const hi = t.armies.length - 1;
  for (const ord of t.aiOrders) ord.group = 0;
  t.aiOrders[hi]!.front = 1;
  aiSetOrders(t, 1, [hi, mine], 0x101, owned, 0);
  expect(t.aiOrders[hi]!.group).toBe(1);
  expect(o.group).toBe(1);                           // both records, one id
  expect(o.type).toBe(1);                            // low byte
  expect(t.aiOrders[hi]!.type).toBe(1);
  expect(t.aiOrders[hi]!.front).toBe(1);
  expect(t.armies[hi]!.x).toBe(homeX);
  expect(a.x).toBe(homeX);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.aiOrders[mine]?.group ?? 0).toBe(0);
});

test('clearing orders zeroes type and target and does not move the stack', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const a = t.armies[mine]!;
  const o = t.aiOrders[mine]!;
  const homeX = a.x, homeY = a.y, mp = a.mp;
  const calls = t.rngCalls;
  o.type = 1; o.target = 12; o.front = 3; o.home = 0xff; o.group = 9;
  o.flags = 0x2a0; o.destX = 9; o.destY = 8;          // done | continue | released
  aiClearOrders(t, [], true, 0x40);
  expect(o.type).toBe(1);                             // an empty list writes nothing
  expect(o.destX).toBe(9);
  aiClearOrders(t, [mine], false, 0x40);
  expect(o.type).toBe(0);
  expect(o.target).toBe(0);
  expect(o.destX).toBe(9);                            // the destination stays
  expect(o.destY).toBe(8);
  expect(o.flags).toBe(0x2e0);                        // stuck ORed; continue and released stay
  expect(o.group).toBe(9);
  expect(o.front).toBe(3);
  expect(o.home).toBe(0xff);
  expect(a.x).toBe(homeX);
  expect(a.y).toBe(homeY);
  expect(a.mp).toBe(mp);
  aiClearOrders(t, [mine], true, 0);
  expect(o.destX).toBe(-1);
  expect(o.destY).toBe(-1);
  expect(o.flags).toBe(0x2e0);                        // ORing 0 clears nothing
  expect(o.group).toBe(9);
  const extra = structuredClone(a);
  extra.owner = 1; extra.x = homeX; extra.y = homeY;
  t.armies.push(extra);
  syncAIOrders(t);
  const hi = t.armies.length - 1;
  t.aiOrders[hi]!.type = 3; t.aiOrders[hi]!.target = 4;
  t.aiOrders[hi]!.group = 2; t.aiOrders[hi]!.front = 1; t.aiOrders[hi]!.flags = 0x80;
  t.aiOrders[hi]!.destX = 5; t.aiOrders[hi]!.destY = 6;
  o.type = 1; o.target = 7; o.destX = 9; o.destY = 8;
  aiClearOrders(t, [hi, mine], true, 0x40);
  expect(o.type).toBe(0);
  expect(o.target).toBe(0);
  expect(o.destX).toBe(-1);
  expect(t.aiOrders[hi]!.type).toBe(0);
  expect(t.aiOrders[hi]!.target).toBe(0);
  expect(t.aiOrders[hi]!.destX).toBe(-1);
  expect(t.aiOrders[hi]!.destY).toBe(-1);
  expect(t.aiOrders[hi]!.flags).toBe(0xc0);           // continue kept, stuck ORed
  expect(t.aiOrders[hi]!.group).toBe(2);
  expect(t.aiOrders[hi]!.front).toBe(1);
  expect(t.armies[hi]!.x).toBe(homeX);
  expect(a.x).toBe(homeX);
  const other = t.armies.findIndex((u, i) => i !== mine && i !== hi && u.owner === 0 && (u.types[0] ?? 0xff) !== 0xff);
  expect(other).toBeGreaterThanOrEqual(0);
  t.aiOrders[other]!.type = 2;
  t.aiOrders[other]!.target = 3;
  const hole = t.aiOrders[mine];
  t.aiOrders[mine] = undefined as unknown as AIOrder;
  aiClearOrders(t, [mine, other], true, 0x40);
  expect(t.aiOrders[mine]).toBeUndefined();           // a missing order is not created
  expect(t.aiOrders[other]!.type).toBe(0);            // the other index still clears
  expect(t.aiOrders[other]!.target).toBe(0);
  t.aiOrders[mine] = hole!;
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('retargeting writes type and target and does not move the stack', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const owned = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  const site = t.cities.findIndex((c, i) => i >= t.cityCount && c.sType >= 2);
  expect(owned).toBeGreaterThanOrEqual(0);
  expect(site).toBeGreaterThanOrEqual(0);
  const a = t.armies[mine]!;
  const o = t.aiOrders[mine]!;
  const homeX = a.x, homeY = a.y, mp = a.mp;
  const calls = t.rngCalls;
  o.type = 0; o.target = 0; o.front = 3; o.home = 0xff; o.group = 9;
  o.flags = 0x2a0; o.destX = 9; o.destY = 8;
  aiRetarget(t, 1, [], 1, owned, true);
  expect(o.type).toBe(0);                            // an empty list writes nothing
  expect(o.destX).toBe(9);
  aiRetarget(t, 1, [mine], 1, owned, false);
  expect(o.type).toBe(1);
  expect(o.target).toBe(owned & 0xff);
  expect(o.destX).toBe(9);                           // setDest false leaves the destination
  expect(o.destY).toBe(8);
  expect(o.flags).toBe(0x2a0);                       // continue and released are not cleared
  expect(o.group).toBe(9);                           // no new group id
  expect(o.front).toBe(3);
  expect(o.home).toBe(0xff);
  expect(a.x).toBe(homeX);
  expect(a.mp).toBe(mp);
  aiRetarget(t, 1, [mine], 1, owned, true);
  expect(o.destX).toBe(t.cities[owned]!.x + 1);     // type 1 is the far corner
  expect(o.destY).toBe(t.cities[owned]!.y + 1);
  expect(o.flags).toBe(0x2a0);
  expect(o.group).toBe(9);
  aiRetarget(t, 1, [mine], 4, owned, true);
  expect(o.type).toBe(4);
  expect(o.destX).toBe(t.cities[owned]!.x + 1);     // type 4 keeps the destination
  expect(o.destY).toBe(t.cities[owned]!.y + 1);
  aiRetarget(t, 1, [mine], 3, site, true);
  expect(o.type).toBe(3);
  expect(o.target).toBe(site & 0xff);
  expect(o.destX).toBe(t.cities[site]!.x);          // a site past cityCount
  expect(o.destY).toBe(t.cities[site]!.y);
  const extra = structuredClone(a);
  extra.owner = 1; extra.x = homeX; extra.y = homeY;
  extra.types = [1, 0xff, 0xff, 0xff];
  t.armies.push(extra);
  syncAIOrders(t);
  const hi = t.armies.length - 1;
  t.aiOrders[hi]!.group = 4; t.aiOrders[hi]!.flags = 0x20; t.aiOrders[hi]!.front = 1;
  t.aiOrders[hi]!.destX = 2; t.aiOrders[hi]!.destY = 3;
  aiRetarget(t, 1, [hi, mine], 0x101, owned, false);
  expect(o.type).toBe(1);                            // low byte
  expect(t.aiOrders[hi]!.type).toBe(1);
  expect(t.aiOrders[hi]!.target).toBe(owned & 0xff);
  expect(o.group).toBe(9);
  expect(t.aiOrders[hi]!.group).toBe(4);             // each record keeps its own id
  expect(t.aiOrders[hi]!.flags).toBe(0x20);
  expect(t.aiOrders[hi]!.front).toBe(1);
  expect(t.aiOrders[hi]!.destX).toBe(2);             // setDest false
  expect(o.flags).toBe(0x2a0);
  expect(a.x).toBe(homeX);
  expect(t.armies[hi]!.x).toBe(homeX);
  const hole = t.aiOrders[mine];
  t.aiOrders[mine] = undefined as unknown as AIOrder;
  aiRetarget(t, 1, [mine], 1, owned, true);
  expect(t.aiOrders[mine]).toBeUndefined();          // a missing order is not created
  t.aiOrders[mine] = hole!;
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  expect(played.aiOrders[mine]?.type ?? 0).toBe(0);
});

test('disbanding one slot clears it and does not remove the record', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const a = t.armies[mine]!;
  const n = t.armies.length;
  const homeX = a.x, homeY = a.y, mp = a.mp, name = a.name;
  const calls = t.rngCalls;
  const o = t.aiOrders[mine]!;
  o.type = 1; o.target = 4; o.group = 9; o.flags = 0x2a0; o.destX = 9; o.destY = 8;
  a.types = [2, 4, 0xff, 0xff];
  a.baseMove = [8, 10, 0, 0];
  a.strength = [3, 5, 0, 0];
  a.upkeep = [1, 2, 0, 0];
  a.xp = [0, 7, 0, 0];
  a.medals = [1, 2, 0, 0];
  a.sprite = 0x1d; a.power = 99; a.items = [0, 0, 0, 0];
  aiDisbandUnit(t, w, mine, 3);
  expect(a.types[1]).toBe(4);                         // an empty slot writes nothing
  expect(a.power).toBe(99);
  expect(t.armies.length).toBe(n);
  aiDisbandUnit(t, w, t.armies.length, 0);
  expect(t.armies.length).toBe(n);                    // a missing record is not created
  aiDisbandUnit(t, w, mine, 1);
  expect(a.types).toEqual([2, 0xff, 0xff, 0xff]);
  expect(a.baseMove).toEqual([8, 0, 0, 0]);
  expect(a.strength).toEqual([3, 0, 0, 0]);
  expect(a.upkeep).toEqual([1, 0, 0, 0]);
  expect(a.xp).toEqual([0, 0, 0, 0]);
  expect(a.medals).toEqual([1, 0, 0, 0]);
  expect(a.sprite).toBe(2);                           // the lead type's id, not the old 0x1D
  expect(a.power).toBe(6);                            // strength 3 times 2
  expect(a.x).toBe(homeX);
  expect(a.y).toBe(homeY);
  expect(a.mp).toBe(mp);
  expect(a.name).toBe(name);
  expect(o.type).toBe(1);
  expect(o.group).toBe(9);
  expect(o.flags).toBe(0x2a0);
  expect(o.destX).toBe(9);
  expect(t.armies.length).toBe(n);                    // the record stays
  aiDisbandUnit(t, w, mine, 0);
  expect(a.types[0]).toBe(0xff);                      // emptied, and not removed
  expect(a.sprite).toBe(2);                           // an empty record keeps sprite and power
  expect(a.power).toBe(6);
  expect(a.x).toBe(homeX);
  expect(t.armies.length).toBe(n);
  expect(o.type).toBe(1);
  a.types = [0x1c, 4, 0xff, 0xff];
  a.baseMove = [14, 10, 0, 0];
  a.strength = [5, 5, 0, 0];
  a.upkeep = [0, 2, 0, 0];
  a.xp = [3, 7, 0, 0];
  a.medals = [0, 2, 0, 0];
  a.sprite = 0x1d; a.power = 99;
  const it = t.items[0]!;
  it.status = 3; it.carrier = mine; it.x = 0; it.y = 0; it.type = 1;
  a.items = [1, 0, 0, 0];
  aiDisbandUnit(t, w, mine, 1);                       // the companion, not the hero
  expect(a.types).toEqual([0x1c, 0xff, 0xff, 0xff]);
  expect(a.sprite).toBe(0x1c);                        // female 0x1D does not survive
  expect(a.power).toBe(10);
  expect(a.items).toEqual([1, 0, 0, 0]);              // items stay while the hero stays
  expect(it.status).toBe(3);
  expect(it.carrier).toBe(mine);
  expect(a.x).toBe(homeX);
  aiDisbandUnit(t, w, mine, 0);
  expect(a.types[0]).toBe(0xff);
  expect(a.items).toEqual([0, 0, 0, 0]);
  expect(it.status).toBe(1);                          // on the ground at the record's tile
  expect(it.x).toBe(homeX);
  expect(it.y).toBe(homeY);
  expect(it.carrier).toBe(-1);
  expect(a.sprite).toBe(0x1c);                        // empty: sprite and power stay
  expect(a.power).toBe(10);
  expect(a.x).toBe(homeX);
  expect(t.armies.length).toBe(n);
  let wx = -1, wy = -1;
  for (let y = 0; y < MAP_H && wx < 0; y++) {
    for (let x = 0; x < MAP_W; x++) if (terrainAt(t, w, x, y) === 2) { wx = x; wy = y; break; }
  }
  expect(wx).toBeGreaterThanOrEqual(0);
  a.x = wx; a.y = wy;
  a.types = [0x1c, 0xff, 0xff, 0xff];
  a.strength = [5, 0, 0, 0];
  a.sprite = 0x1d;
  it.status = 3; it.carrier = mine; it.x = 0; it.y = 0;
  a.items = [1, 0, 0, 0];
  aiDisbandUnit(t, w, mine, 0);
  expect(it.status).toBe(0);                          // terrain 2 sinks the items
  expect(it.x).toBe(-1);
  expect(it.y).toBe(-1);
  expect(it.carrier).toBe(-1);
  expect(a.x).toBe(wx);                               // the record does not move
  expect(a.y).toBe(wy);
  expect(a.sprite).toBe(0x1d);                        // emptied before the sprite write
  expect(t.armies.length).toBe(n);
  expect(t.rngCalls).toBe(calls);
  const other = t.armies.findIndex((u, i) => i !== mine && (u.types[0] ?? 0xff) !== 0xff);
  expect(other).toBeGreaterThanOrEqual(0);
  expect(t.armies[other]!.x).toBe(s.armies[other]!.x);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('disbanding a stack removes this side\'s emptied records and does not move the rest', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  const other = t.armies.findIndex(a => a.owner === 0 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  expect(other).toBeGreaterThanOrEqual(0);
  const keep = structuredClone(t.armies[mine]!);
  keep.types = [2, 0xff, 0xff, 0xff];
  keep.strength = [3, 0, 0, 0];
  keep.medals = [4, 0, 0, 0];
  keep.items = [0, 0, 0, 0];
  const doomed = structuredClone(t.armies[mine]!);
  doomed.types = [1, 2, 3, 4];
  doomed.baseMove = [8, 8, 8, 8];
  doomed.strength = [1, 1, 1, 1];
  doomed.upkeep = [0, 0, 0, 0];
  doomed.xp = [0, 0, 0, 0];
  doomed.medals = [0, 0, 0, 0];
  doomed.items = [0, 0, 0, 0];
  const foreign = structuredClone(t.armies[other]!);
  foreign.x = 3; foreign.y = 5;
  foreign.types = [6, 7, 0xff, 0xff];
  foreign.strength = [2, 2, 0, 0];
  foreign.items = [0, 0, 0, 0];
  const already = structuredClone(t.armies[mine]!);
  already.types = [0xff, 0xff, 0xff, 0xff];
  already.items = [0, 0, 0, 0];
  const foreignEmpty = structuredClone(t.armies[other]!);
  foreignEmpty.types = [0xff, 0xff, 0xff, 0xff];
  foreignEmpty.items = [0, 0, 0, 0];
  t.armies.push(keep, doomed, foreign, already, foreignEmpty);
  syncAIOrders(t);
  const base = t.armies.length - 5;
  const iKeep = base, iDoom = base + 1, iFor = base + 2, iEmpty = base + 3, iForEmpty = base + 4;
  const keepX = t.armies[iKeep]!.x, keepY = t.armies[iKeep]!.y, keepMp = t.armies[iKeep]!.mp;
  const calls = t.rngCalls;
  t.aiOrders[iKeep]!.type = 1; t.aiOrders[iKeep]!.group = 6;
  t.aiOrders[iDoom]!.type = 3; t.aiOrders[iDoom]!.group = 7;
  t.aiOrders[iFor]!.type = 2;
  t.aiOrders[iEmpty]!.type = 4;
  t.aiOrders[iForEmpty]!.type = 5;
  const it = t.items[0]!;
  it.status = 3; it.carrier = iDoom; it.x = 0; it.y = 0;
  t.armies[iDoom]!.types = [0x1c, 2, 3, 4];
  t.armies[iDoom]!.items = [1, 0, 0, 0];
  const later = t.items[1]!;
  later.status = 3; later.carrier = iForEmpty; later.x = 1; later.y = 1;
  aiDisbandStack(t, w, 1, []);
  expect(t.armies.length).toBe(base + 4);              // the empty list still removes p's empty record
  expect(t.armies[iEmpty]!.owner).toBe(0);             // iEmpty is gone; the foreign empty slid down
  expect(t.armies[iEmpty]!.types[0]).toBe(0xff);
  expect(t.aiOrders[iKeep]!.type).toBe(1);             // orders below the hole stay
  expect(t.aiOrders[iDoom]!.type).toBe(3);
  expect(later.carrier).toBe(iForEmpty - 1);           // a carrier above the hole shifts
  const fx = t.armies[iFor]!.x, fy = t.armies[iFor]!.y;
  aiDisbandStack(t, w, 1, [iDoom, iFor]);
  expect(t.armies.length).toBe(base + 3);              // the doomed record is gone; the foreign one stays
  expect(t.armies.some(u => u.owner === 1 && u.items[0] === 1)).toBe(false);
  const kept = t.armies.findIndex(u => u.owner === 1 && u.medals[0] === 4);
  expect(kept).toBeGreaterThanOrEqual(0);
  expect(t.armies[kept]!.x).toBe(keepX);               // a survivor does not move
  expect(t.armies[kept]!.y).toBe(keepY);
  expect(t.armies[kept]!.mp).toBe(keepMp);
  expect(t.armies[kept]!.types[0]).toBe(2);
  expect(t.aiOrders[kept]!.type).toBe(1);
  expect(t.aiOrders[kept]!.group).toBe(6);
  const emptied = t.armies.findIndex(u => u.owner === 0 && u.x === fx && u.y === fy);
  expect(emptied).toBeGreaterThanOrEqual(0);           // the other side is emptied and stays
  expect(t.armies[emptied]!.types[0]).toBe(0xff);
  expect(later.carrier).toBe(iForEmpty - 2);           // both removals were below this carrier
  expect(it.status).toBe(1);                           // dropped once, at the doomed record's old tile
  expect(it.x).toBe(doomed.x);
  expect(it.y).toBe(doomed.y);
  expect(it.carrier).toBe(-1);
  expect(t.aiOrders.some(ord => ord.type === 3)).toBe(false);   // the removed record's order is gone
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a stack\'s size, hero and minimum MP do not move it', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const homeX = t.armies[mine]!.x, homeY = t.armies[mine]!.y, homeMp = t.armies[mine]!.mp;
  const calls = t.rngCalls;
  const nOrders = t.aiOrders.length;
  const slow = structuredClone(t.armies[mine]!);
  slow.types = [2, 3, 0xff, 0xff];
  slow.mp = 12;
  const hero = structuredClone(t.armies[mine]!);
  hero.types = [4, 0x1c, 0xff, 0xff];
  hero.mp = 40;
  const high = structuredClone(t.armies[mine]!);
  high.types = [1, 0xff, 0xff, 0xff];
  high.mp = 200;
  t.armies.push(slow, hero, high);
  const base = t.armies.length - 3;
  const iSlow = base, iHero = base + 1, iHigh = base + 2;
  expect(aiStackUnits(t, [])).toBe(0);
  expect(aiStackHasHero(t, [])).toBe(false);
  expect(aiStackMinMP(t, [])).toBe(100);
  expect(aiStackUnits(t, [iSlow, iHero])).toBe(4);       // two plus two
  expect(aiStackHasHero(t, [iSlow])).toBe(false);
  expect(aiStackHasHero(t, [iSlow, iHero])).toBe(true);  // the hero is not the lead slot
  expect(aiStackMinMP(t, [iSlow, iHero])).toBe(12);
  expect(aiStackMinMP(t, [iHigh])).toBe(100);            // 200 does not fall below the floor
  expect(aiStackMinMP(t, [iHigh, iSlow])).toBe(12);
  t.armies[iSlow]!.mp = 100;
  expect(aiStackMinMP(t, [iSlow])).toBe(100);
  t.armies[iSlow]!.mp = 101;
  expect(aiStackMinMP(t, [iSlow])).toBe(100);            // 101 is not under 100
  t.armies[iSlow]!.mp = 99;
  expect(aiStackMinMP(t, [iSlow])).toBe(99);
  t.armies[iSlow]!.mp = 256 + 7;
  expect(aiStackMinMP(t, [iSlow])).toBe(7);              // the low byte
  expect(aiStackUnits(t, [999, iSlow])).toBe(2);         // a missing record adds nothing
  expect(aiStackHasHero(t, [999])).toBe(false);
  expect(aiStackMinMP(t, [999])).toBe(100);
  t.armies[iHero]!.types = [0x1d, 0xff, 0xff, 0xff];
  expect(aiStackHasHero(t, [iHero])).toBe(false);        // 0x1D is not a hero
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.armies[iSlow]!.x).toBe(homeX);                // the reads do not move
  expect(t.armies[iHero]!.y).toBe(homeY);
  expect(t.armies.length).toBe(base + 3);
  expect(t.aiOrders.length).toBe(nOrders);               // no order word is created
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the lead record is the highest signed fight order and does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const homeX = t.armies[mine]!.x, homeMp = t.armies[mine]!.mp;
  const calls = t.rngCalls;
  const fo = t.fightOrder;
  expect(fo.length).toBe(9 * 29);
  const row = (p: number, type: number) => (p >= 0 && p < 8 ? p : 8) * 29 + type;
  fo[row(1, 2)] = 1;
  fo[row(1, 4)] = 9;
  fo[row(1, 1)] = 0xff;
  fo[row(1, 30)] = 80;                                   // type 30 is not compared
  fo[row(8, 2)] = 1;
  fo[row(8, 4)] = 9;
  fo[0 * 29 + 2] = 50;                                   // side 0 must not be read for side 8
  const left = structuredClone(t.armies[mine]!);
  left.types = [2, 1, 0xff, 0xff];
  left.mp = 11;
  const right = structuredClone(t.armies[mine]!);
  right.types = [4, 30, 0xff, 0xff];
  right.mp = 11;
  t.armies.push(left, right);
  const base = t.armies.length - 2;
  const iL = base, iR = base + 1;
  const saved = fo[row(1, 4)];
  expect(aiStackLead(t, 1, [])).toBe(-1);
  expect(aiStackLead(t, 1, [iL, iR])).toBe(iR);          // 9 beats 1; type 30 is ignored
  expect(aiStackLead(t, 1, [iR, iL])).toBe(iR);          // list order, not army order
  fo[row(1, 4)] = 1;                                     // a tie stays with the earlier record
  expect(aiStackLead(t, 1, [iL, iR])).toBe(iL);
  fo[row(1, 2)] = 0xff;
  fo[row(1, 4)] = 0xff;                                  // signed -1 never beats the start
  expect(aiStackLead(t, 1, [iL, iR])).toBe(iL);
  fo[row(1, 2)] = 1;
  fo[row(1, 4)] = 9;
  expect(aiStackLead(t, 8, [iL, iR])).toBe(iR);          // outside 0..7 reads row 8
  expect(aiStackLead(t, -1, [iL, iR])).toBe(iR);
  expect(aiStackLead(t, 1, [999, iR])).toBe(iR);         // a missing record is skipped
  expect(aiStackLead(t, 1, [999])).toBe(999);            // nothing scored: still the first index
  expect(fo[row(1, 4)]).toBe(saved);                     // the table is not rewritten
  expect(t.armies[iL]!.x).toBe(homeX);
  expect(t.armies[iL]!.mp).toBe(11);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rngCalls).toBe(calls);
  expect(t.armies.length).toBe(base + 2);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the strike group size is the garrison table and does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const homeX = t.armies[mine]!.x, homeMp = t.armies[mine]!.mp;
  const calls = t.rngCalls;
  const nOrders = t.aiOrders.length;
  const T = [0, 0, 0, 0, 3, 3, 4, 5, 5, 6, 7, 7, 7];
  for (let n = 0; n < 13; n++) expect(aiGarrisonStrike(n, 9)).toBe(T[n]!); // free is 0
  expect(aiGarrisonStrike(13, 0)).toBe(8);
  expect(aiGarrisonStrike(32, 0)).toBe(8);          // past the table, still 8
  expect(aiGarrisonStrike(4, 0)).toBe(1);           // free 3, and 4 - 3 < 3, so g = 1
  expect(aiGarrisonStrike(4, 2)).toBe(1);           // 2/3 is 0, so free stays 3
  expect(aiGarrisonStrike(3, 0)).toBe(0);           // free 3 is not below a count of 3
  expect(aiGarrisonStrike(0, 0)).toBe(0);
  expect(aiGarrisonStrike(4, 8)).toBe(3);           // free 1, and 1 < 1 is false
  expect(aiGarrisonStrike(4, 9)).toBe(3);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.armies.length).toBe(s.armies.length);
  expect(t.aiOrders.length).toBe(nOrders);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('sorting a garrison does not move it', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const homeX = t.armies[mine]!.x, homeMp = t.armies[mine]!.mp;
  const calls = t.rngCalls;
  expect(aiTypeFlag(w, 8, 0)).not.toBe(0);               // Pegasi fly
  expect(aiTypeFlag(w, 8, 5)).toBe(0);
  expect(aiTypeFlag(w, 10, 5)).toBe(1);                  // Catapults, class 1
  expect(aiTypeFlag(w, 10, 0)).toBe(0);
  expect(aiTypeFlag(w, 19, 0)).not.toBe(0);              // Archons fly, class 2, flag 4
  expect(aiTypeFlag(w, 19, 5)).toBe(2);
  expect(aiTypeFlag(w, 19, 4)).not.toBe(0);
  expect(aiTypeFlag(w, 23, 4)).not.toBe(0);              // Wizards, flag 4, not a flyer
  expect(aiTypeFlag(w, 23, 0)).toBe(0);
  expect(aiTypeFlag(w, 2, 0)).toBe(0);                   // Light Inf., no flag
  expect(aiTypeFlag(w, 2, 5)).toBe(0);
  expect(aiTypeFlag(w, 28, 0)).toBe(0);                  // a hero does not fly
  const slot = (type: number, str: number, moves: number) => {
    const a = structuredClone(t.armies[mine]!);
    a.types = [type, 0xff, 0xff, 0xff];
    a.strength = [str, 0, 0, 0];
    a.baseMove = [moves, 0, 0, 0];
    a.mp = 11;
    return a;
  };
  t.armies.push(
    slot(2, 9, 10), slot(10, 1, 10), slot(8, 2, 10), slot(28, 3, 10),
  );
  const base = t.armies.length - 4;
  const list = [0, 1, 2, 3].map(k => ({ rec: base + k, slot: 0 }));
  const b = t.ai[1]!;
  b.role[0] = 0;
  b.turnsOwned[0] = 9;                                   // free is 0, so a count of 4 has g = 3
  const given = list.map(u => ({ ...u }));
  const sorted = aiGarrisonSort(t, w, 1, 0, given);
  expect(sorted.kept).toBe(3);
  expect(sorted.order.map(u => u.rec)).toEqual([base + 3, base + 2, base + 1, base + 0]);
  expect(given).toEqual(list);                           // the caller's list is not the scratch copy
  const tied = [slot(2, 4, 10), slot(2, 4, 10)];
  t.armies.push(...tied);
  const tieAt = t.armies.length - 2;
  const tie = [{ rec: tieAt, slot: 0 }, { rec: tieAt + 1, slot: 0 }];
  const tieOut = aiGarrisonSort(t, w, 1, 0, tie);
  expect(tieOut.kept).toBe(0);                           // the table's 0, and both picks are fast
  expect(tieOut.order.map(u => u.rec)).toEqual([tieAt + 1, tieAt]);
  b.role[0] = 7;
  b.turnsOwned[0] = 9;
  b.fronts[3]!.active = 1; b.fronts[3]!.staging = 0; b.fronts[3]!.flags = 8; b.fronts[3]!.minMoves = 4;
  b.fronts[0]!.active = 1; b.fronts[0]!.staging = 0; b.fronts[0]!.flags = 0; b.fronts[0]!.minMoves = 12;
  t.armies.push(slot(2, 5, 12), slot(2, 8, 1), slot(8, 1, 1), slot(28, 1, 1));
  const slowAt = t.armies.length - 4;
  const slow = [0, 1, 2, 3].map(k => ({ rec: slowAt + k, slot: 0 }));
  const slowOut = aiGarrisonSort(t, w, 1, 0, slow);
  expect(slowOut.kept).toBe(1);                          // thr is 12, not the earlier front's 16
  expect(slowOut.order.map(u => u.rec)).toEqual([slowAt, slowAt + 3, slowAt + 1, slowAt + 2]);
  b.role[0] = 0;
  b.turnsOwned[0] = 0;                                   // free 3 shrinks a count of 4 to g = 1
  t.armies.push(slot(2, 4, 10), slot(2, 3, 10), slot(23, 9, 10), slot(28, 1, 10));
  const lateAt = t.armies.length - 4;
  const late = [0, 1, 2, 3].map(k => ({ rec: lateAt + k, slot: 0 }));
  const lateOut = aiGarrisonSort(t, w, 1, 0, late);
  expect(lateOut.kept).toBe(1);
  expect(lateOut.order.map(u => u.rec)).toEqual([lateAt + 3, lateAt, lateAt + 1, lateAt + 2]);
  b.turnsOwned[0] = 9;
  t.armies.push(slot(2, 1, 10), slot(19, 1, 10), slot(8, 1, 10), slot(8, 1, 10));
  const archAt = t.armies.length - 4;
  const arch = [0, 1, 2, 3].map(k => ({ rec: archAt + k, slot: 0 }));
  const archOut = aiGarrisonSort(t, w, 1, 0, arch);
  expect(archOut.kept).toBe(3);
  expect(archOut.order.map(u => u.rec)).toEqual([archAt + 3, archAt + 1, archAt + 2, archAt]);
  b.role[0] = 7;
  b.fronts[3]!.flags = 0x20; b.fronts[3]!.minMoves = 0;
  b.fronts[0]!.active = 0;
  t.armies.push(slot(23, 8, 5), slot(2, 9, 5), slot(8, 1, 5), slot(28, 1, 5));
  const landAt = t.armies.length - 4;
  const land = [0, 1, 2, 3].map(k => ({ rec: landAt + k, slot: 0 }));
  const landOut = aiGarrisonSort(t, w, 1, 0, land);
  expect(landOut.kept).toBe(2);                          // land non-heroes are slow; flag 4 adds nothing
  expect(landOut.order.map(u => u.rec)).toEqual([landAt + 3, landAt + 2, landAt + 1, landAt]);
  const missed = aiGarrisonSort(t, w, 1, 0, [{ rec: 999, slot: 0 }, { rec: base + 3, slot: 0 }]);
  expect(missed.order.map(u => u.rec)).toEqual([base + 3]);
  expect(aiGarrisonSort(t, w, 1, 0, []).kept).toBe(0);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[base]!.x).toBe(homeX);
  expect(t.armies[base]!.mp).toBe(11);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(b.role[0]).toBe(7);
  expect(b.turnsOwned[0]).toBe(9);
  expect(b.fronts[3]!.flags).toBe(0x20);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('listing a city does not move its units', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const homeMp = t.armies[mine]!.mp;
  const calls = t.rngCalls;
  const b = t.ai[1]!;
  const cityAt = (n: number) => {
    let k = -1;
    for (let i = 0; i < t.cityCount && n >= 0; i++) {
      if (t.cities[i]!.sType >= 2) continue;
      if (n-- === 0) k = i;
    }
    return k;
  };
  const ci = cityAt(0), other = cityAt(1);
  expect(ci).toBeGreaterThanOrEqual(0);
  expect(other).toBeGreaterThan(ci);
  const before = { cOther: b.cflags[other], uOther: b.unitCount[other] };
  expect(aiGarrisonList(t, w, 1, -1).ok).toBe(false);
  expect(aiGarrisonList(t, w, 1, t.cityCount).ok).toBe(false);
  expect(aiGarrisonList(t, w, 8, ci).ok).toBe(false);
  expect(b.cflags[ci]).toBe(0);
  const c = t.cities[ci]!;
  const cx = c.x, cy = c.y;
  for (const a of t.armies) {
    if (a.x >= cx && a.x <= cx + 1 && a.y >= cy && a.y <= cy + 1) a.x = cx + 5;
  }
  const spot = (x: number, y: number, types: number[], owner = 1) => {
    const a = structuredClone(t.armies[mine]!);
    a.x = x; a.y = y; a.owner = owner; a.mp = 11;
    a.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
    a.strength = [1, 1, 1, 1];
    a.baseMove = [10, 10, 10, 10];
    a.items = [0, 0, 0, 0];
    return a;
  };
  t.armies[mine]!.x = cx + 5; t.armies[mine]!.y = cy;
  t.armies.push(
    spot(cx + 2, cy, [2]),                 // outside, even with an order at this city
    spot(cx, cy, [2], 0),                  // a stranger is disbanded (FUN_10010b30 -> FUN_1000fc38)
    spot(cx, cy, [0xff, 2]),               // an empty lead skips the filled slot
    spot(cx + 1, cy, [19]),                // Archon: flies and flag 4
    spot(cx, cy + 1, [0x1c]),              // the lower hero
    spot(cx + 1, cy + 1, [2, 10]),         // type 1 at this city is cleared
    spot(cx, cy, [0x1c, 2]),               // the higher hero
    spot(cx + 1, cy + 1, [8, 23]),         // Pegasi, then a Wizard
  );
  syncAIOrders(t);
  const base = t.armies.length - 8;
  t.aiOrders[base]!.type = 1; t.aiOrders[base]!.target = ci; t.aiOrders[base]!.flags = 3;
  t.aiOrders[base + 3]!.type = 1; t.aiOrders[base + 3]!.target = other; t.aiOrders[base + 3]!.destX = 4;
  t.aiOrders[base + 4]!.type = 2; t.aiOrders[base + 4]!.flags = 0x20; t.aiOrders[base + 4]!.destX = 3; t.aiOrders[base + 4]!.destY = 4;
  t.aiOrders[base + 5]!.type = 1; t.aiOrders[base + 5]!.target = ci; t.aiOrders[base + 5]!.flags = 7; t.aiOrders[base + 5]!.destX = 1;
  b.cflags[ci] = 0x01;
  b.role[ci] = 5; b.turnsOwned[ci] = 4; b.poolCount[ci] = 6;
  const listed = aiGarrisonList(t, w, 1, ci);
  expect(listed.ok).toBe(true);
  expect(listed.list).toEqual([
    { rec: base + 7, slot: 0 }, { rec: base + 7, slot: 1 },
    { rec: base + 6, slot: 0 }, { rec: base + 6, slot: 1 },
    { rec: base + 5, slot: 0 }, { rec: base + 5, slot: 1 },
    { rec: base + 4, slot: 0 },
    { rec: base + 3, slot: 0 },
  ]);
  expect(listed.ordered).toBe(2);                         // the hero's type 2 and the Archon; the cleared order adds 0
  expect(listed.heroes).toBe(2);
  expect(listed.flyers).toBe(2);
  expect(listed.spec).toBe(2);
  expect(listed.heroRec).toBe(base + 4);                  // the lower index wins
  expect(listed.disbanded).toBe(true);                   // the stranger
  expect(b.unitCount[ci]).toBe(9);                        // its unit still counts
  expect(b.cflags[ci]).toBe(0x35);                        // bit 2, the hero bit, and the spec bit
  expect(t.aiOrders[base]!.type).toBe(1);                 // outside the square: not cleared
  expect(t.aiOrders[base]!.target).toBe(ci);
  expect(t.aiOrders[base + 3]!.type).toBe(1);
  expect(t.aiOrders[base + 3]!.destX).toBe(4);
  expect(t.aiOrders[base + 4]!.type).toBe(2);
  expect(t.aiOrders[base + 4]!.flags).toBe(0x20);
  expect(t.aiOrders[base + 5]!.type).toBe(0);
  expect(t.aiOrders[base + 5]!.target).toBe(0);
  expect(t.aiOrders[base + 5]!.flags).toBe(7);
  expect(t.aiOrders[base + 5]!.destX).toBe(1);
  expect(t.armies[base + 1]!.owner).toBe(0);              // the stranger is disbanded, not listed; the record stays
  expect(t.armies[base + 1]!.types).toEqual([0xff, 0xff, 0xff, 0xff]);
  expect(t.armies[base + 2]!.types).toEqual([0xff, 2, 0xff, 0xff]);
  expect(t.armies[base + 7]!.x).toBe(cx + 1);
  expect(t.armies[base + 7]!.mp).toBe(11);
  expect(t.armies[mine]!.x).toBe(cx + 5);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(b.role[ci]).toBe(5);
  expect(b.turnsOwned[ci]).toBe(4);
  expect(b.poolCount[ci]).toBe(6);
  expect(b.cflags[other]).toBe(before.cOther);
  expect(b.unitCount[other]).toBe(before.uOther);

  const bare = cityAt(2);
  expect(bare).toBeGreaterThan(other);
  const bc = t.cities[bare]!;
  for (const a of t.armies) { if (a.x >= bc.x && a.x <= bc.x + 1 && a.y >= bc.y && a.y <= bc.y + 1) { a.x = bc.x + 3; } }
  b.cflags[bare] = 0x30;                                  // stale hero and spec bits
  const none = aiGarrisonList(t, w, 1, bare);
  expect(none.ok).toBe(true);
  expect(none.list).toEqual([]);
  expect(none.heroes).toBe(0);
  expect(none.heroRec).toBe(-1);
  expect(b.unitCount[bare]).toBe(0);
  expect(b.cflags[bare]).toBe(0x04);                      // bit 2 only

  const over = cityAt(3);
  const oc = t.cities[over]!;
  for (const a of t.armies) { if (a.x >= oc.x && a.x <= oc.x + 1 && a.y >= oc.y && a.y <= oc.y + 1) a.x = oc.x + 3; }
  const doom = spot(oc.x, oc.y, [2, 0x1c]);
  doom.items = [1, 0, 0, 0];
  t.armies.push(doom);
  for (let n = 0; n < 8; n++) t.armies.push(spot(oc.x, oc.y, [2, 2, 2, 2]));
  syncAIOrders(t);
  const doomAt = t.armies.length - 9;
  t.aiOrders[doomAt]!.type = 3; t.aiOrders[doomAt]!.flags = 9;
  const it = t.items[0]!;
  it.status = 3; it.carrier = doomAt; it.x = 0; it.y = 0;
  const nBefore = t.armies.length;
  const overflow = aiGarrisonList(t, w, 1, over);
  expect(overflow.list).toHaveLength(32);
  expect(overflow.list[0]).toEqual({ rec: nBefore - 1, slot: 0 });
  expect(overflow.list.every(u => u.rec !== doomAt)).toBe(true);
  expect(overflow.ordered).toBe(2);                       // counted before the disband
  expect(overflow.heroes).toBe(1);                        // the slid hero is seen, then disbanded
  expect(overflow.heroRec).toBe(doomAt);
  expect(overflow.disbanded).toBe(true);
  expect(b.unitCount[over]).toBe(34);
  expect(b.cflags[over]! & 0x20).not.toBe(0);
  expect(t.armies[doomAt]!.types[0]).toBe(0xff);          // emptied, and not removed
  expect(t.armies[doomAt]!.x).toBe(oc.x);
  expect(t.armies[doomAt]!.mp).toBe(11);
  expect(t.armies[doomAt]!.items).toEqual([0, 0, 0, 0]);
  expect(it.status).toBe(1);
  expect(it.x).toBe(oc.x);
  expect(it.y).toBe(oc.y);
  expect(it.carrier).toBe(-1);
  expect(t.aiOrders[doomAt]!.type).toBe(3);               // the order word stays
  expect(t.armies.length).toBe(nBefore);
  expect(t.armies[nBefore - 1]!.x).toBe(oc.x);

  const wrap = structuredClone(s);
  syncAIOrders(wrap);
  const wb = wrap.ai[1]!;
  const wci = wrap.cities.findIndex((c, i) => i < wrap.cityCount && c.sType < 2);
  const wc = wrap.cities[wci]!;
  const kept = structuredClone(wrap.armies[mine]!);
  kept.x = wc.x + 4; kept.y = wc.y; kept.mp = 11;
  wrap.armies = [kept];
  wrap.aiOrders = [];
  const quad = structuredClone(kept);
  quad.x = wc.x; quad.y = wc.y; quad.owner = 1; quad.mp = 11;
  quad.types = [2, 2, 2, 2];
  quad.strength = [1, 1, 1, 1];
  quad.baseMove = [10, 10, 10, 10];
  quad.items = [0, 0, 0, 0];
  for (let n = 0; n < 64; n++) wrap.armies.push(structuredClone(quad));
  syncAIOrders(wrap);
  const wrapped = aiGarrisonList(wrap, w, 1, wci);
  expect(wrapped.list).toHaveLength(32);
  expect(wrapped.list[0]).toEqual({ rec: 64, slot: 0 });
  expect(wrapped.list[31]).toEqual({ rec: 57, slot: 3 });
  expect(wb.unitCount[wci]).toBe(0);                      // 256 as an unsigned byte
  expect(wrapped.disbanded).toBe(true);
  expect(wrapped.heroes).toBe(0);
  expect(wrap.armies[56]!.types[0]).toBe(0xff);
  expect(wrap.armies[56]!.x).toBe(wc.x);                  // emptied, not moved, not removed
  expect(wrap.armies.length).toBe(65);
  expect(wrap.armies[0]!.x).toBe(wc.x + 4);

  const cap = structuredClone(s);
  syncAIOrders(cap);
  const cb = cap.ai[1]!;
  const capMine = cap.armies[mine]!;
  const capCity = cap.cities[ci]!;
  while (cap.armies.length < 100) {
    const a = structuredClone(capMine);
    a.x = capCity.x + 5; a.y = capCity.y; a.owner = 1;
    cap.armies.push(a);
  }
  const past = structuredClone(capMine);
  past.x = capCity.x; past.y = capCity.y; past.owner = 1;
  past.types = [2, 0xff, 0xff, 0xff];
  cap.armies.push(past);
  syncAIOrders(cap);
  for (const a of cap.armies) {
    if (a === past) continue;
    if (a.x >= capCity.x && a.x <= capCity.x + 1 && a.y >= capCity.y && a.y <= capCity.y + 1) a.x = capCity.x + 5;
  }
  cb.cflags[ci] = 0;
  const ignored = aiGarrisonList(cap, w, 1, ci);
  expect(cap.armies.length).toBe(101);
  expect(ignored.list).toEqual([]);
  expect(cb.unitCount[ci]).toBe(0);                       // index 100 is past the table
  expect(past.types[0]).toBe(2);
  expect(past.x).toBe(capCity.x);
  expect(cb.cflags[ci]).toBe(0x04);

  expect(t.rngCalls).toBe(calls);
  expect(wrap.rngCalls).toBe(s.rngCalls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a passing stack and the performance skip do not place it', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const b = t.ai[1]!;
  const cityAt = (n: number) => {
    let k = -1;
    for (let i = 0; i < t.cityCount && n >= 0; i++) {
      if (t.cities[i]!.sType >= 2) continue;
      if (n-- === 0) k = i;
    }
    return k;
  };
  const ci = cityAt(0), other = cityAt(1);
  expect(ci).toBeGreaterThanOrEqual(0);
  expect(other).toBeGreaterThan(ci);
  const c = t.cities[ci]!;
  const cx = c.x, cy = c.y;
  for (const a of t.armies) {
    if (a.x === cx + 1 && a.y === cy + 1) a.x = cx + 5;
  }
  const home = t.armies[mine]!;
  home.medals = [77, 0, 0, 0];
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  t.aiOrders[mine]!.type = 3; t.aiOrders[mine]!.flags = 9; t.aiOrders[mine]!.group = 42;
  b.role[ci] = 0;
  b.unitCount[ci] = 4;
  b.incomeAt = 10;
  b.upkeepAt = 3;
  b.role[other] = 6;
  const spot = (x: number, y: number, types: number[], owner = 1) => {
    const a = structuredClone(home);
    a.x = x; a.y = y; a.owner = owner; a.mp = 11;
    a.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
    a.strength = [1, 1, 1, 1];
    a.baseMove = [10, 10, 10, 10];
    a.medals = [0, 0, 0, 0];
    a.items = [0, 0, 0, 0];
    return a;
  };
  const survivor = () => t.armies.findIndex(a => a.owner === 1 && a.medals[0] === 77);
  expect(aiGarrisonHold(t, w, 1, -1, false, 4, 3, 3, 0, false)).toBe(false);
  expect(aiGarrisonHold(t, w, 1, t.cityCount, false, 4, 3, 3, 0, false)).toBe(false);
  expect(aiGarrisonHold(t, w, 8, ci, false, 4, 3, 3, 0, false)).toBe(false);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);

  expect(aiGarrisonHold(t, w, 1, ci, true, 0, 3, 3, 5, false)).toBe(true); // fromFront is not consulted
  expect(t.rngCalls).toBe(calls);
  expect(b.role[ci]).toBe(0);
  expect(b.unitCount[ci]).toBe(4);

  const ownEmpty = spot(cx + 5, cy, [0xff, 0xff, 0xff, 0xff]);
  const foreignEmpty = spot(cx + 6, cy, [0xff, 0xff, 0xff, 0xff], 0);
  t.armies.push(ownEmpty, foreignEmpty);
  syncAIOrders(t);
  const nWithEmpty = t.armies.length;
  expect(aiGarrisonHold(t, w, 1, ci, false, 9, 4, 3, 0, false)).toBe(true); // disbanded false: no compact
  expect(t.armies.length).toBe(nWithEmpty);
  expect(t.armies.some(a => a.owner === 1 && a.x === cx + 5 && (a.types[0] ?? 0xff) === 0xff)).toBe(true);
  expect(t.rngCalls).toBe(calls);
  expect(aiGarrisonHold(t, w, 1, ci, false, 9, 4, 3, 0, true)).toBe(true);
  expect(t.armies.some(a => a.owner === 1 && a.x === cx + 5 && (a.types[0] ?? 0xff) === 0xff)).toBe(false);
  expect(t.armies.some(a => a.owner === 0 && a.x === cx + 6 && (a.types[0] ?? 0xff) === 0xff)).toBe(true);
  expect(t.armies.length).toBe(nWithEmpty - 1);
  const kept = survivor();
  expect(kept).toBeGreaterThanOrEqual(0);
  expect(t.armies[kept]!.x).toBe(homeX);
  expect(t.armies[kept]!.y).toBe(homeY);
  expect(t.armies[kept]!.mp).toBe(homeMp);
  expect(t.aiOrders[kept]!.type).toBe(3);
  expect(t.aiOrders[kept]!.flags).toBe(9);
  expect(t.aiOrders[kept]!.group).toBe(42);
  expect(t.rngCalls).toBe(calls);
  expect(b.role[ci]).toBe(0);
  expect(b.unitCount[ci]).toBe(4);
  expect(b.role[other]).toBe(6);

  b.role[ci] = 7;
  const stayed = spot(cx + 5, cy + 2, [0xff, 0xff, 0xff, 0xff]);
  t.armies.push(stayed);
  syncAIOrders(t);
  const nRole7 = t.armies.length;
  expect(aiGarrisonHold(t, w, 1, ci, false, 99, 3, 3, 0, true)).toBe(false); // role 7 is not the pass-through
  expect(t.armies.length).toBe(nRole7);
  expect(t.armies.some(a => a.x === cx + 5 && a.y === cy + 2)).toBe(true);
  expect(b.role[ci]).toBe(7);
  expect(t.rngCalls).toBe(calls);
  b.role[ci] = 0;
  expect(aiGarrisonHold(t, w, 1, ci, false, 99, 2, 2, 0, true)).toBe(false); // ordered 2 is not either
  expect(t.armies.length).toBe(nRole7);
  expect(t.rngCalls).toBe(calls);

  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 16, 5, 0, false)).toBe(true); // 16 does not wipe
  expect(t.rngCalls).toBe(calls);
  b.unitCount[ci] = 9;
  expect(aiGarrisonHold(t, w, 1, ci, false, 9, 17, 5, 0, true)).toBe(false); // both locals wiped
  expect(t.rngCalls).toBe(calls);
  expect(t.armies.length).toBe(nRole7);                                       // a false return does not compact
  expect(b.unitCount[ci]).toBe(9);
  expect(b.role[ci]).toBe(0);
  expect(t.aiOrders[survivor()]!.type).toBe(3);

  b.unitCount[ci] = 4;
  b.incomeAt = 10; b.upkeepAt = 3;
  expect(aiGarrisonHold(t, w, 1, ci, true, 4, 4, 2, 0, false)).toBe(false);   // fromFront: no roll
  expect(t.rngCalls).toBe(calls);
  b.upkeepAt = 10;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 0, false)).toBe(false);  // upkeepAt >= incomeAt
  expect(t.rngCalls).toBe(calls);
  b.upkeepAt = 11; b.incomeAt = 10;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 0, false)).toBe(false);
  expect(t.rngCalls).toBe(calls);
  b.incomeAt = 10; b.upkeepAt = 3;

  const ghost = spot(cx + 1, cy + 1, [0xff, 2], 0);                           // an empty lead is not a unit
  t.armies.push(ghost);
  syncAIOrders(t);
  const again = { rng: 1, rngCalls: 0 };
  const roll = dice(again, 1, 6, -1);
  t.rng = 1;
  const atRoll = t.rngCalls;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 0, false)).toBe(roll !== 0);
  expect(t.rng).toBe(again.rng);
  expect(t.rngCalls - atRoll).toBe(again.rngCalls);
  expect(t.armies.some(a => a.owner === 0 && a.x === cx + 1 && a.y === cy + 1 && a.types[1] === 2)).toBe(true);
  expect(t.armies.some(a => a.x === cx + 5 && a.y === cy + 2)).toBe(true);    // disbanded false: still there
  expect(b.role[ci]).toBe(0);
  expect(b.unitCount[ci]).toBe(4);

  const againB = { rng: 1, rngCalls: 0 };
  const rollB = dice(againB, 1, 6, -1);
  t.rng = 1;
  const atB = t.rngCalls;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 0, true)).toBe(rollB !== 0);
  expect(t.rng).toBe(againB.rng);
  expect(t.rngCalls - atB).toBe(againB.rngCalls);
  if (rollB !== 0) {
    expect(t.armies.some(a => a.owner === 1 && a.x === cx + 5 && a.y === cy + 2)).toBe(false);
  } else {
    expect(t.armies.some(a => a.owner === 1 && a.x === cx + 5 && a.y === cy + 2)).toBe(true);
  }
  expect(t.armies[survivor()]!.x).toBe(homeX);
  expect(t.armies[survivor()]!.mp).toBe(homeMp);

  const blocker = spot(cx + 1, cy + 1, [2], 0);
  t.armies.push(blocker);
  const blockedEmpty = spot(cx + 7, cy, [0xff, 0xff, 0xff, 0xff]);
  t.armies.push(blockedEmpty);
  syncAIOrders(t);
  const nBlocked = t.armies.length;
  const againC = { rng: 1, rngCalls: 0 };
  dice(againC, 1, 6, -1);
  t.rng = 1;
  const atC = t.rngCalls;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 0, true)).toBe(false);   // the roll is spent, the tile is taken
  expect(t.rng).toBe(againC.rng);
  expect(t.rngCalls - atC).toBe(againC.rngCalls);
  expect(t.armies.length).toBe(nBlocked);
  expect(t.armies.some(a => a.owner === 0 && a.x === cx + 1 && a.y === cy + 1 && a.types[0] === 2)).toBe(true);
  expect(blocker.x).toBe(cx + 1);
  expect(blocker.y).toBe(cy + 1);
  expect(blocker.mp).toBe(11);

  const atHero = t.rngCalls;
  t.rng = 1;
  expect(aiGarrisonHold(t, w, 1, ci, false, 4, 4, 2, 1, true)).toBe(false);   // a hero count of 1 does not roll
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(atHero);
  expect(t.armies.length).toBe(nBlocked);

  const zero = structuredClone(t);
  zero.rng = 4;
  const zCalls = zero.rngCalls;
  const zAgain = { rng: 4, rngCalls: 0 };
  const zRoll = dice(zAgain, 1, 6, -1);
  expect(zRoll).toBe(0);
  for (const a of zero.armies) { if (a.x === cx + 1 && a.y === cy + 1) a.x = cx + 8; }
  const zEmpty = spot(cx + 9, cy, [0xff, 0xff, 0xff, 0xff]);
  zero.armies.push(zEmpty);
  syncAIOrders(zero);
  const zN = zero.armies.length;
  zero.ai[1]!.unitCount[ci] = 4;
  zero.ai[1]!.incomeAt = 10;
  zero.ai[1]!.upkeepAt = 3;
  zero.ai[1]!.role[ci] = 0;
  expect(aiGarrisonHold(zero, w, 1, ci, false, 4, 4, 2, 0, true)).toBe(false); // a 0 does not read the tile
  expect(zero.rng).toBe(zAgain.rng);
  expect(zero.rngCalls - zCalls).toBe(zAgain.rngCalls);
  expect(zero.armies.length).toBe(zN);
  expect(zero.ai[1]!.role[ci]).toBe(0);
  expect(zero.ai[1]!.unitCount[ci]).toBe(4);

  const cap = structuredClone(s);
  syncAIOrders(cap);
  cap.rng = 1;
  const capMine = cap.armies[mine]!;
  const capCity = cap.cities[ci]!;
  while (cap.armies.length < 100) {
    const a = structuredClone(capMine);
    a.x = capCity.x + 5; a.y = capCity.y; a.owner = 1;
    cap.armies.push(a);
  }
  const past = structuredClone(capMine);
  past.x = capCity.x + 1; past.y = capCity.y + 1; past.owner = 0;
  past.types = [2, 0xff, 0xff, 0xff];
  cap.armies.push(past);
  syncAIOrders(cap);
  for (const a of cap.armies) {
    if (a === past) continue;
    if (a.x === capCity.x + 1 && a.y === capCity.y + 1) a.x = capCity.x + 5;
  }
  const cb = cap.ai[1]!;
  cb.role[ci] = 0; cb.unitCount[ci] = 4; cb.incomeAt = 10; cb.upkeepAt = 3;
  const capAgain = { rng: 1, rngCalls: 0 };
  const capRoll = dice(capAgain, 1, 6, -1);
  const capAt = cap.rngCalls;
  expect(aiGarrisonHold(cap, w, 1, ci, false, 4, 4, 2, 0, false)).toBe(capRoll !== 0); // index 100 does not count
  expect(cap.rng).toBe(capAgain.rng);
  expect(cap.rngCalls - capAt).toBe(capAgain.rngCalls);
  expect(past.types[0]).toBe(2);
  expect(past.x).toBe(capCity.x + 1);
  expect(cb.role[ci]).toBe(0);
  expect(cb.unitCount[ci]).toBe(4);
  expect(cap.armies.length).toBe(101);

  expect(t.armies[survivor()]!.x).toBe(homeX);
  expect(t.armies[survivor()]!.y).toBe(homeY);
  expect(t.aiOrders[survivor()]!.group).toBe(42);
  expect(b.role[ci]).toBe(0);
  expect(b.unitCount[ci]).toBe(4);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('units past the 24th are disbanded and a thin city is role 4', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const b = t.ai[1]!;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2);
  const other = t.cities.findIndex((c, i) => i < t.cityCount && i !== ci && c.sType < 2);
  expect(ci).toBeGreaterThanOrEqual(0);
  expect(other).toBeGreaterThan(ci);
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const spot = (types: number[], x = home.x, y = home.y) => {
    const a = structuredClone(home);
    a.x = x; a.y = y; a.owner = 1; a.mp = 11;
    a.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
    a.strength = [1, 1, 1, 1];
    a.baseMove = [10, 10, 10, 10];
    a.items = [0, 0, 0, 0];
    a.medals = [0, 0, 0, 0];
    return a;
  };
  const quad = spot([10, 11, 12, 13], home.x + 3, home.y);
  const keeper = spot([9], home.x + 4, home.y);
  t.armies.push(quad, keeper);
  syncAIOrders(t);
  const quadAt = t.armies.length - 2, keepAt = t.armies.length - 1;
  const qx = quad.x, qy = quad.y;
  b.role[ci] = 3; b.role[other] = 6;
  const untouched = spot([1, 2, 3, 4], home.x + 5, home.y);
  t.armies.push(untouched);
  syncAIOrders(t);
  const untouchedAt = t.armies.length - 1;
  const missed = Array.from({ length: 26 }, () => ({ rec: -1, slot: 0 }));
  missed[24] = { rec: untouchedAt, slot: 0 };
  expect(aiGarrisonThin(t, w, 1, -1, 26, missed)).toBe(missed);
  expect(aiGarrisonThin(t, w, 1, t.cityCount, 1, missed)).toBe(missed);
  expect(aiGarrisonThin(t, w, 8, ci, 1, missed)).toBe(missed);
  expect(missed[24]!.rec).toBe(untouchedAt);
  expect(t.armies[untouchedAt]!.types).toEqual([1, 2, 3, 4]);
  expect(b.role[ci]).toBe(3);

  const out = Array.from({ length: 26 }, () => ({ rec: -1, slot: 0 }));
  out[0] = { rec: keepAt, slot: 0 };
  out[23] = { rec: keepAt, slot: 0 };
  out[24] = { rec: quadAt, slot: 0 };
  out[25] = { rec: quadAt, slot: 1 };
  const nBefore = t.armies.length;
  expect(aiGarrisonThin(t, w, 1, ci, 26, out)).toBe(out);
  expect(t.armies[quadAt]!.types).toEqual([11, 13, 0xff, 0xff]); // slot 0 drops A, slot 1 then drops C
  expect(out[24]!.rec).toBe(-1);
  expect(out[25]!.rec).toBe(-1);
  expect(out[0]!.rec).toBe(keepAt);
  expect(out[23]!.rec).toBe(keepAt);
  expect(t.armies[keepAt]!.types[0]).toBe(9);
  expect(t.armies[quadAt]!.x).toBe(qx);
  expect(t.armies[quadAt]!.y).toBe(qy);
  expect(t.armies[quadAt]!.mp).toBe(11);
  expect(t.armies.length).toBe(nBefore);
  expect(b.role[ci]).toBe(3);
  expect(b.role[other]).toBe(6);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.mp).toBe(homeMp);

  const skipped = spot([10, 11, 12, 13], qx, qy + 1);
  t.armies.push(skipped);
  syncAIOrders(t);
  const skipAt = t.armies.length - 1;
  const gap = Array.from({ length: 26 }, () => ({ rec: -1, slot: 0 }));
  gap[24] = { rec: -1, slot: 0 };
  gap[25] = { rec: skipAt, slot: 0 };
  aiGarrisonThin(t, w, 1, ci, 26, gap);
  expect(gap[24]!.rec).toBe(-1);
  expect(gap[25]!.rec).toBe(-1);
  expect(t.armies[skipAt]!.types).toEqual([11, 12, 13, 0xff]);

  const whole = spot([20, 21, 22, 23], qx + 1, qy);
  t.armies.push(whole);
  syncAIOrders(t);
  const wholeAt = t.armies.length - 1;
  const held = Array.from({ length: 26 }, () => ({ rec: -1, slot: 0 }));
  held[24] = { rec: wholeAt, slot: 0 };
  held[25] = { rec: wholeAt, slot: 1 };
  aiGarrisonThin(t, w, 1, ci, 24, held);                     // listed 24 disbands nothing
  expect(t.armies[wholeAt]!.types).toEqual([20, 21, 22, 23]);
  expect(held[24]!.rec).toBe(wholeAt);
  expect(held[25]!.rec).toBe(wholeAt);

  const shortRec = spot([30, 31, 32, 33], qx + 2, qy);
  t.armies.push(shortRec);
  syncAIOrders(t);
  const shortAt = t.armies.length - 1;
  const short = Array.from({ length: 25 }, () => ({ rec: -1, slot: 0 }));
  short[24] = { rec: shortAt, slot: 0 };
  aiGarrisonThin(t, w, 1, ci, 30, short);                    // past the array is not a slot
  expect(t.armies[shortAt]!.types).toEqual([31, 32, 33, 0xff]);
  expect(short[24]!.rec).toBe(-1);

  const lone = spot([7], qx, qy + 2);
  t.armies.push(lone);
  syncAIOrders(t);
  const loneAt = t.armies.length - 1;
  const lx = lone.x, ly = lone.y;
  const nLone = t.armies.length;
  const tail = Array.from({ length: 25 }, () => ({ rec: -1, slot: 0 }));
  tail[24] = { rec: loneAt, slot: 0 };
  b.role[ci] = 2;
  aiGarrisonThin(t, w, 1, ci, 25, tail);
  expect(t.armies[loneAt]!.types[0]).toBe(0xff);             // emptied, not removed
  expect(t.armies[loneAt]!.x).toBe(lx);
  expect(t.armies[loneAt]!.y).toBe(ly);
  expect(t.armies.length).toBe(nLone);
  expect(tail[24]!.rec).toBe(-1);
  expect(b.role[ci]).toBe(2);

  t.options.quickStart = false;
  t.turn = 5;
  b.role[ci] = 6;
  expect(aiGarrisonThin(t, w, 1, ci, 1, [])).toEqual([]);
  expect(b.role[ci]).toBe(4);
  t.options.quickStart = true;
  t.turn = 0;
  b.role[ci] = 6;
  aiGarrisonThin(t, w, 1, ci, 1, []);
  expect(b.role[ci]).toBe(6);                                // turn 0 counts as 1, and 1 < 3
  t.turn = 2;
  b.role[ci] = 6;
  aiGarrisonThin(t, w, 1, ci, 1, []);
  expect(b.role[ci]).toBe(6);
  t.turn = 3;
  b.role[ci] = 6;
  aiGarrisonThin(t, w, 1, ci, 1, []);
  expect(b.role[ci]).toBe(4);
  t.options.quickStart = false;
  t.turn = 9;
  b.role[ci] = 1;
  aiGarrisonThin(t, w, 1, ci, 2, []);
  expect(b.role[ci]).toBe(1);                                // listed 2 leaves the role
  expect(b.role[other]).toBe(6);
  expect(t.armies[quadAt]!.x).toBe(qx);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a hero picks up a ground item and does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const hero = structuredClone(home);
  hero.types = [2, 0x1c, 0xff, 0xff];
  hero.items = [0, 0, 0, 0];
  hero.x = home.x + 3; hero.y = home.y; hero.mp = 11; hero.owner = 1;
  const lady = structuredClone(hero);
  lady.types = [0x1d, 0xff, 0xff, 0xff];
  lady.x = home.x + 4; lady.items = [0, 0, 0, 0];
  t.armies.push(hero, lady);
  syncAIOrders(t);
  const hAt = t.armies.length - 2, dAt = t.armies.length - 1;
  t.aiOrders[hAt]!.type = 4; t.aiOrders[hAt]!.flags = 3;
  expect(t.items.length).toBeGreaterThanOrEqual(13);
  const place = (i: number, status: number, x: number, y: number) => {
    const it = t.items[i]!;
    it.status = status; it.x = x; it.y = y; it.carrier = -1;
  };
  place(8, 1, hero.x, hero.y);          // id 9, ground, on the hero
  place(10, 1, hero.x, hero.y);         // id 11, ground, on the hero
  place(9, 2, hero.x, hero.y);          // id 10, a ruin item on the same tile
  place(11, 1, hero.x + 1, hero.y);     // id 12, ground, one tile away
  const ix = t.items[8]!.x, iy = t.items[8]!.y;
  expect(aiGroundPickup(t, t.armies.length)).toBe(false);
  expect(aiGroundPickup(t, dAt)).toBe(false);
  expect(t.items[8]!.status).toBe(1);
  expect(t.items[8]!.carrier).toBe(-1);
  expect(lady.items).toEqual([0, 0, 0, 0]);
  expect(aiGroundPickup(t, hAt)).toBe(true);
  expect(t.items[8]!.status).toBe(3);
  expect(t.items[8]!.carrier).toBe(hAt);
  expect(t.items[8]!.x).toBe(ix);
  expect(t.items[8]!.y).toBe(iy);
  expect(t.items[10]!.status).toBe(3);
  expect(t.items[10]!.carrier).toBe(hAt);
  expect(t.items[10]!.x).toBe(hero.x);
  expect(t.armies[hAt]!.items).toEqual([9, 11, 0, 0]);   // id order, first 0 slot then the next
  expect(t.items[9]!.status).toBe(2);
  expect(t.items[9]!.carrier).toBe(-1);
  expect(t.items[11]!.status).toBe(1);
  expect(t.items[11]!.x).toBe(hero.x + 1);
  expect(aiGroundPickup(t, hAt)).toBe(false);            // nothing ground left on the tile
  t.armies[hAt]!.items = [9, 0, 3, 4];                   // a hole, and id 9 is already slotted
  place(8, 1, hero.x, hero.y);
  place(12, 1, hero.x, hero.y);                          // id 13
  expect(aiGroundPickup(t, hAt)).toBe(true);
  expect(t.items[8]!.status).toBe(3);
  expect(t.items[8]!.carrier).toBe(hAt);
  expect(t.items[12]!.status).toBe(3);
  expect(t.items[12]!.carrier).toBe(hAt);
  expect(t.armies[hAt]!.items).toEqual([9, 13, 3, 4]);   // 9 is not written twice; 13 takes the hole
  t.armies[hAt]!.items = [9, 11, 13, 2];
  place(13, 1, hero.x, hero.y);                          // id 14, a fifth item
  expect(aiGroundPickup(t, hAt)).toBe(true);
  expect(t.items[13]!.status).toBe(3);
  expect(t.items[13]!.carrier).toBe(hAt);
  expect(t.items[13]!.x).toBe(hero.x);
  expect(t.armies[hAt]!.items).toEqual([9, 11, 13, 2]);  // no free slot, and it is still carried
  expect(t.armies[hAt]!.x).toBe(hero.x);
  expect(t.armies[hAt]!.y).toBe(hero.y);
  expect(t.armies[hAt]!.mp).toBe(11);
  expect(t.armies[hAt]!.types).toEqual([2, 0x1c, 0xff, 0xff]);
  expect(t.aiOrders[hAt]!.type).toBe(4);
  expect(t.aiOrders[hAt]!.flags).toBe(3);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('heroes hand carried items over and do not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const mk = (dx: number) => {
    const a = structuredClone(home);
    a.types = [0x1c, 0xff, 0xff, 0xff];
    a.items = [0, 0, 0, 0];
    a.x = home.x + dx; a.y = home.y; a.mp = 11; a.owner = 1;
    return a;
  };
  const heroes = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(dx => mk(dx + 2));
  t.armies.push(...heroes);
  syncAIOrders(t);
  const at = t.armies.length - 9;
  const A = at, B = at + 1, C = at + 2, D = at + 3;
  const rest = [4, 5, 6, 7, 8].map(i => at + i);
  const wipe = () => {
    for (const it of t.items) { it.status = 0; it.carrier = -1; it.type = 0; }
    for (let i = 0; i < 9; i++) t.armies[at + i]!.items = [0, 0, 0, 0];
  };
  const carry = (id: number, type: number, rec: number, slot?: number) => {
    const it = t.items[id - 1]!;
    it.status = 3; it.type = type; it.carrier = rec;
    if (slot !== undefined) t.armies[rec]!.items[slot] = id;
  };
  wipe();
  carry(1, 6, A, 0);
  aiHeroHandover(t, [A]);
  expect(t.items[0]!.carrier).toBe(A);
  expect(t.armies[A]!.items).toEqual([1, 0, 0, 0]);

  wipe();
  carry(1, 6, A, 0);
  carry(5, 4, A, 1);
  carry(2, 6, A, 2);
  carry(8, 5, A, 3);
  carry(10, 7, A);
  carry(7, 3, B, 0);
  aiHeroHandover(t, [A, B, C]);
  expect(t.items[0]!.carrier).toBe(B);
  expect(t.items[1]!.carrier).toBe(C);
  expect(t.items[4]!.carrier).toBe(A);
  expect(t.items[7]!.carrier).toBe(A);
  expect(t.items[9]!.carrier).toBe(A);
  expect(t.armies[A]!.items).toEqual([0, 5, 0, 8]);
  expect(t.armies[B]!.items).toEqual([7, 1, 0, 0]);
  expect(t.armies[C]!.items).toEqual([2, 0, 0, 0]);

  wipe();
  carry(3, 6, A, 0);
  aiHeroHandover(t, [A, B, C]);
  expect(t.items[2]!.carrier).toBe(A);
  expect(t.armies[A]!.items[0]).toBe(3);

  wipe();
  carry(8, 5, A, 0);
  carry(9, 5, A, 1);
  carry(10, 7, A, 2);
  aiHeroHandover(t, [A, B]);
  expect(t.items[7]!.carrier).toBe(B);
  expect(t.items[8]!.carrier).toBe(A);
  expect(t.items[9]!.carrier).toBe(A);
  expect(t.armies[A]!.items).toEqual([0, 9, 10, 0]);
  expect(t.armies[B]!.items).toEqual([8, 0, 0, 0]);

  wipe();
  carry(12, 8, A, 0);
  carry(4, 4, A, 1);
  carry(13, 8, A, 2);
  carry(14, 8, A, 3);
  aiHeroHandover(t, [A, B, C]);
  expect(t.items[11]!.carrier).toBe(B);
  expect(t.items[12]!.carrier).toBe(C);
  expect(t.items[13]!.carrier).toBe(A);
  expect(t.items[3]!.carrier).toBe(A);
  expect(t.armies[A]!.items).toEqual([0, 4, 0, 14]);
  expect(t.armies[B]!.items[0]).toBe(12);
  expect(t.armies[C]!.items[0]).toBe(13);

  wipe();
  carry(1, 6, 50);
  carry(2, 6, 50);
  aiHeroHandover(t, [50, A]);
  expect(t.items[0]!.carrier).toBe(A);                 // one receiver, so the second pass stops at 1
  expect(t.items[1]!.carrier).toBe(50);
  expect(t.armies[A]!.items).toEqual([0, 0, 0, 0]);    // the giver has no slots, so only the carrier changes

  wipe();
  carry(1, 6, A, 0);
  carry(2, 6, A, 1);
  carry(3, 3, D, 0); carry(4, 3, D, 1); carry(5, 3, D, 2); carry(6, 3, D, 3);
  aiHeroHandover(t, [A, D]);
  expect(t.items[0]!.carrier).toBe(D);
  expect(t.items[1]!.carrier).toBe(A);
  expect(t.armies[A]!.items).toEqual([0, 2, 0, 0]);
  expect(t.armies[D]!.items).toEqual([3, 4, 5, 6]);

  wipe();
  carry(1, 6, A, 0);
  carry(2, 6, A, 1);
  for (let i = 0; i < 7; i++) carry(3 + i, 6, at + 1 + i, 0);
  aiHeroHandover(t, [A, B, C, D, ...rest]);
  expect(t.items[0]!.carrier).toBe(A);
  expect(t.items[1]!.carrier).toBe(A);
  expect(t.armies[rest[4]!]!.items).toEqual([0, 0, 0, 0]); // the ninth index is not a receiver

  for (let i = 0; i < 9; i++) {
    expect(t.armies[at + i]!.x).toBe(home.x + i + 2);
    expect(t.armies[at + i]!.y).toBe(homeY);
    expect(t.armies[at + i]!.mp).toBe(11);
  }
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});


test("the city's heroes are listed and do not move", () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2);
  expect(ci).toBeGreaterThanOrEqual(0);
  const b = t.ai[1]!;
  b.role[ci] = 6;
  const flagsBefore = b.cflags[ci];
  let cy = 3;
  while (t.armies.some(a => a && a.x >= -1 && a.x <= 1 && a.y >= cy && a.y <= cy + 1)) cy += 3;
  const city = t.cities[ci]!;
  city.x = -1;
  city.y = cy;
  const spot = (types: number[], x: number, y: number, owner = 1) => {
    const a = structuredClone(home);
    a.x = x; a.y = y; a.owner = owner; a.mp = 11;
    a.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
    a.strength = [1, 1, 1, 1];
    a.baseMove = [10, 10, 10, 10];
    a.items = [0, 0, 0, 0];
    a.medals = [0, 0, 0, 0];
    return a;
  };
  expect(t.armies.length + 14).toBeLessThan(100);
  const stranger = spot([0x1c], 0, cy, 2);
  const lady = spot([0x1d], 0, cy);
  const emptyLead = spot([0xff, 0x1c], 0, cy);
  const outside = spot([0x1c], 1, cy);
  const below = spot([0x1c], -1, cy);
  t.armies.push(stranger, lady, emptyLead, outside, below);
  const strangerAt = t.armies.length - 5;
  const ladyAt = t.armies.length - 4;
  const emptyAt = t.armies.length - 3;
  const outsideAt = t.armies.length - 2;
  const belowAt = t.armies.length - 1;
  const nine: number[] = [];
  for (let i = 0; i < 9; i++) {
    t.armies.push(spot([0x1c], 0, cy));
    nine.push(t.armies.length - 1);
  }
  while (t.armies.length < 100) t.armies.push(spot([1], 4, cy));
  t.armies.push(spot([0x1c], 0, cy));
  const index100 = 100;
  expect(t.armies.length).toBe(101);
  expect(index100).toBe(100);
  syncAIOrders(t);
  const high = nine[8]!;
  const hx = t.armies[high]!.x, hy = t.armies[high]!.y;
  t.items[0]!.status = 3; t.items[0]!.type = 6; t.items[0]!.carrier = high; t.items[0]!.x = hx; t.items[0]!.y = hy;
  t.items[1]!.status = 3; t.items[1]!.type = 6; t.items[1]!.carrier = high; t.items[1]!.x = hx; t.items[1]!.y = hy;
  t.armies[high]!.items = [1, 2, 0, 0];
  t.aiOrders[high]!.type = 4;
  t.aiOrders[high]!.flags = 3;
  expect(aiGarrisonHeroes(t, 1, -1)).toEqual([]);
  expect(aiGarrisonHeroes(t, 1, t.cityCount)).toEqual([]);
  expect(aiGarrisonHeroes(t, 8, ci)).toEqual([]);
  expect(t.armies[high]!.items).toEqual([1, 2, 0, 0]);
  const listed = aiGarrisonHeroes(t, 1, ci);
  expect(listed).toEqual([nine[8]!, nine[7]!, nine[6]!, nine[5]!, nine[4]!, nine[3]!, nine[2]!, nine[1]!]);
  expect(listed).not.toContain(nine[0]);
  expect(listed).not.toContain(strangerAt);
  expect(listed).not.toContain(ladyAt);
  expect(listed).not.toContain(emptyAt);
  expect(listed).not.toContain(outsideAt);
  expect(listed).not.toContain(belowAt);
  expect(listed).not.toContain(index100);
  expect(t.armies[index100]!.types[0]).toBe(0x1c);
  expect(t.items[0]!.carrier).toBe(high);
  expect(t.items[1]!.carrier).toBe(high);
  expect(t.items[0]!.status).toBe(3);
  expect(t.items[1]!.status).toBe(3);
  expect(t.armies[high]!.items).toEqual([1, 2, 0, 0]);
  for (const rec of nine) {
    expect(t.armies[rec]!.x).toBe(0);
    expect(t.armies[rec]!.y).toBe(cy);
    expect(t.armies[rec]!.mp).toBe(11);
  }
  expect(t.armies[belowAt]!.x).toBe(-1);
  expect(t.armies[belowAt]!.mp).toBe(11);
  expect(t.armies[outsideAt]!.x).toBe(1);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(b.role[ci]).toBe(6);
  expect(b.cflags[ci]).toBe(flagsBefore);
  expect(t.aiOrders[high]!.type).toBe(4);
  expect(t.aiOrders[high]!.flags).toBe(3);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});


test('the garrison picks up and hands over and does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2);
  expect(ci).toBeGreaterThanOrEqual(0);
  const b = t.ai[1]!;
  b.role[ci] = 6;
  const flagsBefore = b.cflags[ci];
  let cy = 4;
  while (t.armies.some(a => a && a.x >= 4 && a.x <= 5 && a.y >= cy && a.y <= cy + 1)) cy += 3;
  const city = t.cities[ci]!;
  city.x = 4;
  city.y = cy;
  const spot = (x: number, y: number) => {
    const a = structuredClone(home);
    a.x = x; a.y = y; a.owner = 1; a.mp = 11;
    a.types = [0x1c, 0xff, 0xff, 0xff];
    a.strength = [1, 1, 1, 1];
    a.baseMove = [10, 10, 10, 10];
    a.items = [0, 0, 0, 0];
    a.medals = [0, 0, 0, 0];
    return a;
  };
  t.armies.push(spot(4, cy), spot(5, cy));
  syncAIOrders(t);
  const lower = t.armies.length - 2, higher = t.armies.length - 1;
  expect(t.items.length).toBeGreaterThanOrEqual(4);
  const wipe = () => {
    for (const it of t.items) { it.status = 0; it.carrier = -1; it.type = 0; }
    t.armies[lower]!.items = [0, 0, 0, 0];
    t.armies[higher]!.items = [0, 0, 0, 0];
  };
  const ground = (id: number, x: number, y: number) => {
    const it = t.items[id - 1]!;
    it.status = 1; it.type = 6; it.carrier = -1; it.x = x; it.y = y;
  };
  const carry = (id: number, rec: number, slot: number) => {
    const it = t.items[id - 1]!;
    it.status = 3; it.type = 6; it.carrier = rec; it.x = t.armies[rec]!.x; it.y = t.armies[rec]!.y;
    t.armies[rec]!.items[slot] = id;
  };
  t.aiOrders[higher]!.type = 4;
  t.aiOrders[higher]!.flags = 3;

  wipe();
  ground(1, 4, cy);
  ground(2, 4, cy);
  aiGarrisonItems(t, 1, ci, lower, 2);
  expect(t.items[0]!.status).toBe(3);
  expect(t.items[0]!.carrier).toBe(higher);
  expect(t.items[1]!.status).toBe(3);
  expect(t.items[1]!.carrier).toBe(lower);
  expect(t.armies[lower]!.items).toEqual([0, 2, 0, 0]);
  expect(t.armies[higher]!.items).toEqual([1, 0, 0, 0]);

  wipe();
  ground(1, 4, cy);
  ground(2, 4, cy);
  aiGarrisonItems(t, 1, ci, lower, 1);
  expect(t.items[0]!.status).toBe(3);
  expect(t.items[0]!.carrier).toBe(lower);
  expect(t.items[1]!.status).toBe(3);
  expect(t.items[1]!.carrier).toBe(lower);
  expect(t.armies[lower]!.items).toEqual([1, 2, 0, 0]);
  expect(t.armies[higher]!.items).toEqual([0, 0, 0, 0]);

  wipe();
  carry(1, higher, 0);
  carry(2, higher, 1);
  ground(3, 4, cy);
  ground(4, 4, cy);
  aiGarrisonItems(t, 1, ci, -1, 2);
  expect(t.items[2]!.status).toBe(1);
  expect(t.items[2]!.carrier).toBe(-1);
  expect(t.items[3]!.status).toBe(1);
  expect(t.items[3]!.carrier).toBe(-1);
  expect(t.items[0]!.carrier).toBe(lower);
  expect(t.items[1]!.carrier).toBe(higher);
  expect(t.armies[higher]!.items).toEqual([0, 2, 0, 0]);
  expect(t.armies[lower]!.items).toEqual([1, 0, 0, 0]);

  wipe();
  carry(1, higher, 0);
  carry(2, higher, 1);
  ground(3, 4, cy);
  ground(4, 4, cy);
  aiGarrisonItems(t, 1, -1, lower, 2);
  aiGarrisonItems(t, 1, t.cityCount, lower, 2);
  aiGarrisonItems(t, 8, ci, lower, 2);
  expect(t.items[2]!.status).toBe(1);
  expect(t.items[2]!.carrier).toBe(-1);
  expect(t.items[3]!.status).toBe(1);
  expect(t.items[3]!.carrier).toBe(-1);
  expect(t.items[0]!.carrier).toBe(higher);
  expect(t.items[1]!.carrier).toBe(higher);
  expect(t.armies[higher]!.items).toEqual([1, 2, 0, 0]);
  expect(t.armies[lower]!.items).toEqual([0, 0, 0, 0]);

  expect(t.armies[lower]!.x).toBe(4);
  expect(t.armies[lower]!.y).toBe(cy);
  expect(t.armies[lower]!.mp).toBe(11);
  expect(t.armies[higher]!.x).toBe(5);
  expect(t.armies[higher]!.y).toBe(cy);
  expect(t.armies[higher]!.mp).toBe(11);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(b.role[ci]).toBe(6);
  expect(b.cflags[ci]).toBe(flagsBefore);
  expect(t.aiOrders[higher]!.type).toBe(4);
  expect(t.aiOrders[higher]!.flags).toBe(3);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});


test('the nearest enemy unit does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const calls = t.rngCalls;
  t.rng = 1;
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  expect(t.armies.length).toBeLessThan(90);
  for (const a of t.armies) if (a) a.owner = 1;
  const spot = (owner: number, x: number, y: number, lead = 2) => {
    const a = structuredClone(home);
    a.owner = owner; a.x = x; a.y = y; a.mp = 11;
    a.types = [lead, 0xff, 0xff, 0xff];
    return a;
  };
  const before = t.armies.length;
  t.armies.push(spot(1, 5, 0), spot(0x0f, 5, 0), spot(2, 5, 0, 0xff));
  const far = before, near = before + 1, tie = before + 2;
  while (t.armies.length < 100) t.armies.push(spot(1, 5, 0));
  t.armies.push(spot(2, 5, 0, 0x1c));
  const index100 = 100;
  expect(t.armies.length).toBe(101);
  syncAIOrders(t);
  const qx = 0, qy = 0;
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(1000);
  expect(t.armies[index100]!.owner).toBe(2);
  expect(t.armies[index100]!.types[0]).toBe(0x1c);

  const put = (rec: number, owner: number, x: number, y: number, lead = 2) => {
    const a = t.armies[rec]!;
    a.owner = owner; a.x = x; a.y = y; a.types[0] = lead; a.mp = 11;
  };
  put(far, 2, 8, 0);
  put(near, 2, 5, 0);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(5);
  put(tie, 2, 0, 5);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(5);

  t.options.hiddenMap = false;
  t.fogExplored.fill(0);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(5);

  t.options.hiddenMap = true;
  t.fogExplored.fill(0);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(1000);
  const setExplored = (p: number, x: number, y: number) => {
    const idx = y * FOG_MAP_W + x;
    const o = p * FOG_BYTES_PER_PLAYER + (idx >> 3);
    t.fogExplored[o] = (t.fogExplored[o] ?? 0) | (1 << (idx & 7));
  };
  setExplored(1, 5, 2);                                   // two tiles from (5, 0), outside the others
  expect(fogBit(t.fogExplored, 1, 5, 2)).toBe(true);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(1000);
  setExplored(2, 5, 0);                                   // the other side, on the unit
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(1000);
  setExplored(1, 6, 1);                                   // a diagonal of the 3x3
  expect(fogBit(t.fogExplored, 1, 6, 1)).toBe(true);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(5);

  for (const a of t.armies) if (a) a.owner = 1;
  t.armies[index100]!.owner = 1;
  t.options.hiddenMap = false;
  put(near, 8, 4, 0);                                    // outside 0..7, and not 0x0F
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(4);
  put(near, 2, -3, 0);                                   // x below 0 still counts
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(3);
  put(near, 2, 1000, 0);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(1000);
  put(near, 2, 999, 0);
  expect(aiNearestEnemy(t, 1, qx, qy)).toBe(999);
  expect(t.armies[near]!.x).toBe(999);
  expect(t.armies[near]!.y).toBe(0);
  expect(t.armies[near]!.mp).toBe(11);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the nearest city does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const limit = Math.min(t.cityCount, 140);
  expect(limit).toBeGreaterThanOrEqual(5);
  const spots: { x: number; y: number; d: number }[] = [];
  for (let i = 0; i < limit; i++) {
    const c = t.cities[i]!;
    if (c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10) spots.push({ x: c.x, y: c.y, d: aiDist(0, 0, c.x, c.y) });
  }
  expect(spots.length).toBeGreaterThanOrEqual(2);
  spots.sort((a, b) => a.d - b.d);
  const near = spots[0]!;
  const far = spots[spots.length - 1]!;
  expect(near.d).toBeLessThan(far.d);
  expect(near.d).toBeLessThan(10000);

  const put = (ci: number, x: number, y: number, owner: number, sType = 0) => {
    const c = t.cities[ci]!;
    c.x = x; c.y = y; c.owner = owner; c.sType = sType;
  };
  for (let i = 0; i < limit; i++) t.cities[i]!.sType = 2;
  put(0, near.x, near.y, 1, 2);                         // a site, even on a city corner
  let bx = -1, by = -1;
  for (let y = 0; y < MAP_H && bx < 0; y++) {
    for (let x = 0; x < MAP_W; x++) if (terrainAt(t, w, x, y) !== 10) { bx = x; by = y; break; }
  }
  expect(bx).toBeGreaterThanOrEqual(0);
  put(1, bx, by, 1, 0);                                 // corner is not terrain 10
  expect(terrainAt(t, w, bx, by)).not.toBe(10);
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(10000);

  put(2, far.x, far.y, 1, 0);
  put(3, near.x, near.y, 1, 0);
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(near.d);
  put(4, near.x, near.y, 1, 0);                         // the same distance, higher index
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(near.d);

  put(3, near.x, near.y, 0x0f, 0);                      // a neutral, still the nearer
  put(4, near.x, near.y, 2, 0);                         // side 2, the same corner
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(near.d);   // owner -1 accepts the neutral
  expect(aiNearestCity(t, w, 0, 0, 1)).toBe(far.d);     // owner 1 skips the neutral and side 2

  for (let i = 0; i < limit; i++) t.cities[i]!.sType = 2;
  put(2, near.x, near.y, 8, 0);
  expect(aiNearestCity(t, w, 0, 0, 0x0f)).toBe(near.d);
  expect(aiNearestCity(t, w, 0, 0, 8)).toBe(10000);

  const tile = t.tiles[near.y * MAP_W + near.x]!;
  t.tiles[10000] = tile;
  t.tiles[9999] = tile;
  t.cities[2]!.x = 10000;
  t.cities[2]!.y = 0;
  expect(terrainAt(t, w, 10000, 0)).toBe(10);
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(10000);
  t.cities[2]!.x = 9999;
  expect(terrainAt(t, w, 9999, 0)).toBe(10);
  expect(aiNearestCity(t, w, 0, 0, -1)).toBe(9999);
  expect(t.cities[2]!.x).toBe(9999);
  expect(t.cities[2]!.y).toBe(0);
  expect(t.cities[2]!.owner).toBe(8);

  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a city is attackable and does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const me = 0;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && terrainAt(t, w, c.x, c.y) === 10);
  expect(ci).toBeGreaterThanOrEqual(0);
  const site = t.cities.findIndex((c, i) => i >= t.cityCount && c.sType >= 2);
  expect(site).toBeGreaterThanOrEqual(0);
  for (let p = 0; p < 8; p++) t.players[p]!.alive = true;
  const row = (state: number) => {
    for (let p = 0; p < 8; p++) t.diplomacy[me * 8 + p] = state;
  };
  row(0);
  t.ai[me]!.flags = 0;
  const city = t.cities[ci]!;
  city.owner = 0x0f;
  expect(aiCityAttackable(t, me, ci)).toBe(true);
  city.owner = 8;
  expect(aiCityAttackable(t, me, ci)).toBe(true);
  expect(aiCityAttackable(t, me, site)).toBe(true);

  city.owner = 1;
  t.diplomacy[me * 8 + 1] = 2;                              // war, flags still 0
  expect(aiCityAttackable(t, me, ci)).toBe(true);
  t.diplomacy[me * 8 + 1] = 1;                              // hostile
  expect(aiCityAttackable(t, me, ci)).toBe(false);
  t.ai[me]!.flags = 1;
  expect(aiCityAttackable(t, me, ci)).toBe(true);
  t.diplomacy[me * 8 + 1] = 0;                              // peace, no wars
  t.ai[me]!.flags = 0;
  expect(aiCityAttackable(t, me, ci)).toBe(false);
  t.ai[me]!.flags = 1;
  expect(aiCityAttackable(t, me, ci)).toBe(true);

  t.diplomacy[me * 8 + 3] = 2;                              // one living war, not the owner
  expect(aiCityAttackable(t, me, ci)).toBe(false);
  t.diplomacy[me * 8 + 4] = 2;                              // a second living war
  expect(aiCityAttackable(t, me, ci)).toBe(false);
  t.diplomacy[me * 8 + 4] = 0;
  t.players[3]!.alive = false;                              // the only war is dead
  expect(aiCityAttackable(t, me, ci)).toBe(true);
  t.players[3]!.alive = true;
  t.diplomacy[me * 8 + 3] = 0;
  t.diplomacy[me * 8 + 1] = 3;                              // not peace, hostile, or war
  expect(aiCityAttackable(t, me, ci)).toBe(false);
  expect(aiCityAttackable(t, 8, ci)).toBe(false);

  expect(city.owner).toBe(1);
  expect(t.diplomacy[me * 8 + 1]).toBe(3);
  expect(t.diplomacy[me * 8 + 3]).toBe(0);
  expect(t.ai[me]!.flags).toBe(1);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the site at a tile does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const ci = t.cities.findIndex((c, i) =>
    i < t.cityCount && c.sType < 2 &&
    !t.cities.some((o, j) => j !== i && o.sType >= 2 && o.x === c.x && o.y === c.y));
  expect(ci).toBeGreaterThanOrEqual(0);
  const site = t.cities.findIndex((c, i) => i >= t.cityCount && c.sType >= 2);
  expect(site).toBeGreaterThanOrEqual(0);
  const spot = t.cities[site]!;
  const sx = spot.x, sy = spot.y;
  expect(aiSiteAt(t, t.cities[ci]!.x, t.cities[ci]!.y)).toBe(-1);
  expect(aiSiteAt(t, sx, sy)).toBe(site);

  expect(t.cities.length).toBeLessThan(140);
  const twin = structuredClone(spot);
  const hi = t.cities.length;
  t.cities.push(twin);
  twin.sType = 2;
  twin.x = sx; twin.y = sy;
  expect(aiSiteAt(t, sx, sy)).toBe(site);
  twin.x = sx + 1; twin.y = sy;
  expect(aiSiteAt(t, sx, sy)).toBe(site);
  expect(aiSiteAt(t, sx + 1, sy)).toBe(hi);

  while (t.cities.length < 140) t.cities.push(structuredClone(spot));
  const past = structuredClone(spot);
  past.sType = 2; past.x = 200; past.y = 200;
  t.cities.push(past);
  expect(t.cities[140]).toBe(past);
  expect(aiSiteAt(t, 200, 200)).toBe(-1);

  expect(spot.x).toBe(sx);
  expect(spot.y).toBe(sy);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the temple rank does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const home = t.armies[mine]!;
  const homeX = home.x, homeY = home.y, homeMp = home.mp;
  const n = Math.min(t.cities.length, 140);
  expect(n).toBeGreaterThanOrEqual(6);
  for (let i = 0; i < n; i++) t.cities[i]!.site.kind = 0;

  t.cities[2]!.site.kind = 1;
  expect(aiTempleRank(t, 2)).toBe(0);
  t.cities[0]!.site.kind = 1;
  expect(aiTempleRank(t, 2)).toBe(1);
  t.cities[1]!.sType = 2;
  t.cities[1]!.site.kind = 0;
  expect(aiTempleRank(t, 2)).toBe(1);
  t.cities[0]!.sType = 0;
  expect(aiTempleRank(t, 2)).toBe(1);

  for (let i = 0; i < n; i++) t.cities[i]!.site.kind = 0;
  for (let i = 0; i < 5; i++) t.cities[i]!.site.kind = 1;
  expect(aiTempleRank(t, 5)).toBe(4);
  expect(aiTempleRank(t, -1)).toBe(-1);
  expect(aiTempleRank(t, n)).toBe(-1);

  expect(t.cities[0]!.site.kind).toBe(1);
  expect(t.cities[4]!.site.kind).toBe(1);
  expect(t.cities[5]!.site.kind).toBe(0);
  expect(t.armies[mine]!.x).toBe(homeX);
  expect(t.armies[mine]!.y).toBe(homeY);
  expect(t.armies[mine]!.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a ruin the hero may go for does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  t.turn = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const hero = t.armies[mine]!;
  const homeMp = hero.mp;
  const si = t.cities.findIndex(c => c.sType >= 2);
  expect(si).toBeGreaterThanOrEqual(0);
  const site = t.cities[si]!;
  const sx = 30, sy = 40;
  site.x = sx; site.y = sy;
  site.site.kind = 2;
  site.site.hard = 0;
  let ruinTile = -1, otherTile = -1;
  for (let i = 0; i < 256; i++) {
    const v = w.scenario.scn[0x710 + i];
    if (v === 11 && ruinTile < 0) ruinTile = i;
    if (v !== undefined && v !== 11 && v <= 11 && otherTile < 0) otherTile = i;
  }
  expect(ruinTile).toBeGreaterThanOrEqual(0);
  const ti = sy * MAP_W + sx;
  t.tiles[ti] = ruinTile;
  t.tileFlags[ti] = (t.tileFlags[ti] ?? 0) & ~0x40;
  expect(terrainAt(t, w, sx, sy)).toBe(11);
  t.options.hiddenMap = false;
  const block = t.ai[1]!;
  block.passive = 0;

  const go = (dx: number) => {
    hero.x = sx + dx; hero.y = sy;
    return aiRuinValid(t, w, 1, si, mine);
  };

  expect(go(11)).toBe(true);
  expect(go(12)).toBe(false);

  site.site.hard = 1;
  expect(go(23)).toBe(true);
  expect(go(24)).toBe(false);

  // Turn 1 counts as 1. Passive replaces the range with 2 * turn, so 2.
  // PPC FUN_10015030 keeps a site only when the distance is strictly smaller.
  block.passive = 1;
  expect(go(0)).toBe(true);
  expect(go(1)).toBe(true);
  expect(go(2)).toBe(false);

  t.options.hiddenMap = true;
  t.fogExplored.fill(0);
  expect(go(0)).toBe(false);
  t.options.hiddenMap = false;
  expect(go(0)).toBe(true);

  expect(otherTile).toBeGreaterThanOrEqual(0);
  t.tiles[ti] = otherTile;
  expect(terrainAt(t, w, sx, sy)).not.toBe(11);
  expect(go(0)).toBe(false);
  t.tiles[ti] = ruinTile;

  site.site.kind = 1;
  t.tileFlags[ti] = (t.tileFlags[ti] ?? 0) | 0x40;
  expect(go(0)).toBe(true);
  site.site.kind = 2;
  expect(go(0)).toBe(false);
  t.tileFlags[ti] = (t.tileFlags[ti] ?? 0) & ~0x40;
  expect(go(0)).toBe(true);

  expect(aiRuinValid(t, w, 1, -1, mine)).toBe(false);
  expect(aiRuinValid(t, w, 1, t.cities.length, mine)).toBe(false);
  expect(aiRuinValid(t, w, 1, si, -1)).toBe(false);
  expect(aiRuinValid(t, w, 1, si, t.armies.length)).toBe(false);
  expect(aiRuinValid(t, w, -1, si, mine)).toBe(false);
  expect(aiRuinValid(t, w, 8, si, mine)).toBe(false);

  expect(hero.x).toBe(sx);
  expect(hero.y).toBe(sy);
  expect(hero.mp).toBe(homeMp);
  expect(site.x).toBe(sx);
  expect(site.y).toBe(sy);
  expect(site.site.kind).toBe(2);
  expect(site.site.hard).toBe(1);
  expect(block.passive).toBe(1);
  expect(t.tileFlags[ti]! & 0x40).toBe(0);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('an invalid ruin order does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const hero = t.armies[mine]!;
  const homeX = hero.x, homeY = hero.y, homeMp = hero.mp;
  const spot = (owner: number, x: number, y: number) => {
    const a = structuredClone(hero);
    a.owner = owner; a.x = x; a.y = y;
    return a;
  };
  const base = t.armies.length;
  t.armies.push(spot(1, homeX, homeY), spot(2, homeX, homeY), spot(1, homeX + 3, homeY), spot(1, homeX, homeY));
  const own = base, stranger = base + 1, away = base + 2, cityOrder = base + 3;
  syncAIOrders(t);

  const stamp = (rec: number, type: number, target: number) => {
    const o = t.aiOrders[rec]!;
    o.type = type; o.target = target; o.destX = 5; o.destY = 6;
    o.front = 2; o.flags = 0x80; o.group = 4; o.home = 9;
  };
  stamp(mine, 3, 0xff);
  stamp(own, 3, 0x3f);
  stamp(stranger, 3, 0x7f);
  stamp(away, 3, 0x11);
  stamp(cityOrder, 1, 0x7f);

  while (t.armies.length < 100) t.armies.push(spot(1, 0, 0));
  t.armies.push(spot(1, homeX, homeY));
  const past = 100;
  syncAIOrders(t);
  expect(t.aiOrders).toHaveLength(100);
  t.aiOrders.push({ type: 3, target: 0x7f, front: 2, home: 9, group: 4, flags: 0x80, destX: 5, destY: 6 });

  aiDropInvalidRuin(t, w, 1, mine);

  expect(t.aiOrders[mine]!.type).toBe(0);
  expect(t.aiOrders[mine]!.target).toBe(0x80);
  expect(t.aiOrders[mine]!.destX).toBe(-1);
  expect(t.aiOrders[mine]!.destY).toBe(-1);
  expect(t.aiOrders[mine]!.front).toBe(2);
  expect(t.aiOrders[mine]!.flags).toBe(0x80);
  expect(t.aiOrders[mine]!.group).toBe(4);
  expect(t.aiOrders[mine]!.home).toBe(9);
  expect(t.aiOrders[own]!.type).toBe(0);
  expect(t.aiOrders[own]!.target).toBe(0);
  expect(t.aiOrders[own]!.destX).toBe(-1);
  expect(t.aiOrders[stranger]!.type).toBe(3);
  expect(t.aiOrders[stranger]!.target).toBe(0x7f);
  expect(t.aiOrders[stranger]!.destX).toBe(5);
  expect(t.aiOrders[away]!.type).toBe(3);
  expect(t.aiOrders[away]!.target).toBe(0x11);
  expect(t.aiOrders[cityOrder]!.type).toBe(1);
  expect(t.aiOrders[cityOrder]!.target).toBe(0x7f);
  expect(t.aiOrders[cityOrder]!.destX).toBe(5);
  expect(t.aiOrders[past]!.type).toBe(3);
  expect(t.aiOrders[past]!.target).toBe(0x7f);
  expect(t.aiOrders[past]!.destX).toBe(5);

  const si = t.cities.findIndex(c => c.sType >= 2);
  expect(si).toBeGreaterThanOrEqual(0);
  expect(si).toBeLessThan(128);
  const site = t.cities[si]!;
  const sx = 30, sy = 40;
  site.x = sx; site.y = sy;
  site.site.kind = 2; site.site.hard = 0;
  let ruinTile = -1;
  for (let i = 0; i < 256; i++) if (w.scenario.scn[0x710 + i] === 11) { ruinTile = i; break; }
  expect(ruinTile).toBeGreaterThanOrEqual(0);
  t.tiles[sy * MAP_W + sx] = ruinTile;
  t.tileFlags[sy * MAP_W + sx] = (t.tileFlags[sy * MAP_W + sx] ?? 0) & ~0x40;
  t.turn = 1;
  t.options.hiddenMap = false;
  t.ai[1]!.passive = 0;
  hero.x = sx; hero.y = sy;
  stamp(mine, 3, si);
  aiDropInvalidRuin(t, w, 1, mine);
  expect(t.aiOrders[mine]!.type).toBe(3);
  expect(t.aiOrders[mine]!.target).toBe(si);
  expect(t.aiOrders[mine]!.destX).toBe(5);
  expect(t.aiOrders[mine]!.destY).toBe(6);

  expect(hero.x).toBe(sx);
  expect(hero.y).toBe(sy);
  expect(hero.mp).toBe(homeMp);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('a ground item the hero may reach does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  expect(t.items.length).toBeGreaterThan(0);
  const it = t.items[0]!;
  let plain = -1, cityTile = -1;
  for (let i = 0; i < 256; i++) {
    const v = w.scenario.scn[0x710 + i];
    if (v !== 10 && v !== undefined && v <= 11 && plain < 0) plain = i;
    if (v === 10 && cityTile < 0) cityTile = i;
  }
  expect(plain).toBeGreaterThanOrEqual(0);
  expect(cityTile).toBeGreaterThanOrEqual(0);
  let ox = -1, oy = -1;
  for (let y = 0; y < MAP_H && ox < 0; y++) {
    for (let x = 0; x < MAP_W; x++) if (cityAt(t, x, y) < 0) { ox = x; oy = y; break; }
  }
  expect(ox).toBeGreaterThanOrEqual(0);
  const open = oy * MAP_W + ox;
  t.tiles[open] = plain;
  expect(terrainAt(t, w, ox, oy)).not.toBe(10);
  t.tileFlags[open] = (t.tileFlags[open] ?? 0) & ~0x1f;
  it.status = 1; it.x = ox; it.y = oy;
  t.options.hiddenMap = false;
  expect(aiItemReachable(t, w, 1, 0)).toBe(true);

  t.tileFlags[open] = ((t.tileFlags[open] ?? 0) & ~0x0f) | 0x10 | 2;
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);
  t.tileFlags[open] = ((t.tileFlags[open] ?? 0) & ~0x0f) | 0x10 | 1;
  expect(aiItemReachable(t, w, 1, 0)).toBe(true);

  t.options.hiddenMap = true;
  t.fogExplored.fill(0);
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);
  t.options.hiddenMap = false;
  expect(aiItemReachable(t, w, 1, 0)).toBe(true);

  const ci = t.cities.findIndex(c => c.sType < 2 && c.owner === 1);
  expect(ci).toBeGreaterThanOrEqual(0);
  const city = t.cities[ci]!;
  const cx = city.x, cy = city.y;
  t.tiles[cy * MAP_W + cx] = cityTile;
  expect(terrainAt(t, w, cx, cy)).toBe(10);
  expect(cityAt(t, cx, cy)).toBe(ci);
  it.x = cx; it.y = cy;
  expect(aiItemReachable(t, w, 1, 0)).toBe(true);
  city.owner = 2;
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);

  it.x = ox; it.y = oy;
  t.tiles[open] = cityTile;
  expect(terrainAt(t, w, ox, oy)).toBe(10);
  expect(cityAt(t, ox, oy)).toBe(-1);
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);
  t.tiles[open] = plain;

  it.status = 2;
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);
  it.status = 3;
  expect(aiItemReachable(t, w, 1, 0)).toBe(false);
  expect(aiItemReachable(t, w, 1, -1)).toBe(false);
  expect(aiItemReachable(t, w, 1, t.items.length)).toBe(false);

  expect(it.x).toBe(ox);
  expect(it.y).toBe(oy);
  expect(it.status).toBe(3);
  expect(t.tileFlags[open]! & 0x1f).toBe(0x11);
  expect(city.owner).toBe(2);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test('the nearest ground item does not move', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  syncAIOrders(t);
  const calls = t.rngCalls;
  t.rng = 1;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const hero = t.armies[mine]!;
  const homeMp = hero.mp;
  let plain = -1;
  for (let i = 0; i < 256; i++) {
    const v = w.scenario.scn[0x710 + i];
    if (v !== 10 && v !== undefined && v <= 11) { plain = i; break; }
  }
  expect(plain).toBeGreaterThanOrEqual(0);
  let ox = -1, oy = -1;
  for (let y = 2; y < MAP_H - 2 && ox < 0; y++) {
    for (let x = 2; x < MAP_W - 30; x++) {
      let clear = true;
      for (let d = 0; d <= 26; d++) if (cityAt(t, x + d, y) >= 0) clear = false;
      if (clear) { ox = x; oy = y; break; }
    }
  }
  expect(ox).toBeGreaterThanOrEqual(0);
  hero.x = ox; hero.y = oy;
  const paint = (x: number, y: number) => {
    const i = y * MAP_W + x;
    t.tiles[i] = plain;
    t.tileFlags[i] = (t.tileFlags[i] ?? 0) & ~0x1f;
  };
  paint(ox, oy);
  for (let d = 0; d <= 26; d++) paint(ox + d, oy);
  t.options.hiddenMap = false;
  for (const it of t.items) it.status = 0;
  const other = t.armies.length;
  t.armies.push(structuredClone(hero));
  t.armies[other]!.x = ox + 8; t.armies[other]!.y = oy;
  syncAIOrders(t);
  const ho = t.aiOrders[mine]!;
  ho.type = 0; ho.target = 0; ho.destX = 4; ho.destY = 7; ho.front = 2; ho.flags = 0x80;
  const recs = [mine, other, -1, -1, -1, -1];
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: -1, dist: 100 });

  const put = (id: number, dx: number, status = 1) => {
    const it = t.items[id]!;
    it.status = status; it.x = ox + dx; it.y = oy; it.carrier = -1;
  };
  put(2, 4);
  put(4, 0);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 4, dist: 0 });
  put(4, 4);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 4, dist: 4 });

  put(2, 0); put(4, 0);
  t.items[2]!.status = 0; t.items[4]!.status = 0;
  put(1, 25);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 1, dist: 25 });
  put(1, 26);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: -1, dist: 100 });
  ho.type = 1;
  put(1, 5);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 1, dist: 5 });
  put(1, 6);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: -1, dist: 100 });

  ho.type = 0;
  put(1, 0);
  const oo = t.aiOrders[other]!;
  oo.type = 2; oo.target = 0x80 | 1;
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: -1, dist: 100 });
  put(0, 3);
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 0, dist: 3 });

  put(10, 0, 3); t.items[10]!.carrier = mine;
  put(11, 0, 3); t.items[11]!.carrier = mine;
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: 0, dist: 3 });
  put(12, 0, 3); t.items[12]!.carrier = mine;
  expect(aiHeroPickItem(t, w, 1, recs, 0)).toEqual({ item: -1, dist: null });
  expect(aiHeroPickItem(t, w, 1, [-1, -1, -1, -1, -1, -1], 0)).toEqual({ item: -1, dist: null });
  expect(aiHeroPickItem(t, w, 1, recs, 6)).toEqual({ item: -1, dist: null });

  expect(hero.x).toBe(ox);
  expect(hero.y).toBe(oy);
  expect(hero.mp).toBe(homeMp);
  expect(t.items[0]!.status).toBe(1);
  expect(t.items[0]!.x).toBe(ox + 3);
  expect(t.items[1]!.status).toBe(1);
  expect(t.items[10]!.status).toBe(3);
  expect(t.items[10]!.carrier).toBe(mine);
  expect(ho.type).toBe(0);
  expect(ho.target).toBe(0);
  expect(ho.destX).toBe(4);
  expect(oo.type).toBe(2);
  expect(oo.target).toBe(0x81);
  expect(t.tileFlags[oy * MAP_W + ox]! & 0x1f).toBe(0);
  expect(t.rng).toBe(1);
  expect(t.rngCalls).toBe(calls);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

test("the hero's choice does not move", () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const calls = t.rngCalls;
  t.rng = 1;
  t.rngCalls = 0;
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const hero = t.armies[mine]!;
  const homeX = hero.x, homeY = hero.y, homeMp = hero.mp;
  const block = t.ai[1]!;
  const slot = 0;
  block.unitCount[slot] = 0x104;
  const peek = { rng: 1, rngCalls: 0 };
  const r1 = dice(peek, 1, 20, 20);
  const r2 = dice(peek, 1, 20, 20);
  const afterTwo = peek.rng;
  const r3 = dice(peek, 1, 20, 0);
  const r4 = dice(peek, 1, 20, 0);
  expect(r1).toBeGreaterThanOrEqual(21);
  expect(r1).toBeLessThanOrEqual(40);
  expect(r2).toBeGreaterThanOrEqual(21);
  expect(r2).toBeLessThanOrEqual(40);

  const picks = (over: Partial<{ temple: number; templeDist: number; ruin: number; ruinDist: number; city: number; cityDist: number; item: number; itemDist: number }>) =>
    ({ temple: -1, templeDist: 0, ruin: -1, ruinDist: 0, city: -1, cityDist: 0, item: -1, itemDist: 0, ...over });
  const reset = () => { t.rng = 1; t.rngCalls = 0; };
  const none = picks({});
  expect(aiHeroChoose(t, 1, slot, none)).toBe(0);
  expect(t.rngCalls).toBe(2);
  expect(t.rng).toBe(afterTwo);

  reset();
  const temple = picks({ temple: 2, templeDist: 0 });
  expect(aiHeroChoose(t, 1, slot, temple)).toBe(1);
  expect(t.rngCalls).toBe(2);

  reset();
  const ruinWins = picks({ temple: 2, templeDist: 50, ruin: 3, ruinDist: 0 });
  expect(r2 + 100).toBeGreaterThan(r1 - 50 + 100);
  expect(aiHeroChoose(t, 1, slot, ruinWins)).toBe(3);

  reset();
  const tied = picks({ temple: 2, templeDist: r1 - r2, ruin: 3, ruinDist: 0 });
  expect(aiHeroChoose(t, 1, slot, tied)).toBe(1);
  expect(t.rngCalls).toBe(2);

  reset();
  const closed = picks({ city: 4, cityDist: 0, item: 5, itemDist: 0 });
  expect(aiHeroChoose(t, 1, slot, closed)).toBe(0);
  expect(t.rngCalls).toBe(2);

  reset();
  block.unitCount[slot] = 5;
  const cityOnly = picks({ city: 4, cityDist: 0, item: 5, itemDist: 1000 });
  expect(r3 + 100).toBeGreaterThan(0);
  expect(aiHeroChoose(t, 1, slot, cityOnly)).toBe(4);
  expect(t.rngCalls).toBe(4);

  reset();
  const both = picks({ city: 4, cityDist: 0, item: 5, itemDist: 0 });
  const cityScore = r3 + 100;
  const itemScore = r4 + 100;
  expect(aiHeroChoose(t, 1, slot, both)).toBe(itemScore > cityScore ? 2 : 4);
  expect(t.rngCalls).toBe(4);

  reset();
  const cityTie = picks({ city: 4, cityDist: r3 + 100, item: 5, itemDist: 0 });
  expect(aiHeroChoose(t, 1, slot, cityTie)).toBe(2);

  reset();
  block.unitCount[slot] = 4;
  expect(aiHeroChoose(t, 1, -1, cityOnly)).toBe(4);
  expect(t.rngCalls).toBe(4);

  reset();
  const saved = t.ai[1]!;
  (t.ai as (typeof saved | null)[])[1] = null;
  expect(aiHeroChoose(t, 1, slot, cityOnly)).toBe(4);
  expect(t.rngCalls).toBe(4);
  t.ai[1] = saved;
  block.unitCount[slot] = 0x104;

  expect(none).toEqual(picks({}));
  expect(temple.temple).toBe(2);
  expect(block.unitCount[slot]).toBe(0x104);
  expect(hero.x).toBe(homeX);
  expect(hero.y).toBe(homeY);
  expect(hero.mp).toBe(homeMp);
  const played = apply(s, { type: 'endTurn' }, w).state;
  expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
});

// PPC FUN_1000fe90's two counts, on a synthetic row. The row is side 1's.
const setRow = (s: GameState, ci: number, nbs: number[]) => {
  s.nbValid = true;
  for (let k = 0; k < 6; k++) s.nbIdx[ci * 6 + k] = nbs[k] ?? 0xff;
};

describe('aiIdealGarrison (FUN_1000fe90)', () => {
  test('war counts 8, two foreign 4, one 3, none 2; and it does not move or roll', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    aiNeighbourEnsure(t, w);
    const b = t.ai[1]!;
    const calls = t.rngCalls;
    const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
    expect(mine).toBeGreaterThanOrEqual(0);
    const homeX = t.armies[mine]!.x, homeMp = t.armies[mine]!.mp;
    const nOrders = t.aiOrders.length;
    // real cities to name from: Erythea's turn 1 gives side 1 one city (66);
    // other cities are rewritten to owner 2 and 15 for the counts
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 1);
    expect(ci).toBeGreaterThanOrEqual(0);
    const neutral = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && (c.owner < 0 || c.owner > 7));
    expect(neutral).toBeGreaterThanOrEqual(0);
    const foreign = t.cities.findIndex((c, i) => i < t.cityCount && i !== ci && i !== neutral && c.sType < 2);
    expect(foreign).toBeGreaterThanOrEqual(0);
    t.cities[foreign]!.owner = 2;
    const foreign2 = t.cities.findIndex((c, i) => i < t.cityCount && i !== ci && i !== neutral && i !== foreign && c.sType < 2);
    expect(foreign2).toBeGreaterThanOrEqual(0);
    t.cities[foreign2]!.owner = 2;
    b.role[ci] = 4; b.role[neutral] = 0; b.role[foreign] = 5; b.role[foreign2] = 5;
    // no foreign neighbour: 2 (a count of 2 — the PPC's uVar2 initial)
    setRow(t, ci, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(2);
    // a neutral neighbour (owner 0x0F) is not foreign: still 2
    setRow(t, ci, [neutral, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(2);
    // one foreign at peace: 3 (the scenario's row is at war, so clear it first)
    t.diplomacy[1 * 8 + 2] = 0;
    setRow(t, ci, [foreign, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(3);
    // two foreign at peace: 4
    setRow(t, ci, [foreign, foreign2, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(4);
    // one at war: 8 — and it beats any foreign count
    t.diplomacy[1 * 8 + 2] = 2;
    setRow(t, ci, [neutral, foreign, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(8);
    t.diplomacy[1 * 8 + 2] = 10;
    t.cities[foreign]!.owner = 15;
    // a razed slot is skipped (still 2)
    t.cities[foreign]!.sType = 2;
    setRow(t, ci, [foreign, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(2);
    t.cities[foreign]!.sType = 0;
    // the rows and the roles are untouched (slot 0 of the row is what the last
    // setRow wrote: foreign, at peace)
    expect(t.nbIdx[ci * 6]).toBe(foreign);
    expect(b.role[ci]).toBe(4);
    expect(b.role[foreign]).toBe(5);
    expect(t.armies[mine]!.x).toBe(homeX);
    expect(t.armies[mine]!.mp).toBe(homeMp);
    expect(t.armies.length).toBe(s.armies.length);
    expect(t.aiOrders.length).toBe(nOrders);
    expect(t.rngCalls).toBe(calls);
    const played = apply(s, { type: 'endTurn' }, w).state;
    expect(played.rngCalls - s.rngCalls).toBe(END_TURN_T1_CALLS);
  });

  test('the PPC wins on the owner byte: 8 is a war side, 0x0F is not foreign, and the self row counts nothing', () => {    const { w, s } = turn1();
    const t = structuredClone(s);
    aiNeighbourEnsure(t, w);
    const b = t.ai[1]!;
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 1);
    expect(ci).toBeGreaterThanOrEqual(0);
    const neutral = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && (c.owner < 0 || c.owner > 7));
    expect(neutral).toBeGreaterThanOrEqual(0);
    b.role[ci] = 4; b.role[neutral] = 0;
    // main.c's AICityOwner would fold a row of 8 to 0x0F (not foreign); the PPC
    // reads the raw owner byte and finds owner 8's diplomacy word. Owner 8 holds
    // nothing here, so both give 2 — but the PPC's read is what runs.
    setRow(t, ci, [8, 8, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(2);
    // a dead side at war still raises 8 (the PPC reads the table, not aliveness)
    const foe = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner !== 1 && i !== ci && i !== neutral);
    expect(foe).toBeGreaterThanOrEqual(0);
    t.cities[foe]!.owner = 3;
    setRow(t, ci, [foe, 0xff, 0xff, 0xff, 0xff, 0xff]);
    // the scenario's diplomacy is all 10 (war, proposed bits set); a 2 is the same read
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(8);
    setRow(t, ci, [0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect(aiIdealGarrison(t, w, 1, ci)).toBe(2);
  });
});

// FUN_1001072c's common fixture: side 1 holds `ci` (turn 1's Erythea city 66,
// the only Sirian city), with one record of `types` in its 2x2 and `out` fed
// in as the garrison's pick list.
const surplusFixture = (w: World, s: GameState, types: number[], strengths?: number[]) => {
  const t = structuredClone(s);
  syncAIOrders(t);
  const b = t.ai[1]!;
  const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 1);
  expect(ci).toBeGreaterThanOrEqual(0);
  const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
  expect(mine).toBeGreaterThanOrEqual(0);
  const home = t.armies[mine]!;
  const rec = structuredClone(home);
  rec.x = t.cities[ci]!.x + 1; rec.y = t.cities[ci]!.y; rec.owner = 1; rec.mp = 11;
  rec.types = [types[0] ?? 0xff, types[1] ?? 0xff, types[2] ?? 0xff, types[3] ?? 0xff];
  rec.strength = [strengths?.[0] ?? 1, strengths?.[1] ?? 1, strengths?.[2] ?? 1, strengths?.[3] ?? 1];
  rec.baseMove = [10, 10, 10, 10];
  rec.items = [0, 0, 0, 0];
  rec.medals = [0, 0, 0, 0];
  t.armies.push(rec);
  syncAIOrders(t);
  const at = t.armies.length - 1;
  const out: { rec: number; slot: number }[] = [];
  for (let k = 0; k < 4; k++) if (rec.types[k] !== 0xff) out.push({ rec: at, slot: k });
  b.role[ci] = 4;
  b.turnsOwned[ci] = 9;
  return { t, w, b, ci, at, rec, out };
};

describe('aiGarrisonSurplus (FUN_1001072c)', () => {
  test('a total at or below the ideal is untouched; two weak units lose one', () => {
    const { w, s } = turn1();
    const one = surplusFixture(w, s, [2]);
    const calls = one.t.rngCalls;
    expect(aiIdealGarrison(one.t, w, 1, one.ci)).toBe(2);
    aiGarrisonSurplus(one.t, w, 1, one.ci, one.out);
    expect(one.t.armies[one.at]!.types).toEqual(one.rec.types);
    expect(one.t.rngCalls).toBe(calls);                  // total 1 <= ideal 2
    expect(one.t.armies.length).toBe(s.armies.length + 1);
    const two = surplusFixture(w, s, [2, 2], [1, 1]);
    const before = two.t.armies[two.at]!.types.slice();
    const calls2 = two.t.rngCalls;
    aiGarrisonSurplus(two.t, w, 1, two.ci, two.out);
    // total 2, ideal 2: the PPC's gate is 2 <= 2 + 0 before any pick, so the
    // scan — and its die — never run. The types are untouched.
    expect(two.t.armies[two.at]!.types).toEqual(before);
    expect(two.t.rngCalls).toBe(calls2);
  });

  test('the gates: no hero with 16 or fewer, a hero with 15, a spec raises the ideal to 4', () => {
    const { w, s } = turn1();
    // two units, one a hero: heroes != 0 and total 2 <= 15, so the whole
    // block is skipped — the spec lift and the disband never run
    const h2 = surplusFixture(w, s, [0x1c, 2]);
    const hc = h2.t.rngCalls;
    aiGarrisonSurplus(h2.t, w, 1, h2.ci, h2.out);
    expect(h2.t.rngCalls).toBe(hc);
    expect(h2.t.armies[h2.at]!.types[0]).toBe(0x1c);
    // a spec (flag 4) lifts the ideal to 4: total 4, ideal 2 without the lift,
    // so nothing is disbanded only because the lift closes the gap
    const spec = surplusFixture(w, s, [23, 2, 2, 2]);
    expect(aiTypeFlag(w, 23, 4)).not.toBe(0);
    const specTypes = spec.t.armies[spec.at]!.types.slice();
    aiGarrisonSurplus(spec.t, w, 1, spec.ci, spec.out);
    expect(spec.t.armies[spec.at]!.types).toEqual(specTypes);
    expect(spec.t.rngCalls).toBe(hc);                     // ideal 4, total 4: no pick
  });

  test('the loop disbands down to the ideal, and a stale slot after the slide scores and no-ops', () => {
    const { w, s } = turn1();
    const f = surplusFixture(w, s, [2, 3, 4, 5], [1, 9, 9, 9]);
    const before = f.t.armies[f.at]!.types.slice();
    const calls = f.t.rngCalls;
    aiGarrisonSurplus(f.t, w, 1, f.ci, f.out);
    // total 4 (never re-read), ideal 2: the PPC's break is 4 <= 2 + removed.
    // Pass 1 scores only the str-1 Light Inf (one die); disbanding slot 0
    // slides [2,3,4,5] to [3,4,5,ff] with strengths [9,9,9,0]. Pass 2's
    // stale slot-3 entry reads 0xFF, scores 0 plus its die (a stat read of
    // an empty type is 0), wins, and its disband no-ops while removed still
    // counts. Pass 3 finds nothing scored and breaks.
    expect(f.t.armies[f.at]!.types).not.toEqual(before);
    expect(f.t.armies[f.at]!.types).toEqual([3, 4, 5, 0xff]);
    expect(f.out[0]!.rec).toBe(-1);                       // the pick, marked -1
    expect(f.out[1]!.rec).toBe(f.at);                     // a stale entry re-reads its shifted slot
    expect(f.out[2]!.rec).toBe(f.at);
    expect(f.out[3]!.rec).toBe(-1);                       // the phantom removal
    expect(f.t.rngCalls - calls).toBe(2);                 // one die per scored slot
  });

  test('a stale entry scores just the die, so it beats a real weak unit', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    syncAIOrders(t);
    const b = t.ai[1]!;
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.sType < 2 && c.owner === 1);
    expect(ci).toBeGreaterThanOrEqual(0);
    const mine = t.armies.findIndex(a => a.owner === 1 && (a.types[0] ?? 0xff) !== 0xff);
    expect(mine).toBeGreaterThanOrEqual(0);
    // record B holds a weak Light Inf at slot 0 and a strong one at slot 1;
    // record A holds one middling Light Inf. Both stand in the city's 2x2.
    const mk = (types: number[], strengths: number[]) => {
      const rec = structuredClone(t.armies[mine]!);
      rec.x = t.cities[ci]!.x + 1; rec.y = t.cities[ci]!.y; rec.owner = 1; rec.mp = 11;
      rec.types = [types[0]!, types[1] ?? 0xff, 0xff, 0xff];
      rec.strength = [strengths[0]!, strengths[1] ?? 0, 0, 0];
      rec.baseMove = [10, 10, 10, 10];
      rec.items = [0, 0, 0, 0];
      t.armies.push(rec);
      return t.armies.length - 1;
    };
    const recA = mk([2], [2]);
    const recB = mk([2, 2], [1, 9]);
    syncAIOrders(t);
    const out = [{ rec: recB, slot: 0 }, { rec: recB, slot: 1 }, { rec: recA, slot: 0 }];
    b.role[ci] = 4;
    b.turnsOwned[ci] = 9;
    // the dice the reading below needs (2, 2, then 1, 1), whatever the seed's stream holds here
    for (let k = 0; k < 10000; k++) {
      const r = { rng: t.rng, rngCalls: 0 };
      if ([0, 1, 2, 3].map(() => dice(r, 1, 2, 0)).join() === '2,2,1,1') break;
      dice(t, 1, 2, 0);
    }
    const calls = t.rngCalls;
    aiGarrisonSurplus(t, w, 1, ci, out);
    // total 3, ideal 2. Pass 1: the scan walks {B,1} (str 9: skipped, no
    // die), then {A,0} (Light Inf 2 + die 2 = 4), then {B,0} (1 + die 2 =
    // 3). {B,0} wins, is disbanded, and the strong unit slides into slot 0.
    // Pass 2 scans {A,0} (2 + die 1 = 3) and the now-stale {B,1}: a stale
    // entry reads 0xFF — flags 0, stats 0 — and scores just its die (1), so
    // it wins; the break test runs before the disband, and 3 <= 2 + 1 ends
    // the loop with that die rolled for nothing. One live unit is gone.
    expect(out[0]!.rec).toBe(-1);
    expect(out[1]!.rec).toBe(recB);                       // the pick the break forestalled
    expect(out[2]!.rec).toBe(recA);
    expect(t.armies[recA]!.types).toEqual([2, 0xff, 0xff, 0xff]);
    expect(t.armies[recB]!.types).toEqual([2, 0xff, 0xff, 0xff]);
    expect(t.armies[recB]!.strength[0]).toBe(9);
    expect(t.rngCalls - calls).toBe(4);                   // A and B slot 0 in pass 1, A and the stale slot in pass 2
  });
});


