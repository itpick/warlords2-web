// The computer turn's steps (main.c ExecuteAITurn's step functions; PPC FUN_1000c9c8 ..
// FUN_1000d808): each moves, fights or decides as the original's step does.
import { describe, expect, test } from 'vitest';
import { aiMoveStack, aiRecheckTarget, aiAfterBattle } from '../../src/engine/aiMove';
import { aiStepExecute, aiStepRedispatch } from '../../src/engine/aiExec';
import { aiGarrisonCity, aiStepExpand } from '../../src/engine/aiExpand';
import { aiStepOpenFront, aiStepRaids, aiPillage, aiSack, aiRaze } from '../../src/engine/aiFront';
import { aiPickTargetPlayer, aiStepDiplomacy } from '../../src/engine/aiDiplo';
import { aiHeroOffer, aiStepHeroes } from '../../src/engine/aiHeroes';
import { aiFreeRoam, aiSearchSite, AIO_CONTINUE, AIO_DONE, AIO_STUCK } from '../../src/engine/aiRoam';
import { aiSeparateUnits, aiSplitSlots } from '../../src/engine/aiRecords';
import { aiTurn, initAIBlock, syncAIOrders, aiStep0, aiStep7 } from '../../src/engine/ai';
import { aiNeighbours, aiNeutralNeighbours } from '../../src/engine/aiNb';
import { cityAt } from '../../src/engine/armies';
import type { GameEvent } from '../../src/engine/commands';
import { terrainAt } from '../../src/engine/terrain';
import { MAP_W } from '../../src/data/scenario';
import { turn1, addRecord } from '../util/game';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const own = (s: GameState, p: number) => s.cities.findIndex((c, i) => i < s.cityCount && c.sType < 2 && c.owner === p);
const recsOf = (s: GameState, p: number) => s.armies.map((a, i) => [a, i] as const).filter(([a]) => a.owner === p).map(([, i]) => i);

/** Side `p` as a computer with its block, step 0 (the neighbour table) and step 7 (roles) run. */
function ready(w: World, s: GameState, p: number): GameState {
  const t = structuredClone(s);
  t.players[p]!.human = false;
  initAIBlock(t, p);
  syncAIOrders(t);
  aiStep0(t, w, p);
  aiStep7(t, w, p);
  return t;
}

/** A walkable tile west of city ci, free of armies. */
function westOf(w: World, s: GameState, ci: number): { x: number; y: number } | null {
  const c = s.cities[ci]!;
  for (let d = 1; d < 8; d++) {
    const x = c.x - d, y = c.y;
    const t = terrainAt(s, w, x, y);
    if (t === 6 || t === 2 || t === 10 || t === 11) continue;
    if (s.armies.some(a => a.x === x && a.y === y)) continue;
    return { x, y };
  }
  return null;
}

describe('AIMoveStack (FUN_10018180): the move and the battles on its way', () => {
  test('a stack sent to a neutral city fights for it on the way (result 5), takes it and the city becomes role 1', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0x0f && c.sType < 2 && westOf(w, t, i) !== null);
    const at = westOf(w, t, ci)!;
    const rec = addRecord(t, w, 1, at.x, at.y, [4, 4, 4, 4], [9, 9, 9, 9]);
    t.armies[rec]!.mp = 20;
    syncAIOrders(t);
    t.aiOrders[rec] = { ...t.aiOrders[rec]!, type: 1, target: ci };
    const ev: GameEvent[] = [];
    const st = [rec];
    aiMoveStack(t, w, st, t.cities[ci]!.x, t.cities[ci]!.y, ev);
    expect(ev.some(e => e.type === 'battle')).toBe(true);
    expect(t.cities[ci]!.owner).toBe(1);
    expect(t.ai[1]!.role[ci]).toBe(1);                       // FUN_10017ddc's tail
    expect(st.length).toBe(1);
    expect(t.aiOrders[st[0]!]!.type).toBe(0);                 // the battle ended the orders
  });

  test('the move is shown: the stack selected with the armies as they stood, one aiStep per tile, again at the end', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = own(t, 1);
    const c = t.cities[ci]!;
    const rec = addRecord(t, w, 1, c.x + 2, c.y, [2]);
    t.armies[rec]!.mp = 6;
    syncAIOrders(t);
    const ev: GameEvent[] = [];
    aiMoveStack(t, w, [rec], c.x + 6, c.y, ev);
    expect(ev[0]).toMatchObject({ type: 'aiShow', player: 1, lead: rec });
    const first = ev[0] as { armies: { x: number }[] };
    expect(first.armies[rec]!.x).toBe(c.x + 2);
    const steps = ev.filter(e => e.type === 'aiStep');
    expect(steps.length).toBeGreaterThan(0);
    expect(steps.at(-1)).toMatchObject({ armies: [rec], at: { x: t.armies[rec]!.x, y: t.armies[rec]!.y } });
    expect(ev.at(-1)!.type).toBe('aiShow');
    const hidden = ready(w, s, 1);
    hidden.options.hiddenMap = true;
    const r2 = addRecord(hidden, w, 1, c.x + 2, c.y, [2]);
    syncAIOrders(hidden);
    const ev2: GameEvent[] = [];
    aiMoveStack(hidden, w, [r2], c.x + 6, c.y, ev2);
    expect(ev2.filter(e => e.type === 'aiShow' || e.type === 'aiStep')).toEqual([]);   // AIMovesShown: not on a hidden map
  });

  test('the odds gate keeps a city it may take (allowed and >= 51 %)', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0x0f && c.sType < 2 && westOf(w, t, i) !== null);
    const at = westOf(w, t, ci)!;
    const rec = addRecord(t, w, 1, at.x, at.y, [4, 4, 4, 4], [9, 9, 9, 9]);
    syncAIOrders(t);
    expect(aiRecheckTarget(t, w, 1, [rec], ci, t.cities[ci]!.x, t.cities[ci]!.y)).toBe(ci);
  });

  test('after a battle the orders end; a neutral city taken is role 1', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = own(t, 1);
    const rec = recsOf(t, 1)[0]!;
    t.aiOrders[rec] = { ...t.aiOrders[rec]!, type: 1, target: 5, destX: 3, destY: 4 };
    aiAfterBattle(t, w, 1, [rec], ci, 0x0f, []);
    expect(t.ai[1]!.role[ci]).toBe(1);
    expect(t.aiOrders[rec]).toMatchObject({ type: 0, target: 0, destX: 3, destY: 4 });
  });
});

describe('AIStepExecute (FUN_10013484)', () => {
  test('an ordered stack moves toward its destination; every record is marked done', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0x0f && c.sType < 2 && westOf(w, t, i) !== null);
    const at = westOf(w, t, ci)!;
    const start = { x: at.x - 0, y: at.y };
    const rec = addRecord(t, w, 1, start.x, start.y, [4, 4, 4, 4], [9, 9, 9, 9]);
    t.armies[rec]!.mp = 20;
    syncAIOrders(t);
    t.aiOrders[rec] = { ...t.aiOrders[rec]!, type: 1, target: ci, destX: t.cities[ci]!.x, destY: t.cities[ci]!.y };
    const ev: GameEvent[] = [];
    aiStepExecute(t, w, 1, ev);
    expect(ev.some(e => e.type === 'aiStep' || e.type === 'battle')).toBe(true);
    for (const r of recsOf(t, 1)) if (t.armies[r]!.x >= 0) expect(t.aiOrders[r]!.flags & AIO_DONE).toBe(AIO_DONE);
  });

  test('orders for a city that is not one are dropped and the stack is stuck', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const c = t.cities[own(t, 1)]!;
    const rec = addRecord(t, w, 1, c.x + 3, c.y, [2]);
    t.armies[rec]!.mp = 10;
    syncAIOrders(t);
    const site = t.cities.findIndex(x => x.sType >= 2);
    t.aiOrders[rec] = { ...t.aiOrders[rec]!, type: 1, target: site, destX: c.x + 6, destY: c.y };
    aiStepExecute(t, w, 1, []);
    expect(t.aiOrders[rec]).toMatchObject({ type: 0, destX: -1, destY: -1 });
    expect(t.aiOrders[rec]!.flags & AIO_STUCK).toBe(AIO_STUCK);
    expect(t.armies[rec]!.x).toBe(c.x + 3);
  });
});

describe('AIStepGarrisons / AIStepExpand (FUN_100114d4, FUN_1001aa9c)', () => {
  test('the garrison places the strike group on (x+1,y) and the pool on (x,y); the hero keeps its own record', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = own(t, 1), c = t.cities[ci]!;
    for (let k = 0; k < 5; k++) addRecord(t, w, 1, c.x, c.y + 1, [4]);
    addRecord(t, w, 1, c.x, c.y, [0x1c]);
    syncAIOrders(t);
    t.ai[1]!.role[ci] = 8;
    aiGarrisonCity(t, w, 1, ci, true, []);
    const here = t.armies.filter(a => a.owner === 1 && a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1);
    expect(here.every(a => a.types.filter(u => u !== 0xff).length === 1)).toBe(true);        // one unit per record still
    const hero = here.find(a => a.types[0] === 0x1c)!;
    expect(hero).toBeDefined();
    const tiles = new Set(here.map(a => `${a.x},${a.y}`));
    for (const k of tiles) expect([`${c.x + 1},${c.y}`, `${c.x},${c.y}`, `${c.x},${c.y + 1}`, `${c.x + 1},${c.y + 1}`]).toContain(k);
    expect(t.ai[1]!.cflags[ci]! & 0x20).toBe(0x20);            // a hero is in
    for (const a of here) expect(t.aiOrders[t.armies.indexOf(a)]!.home).toBe(ci);
  });

  test('a city with free pool units and a neutral neighbour sends them to capture it (capture-and-continue orders)', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1 && aiNeutralNeighbours(t, w, 1, i).found > 0);
    expect(ci).toBeGreaterThanOrEqual(0);
    const c = t.cities[ci]!;
    for (let k = 0; k < 6; k++) { const r = addRecord(t, w, 1, c.x, c.y, [4], [6]); t.armies[r]!.mp = 16; }
    syncAIOrders(t);
    const before = t.armies.filter(a => a.owner === 1).map(a => `${a.x},${a.y}`);
    const ev: GameEvent[] = [];
    aiStepExpand(t, w, 1, ev);
    const after = t.armies.filter(a => a.owner === 1).map(a => `${a.x},${a.y}`);
    expect(after).not.toEqual(before);
    const sent = t.aiOrders.filter((o, i) => t.armies[i]?.owner === 1 && o.type === 1);
    expect(sent.length + ev.filter(e => e.type === 'battle').length).toBeGreaterThan(0);
    expect(sent.every(o => (o.flags & AIO_CONTINUE) !== 0)).toBe(true);
  });
});

describe('AIStepRedispatch (FUN_1001497c / FUN_10014bcc)', () => {
  test('a weak lone unit in the field is disbanded; a strong one heads for a city', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const c = t.cities[own(t, 1)]!;
    const weak = addRecord(t, w, 1, c.x + 3, c.y + 3, [2], [1]);
    t.armies[weak]!.baseMove[0] = 6; t.armies[weak]!.mp = 6;
    syncAIOrders(t);
    const n = t.armies.length;
    aiStepRedispatch(t, w, 1, false, []);
    expect(t.armies.length).toBe(n - 1);
    const t2 = ready(w, s, 1);
    const strong = addRecord(t2, w, 1, c.x + 3, c.y + 3, [4], [6]);
    t2.armies[strong]!.mp = t2.armies[strong]!.baseMove[0]!;
    syncAIOrders(t2);
    const obj = t2.armies[strong]!;
    aiStepRedispatch(t2, w, 1, false, []);
    // it went for a city (FUN_100143b8: a neutral one it beats, or an own one): it moved, or fought
    expect(obj.x !== c.x + 3 || obj.y !== c.y + 3 || !t2.armies.includes(obj)).toBe(true);
  });
});

describe('fronts and raids (FUN_1000f410, FUN_1001d014, FUN_10013040)', () => {
  test('a Lord with a staging-capable city opens a front on a target side: staging role 7, War proposed', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    t.players[1]!.level = 1;
    t.ai[1]!.inited = false;
    initAIBlock(t, 1);
    aiStep7(t, w, 1);
    for (let ci = 0; ci < t.cityCount; ci++) if (t.cities[ci]!.owner === 1) t.ai[1]!.role[ci] = 8;
    // a battle on record so turn 1 is not "too early" for side 0
    t.ai[1]!.battleMem[2]![0] = 1;
    const target = aiPickTargetPlayer(t, w, 1);
    expect(target).toBeGreaterThanOrEqual(0);
    aiStepOpenFront(t, w, 1);
    const fr = t.ai[1]!.fronts.find(f => f.active)!;
    expect(fr).toBeDefined();
    expect(t.ai[1]!.role[fr.staging]).toBe(7);
    expect((t.diplomacy[1 * 8 + fr.targetPlayer]! >> 2) & 3).toBe(2);
    expect(fr.targets.some(c => c >= 0)).toBe(true);
  });

  test('a passive Knight never raids', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const before = JSON.stringify(t.armies);
    aiStepRaids(t, w, 1, []);
    expect(JSON.stringify(t.armies)).toBe(before);
  });

  test('pillage, sack and raze (FUN_1001b8e0 / FUN_1001ba60 / FUN_1001bbf0)', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const ci = own(t, 1), c = t.cities[ci]!;
    const types = w.units.map((u, i) => i).filter(i => i < 28 && (w.units[i]!.stats[4]! > 100));
    c.slots = [types[0]!, types[1]!, types[2]!, -1];
    const g = t.players[1]!.gold;
    t.players[1]!.level = 0;                                  // not a Warlord: always
    aiSack(t, w, 1, ci);
    expect(c.slots).toEqual([types[0], -1, -1, -1]);
    expect(t.players[1]!.gold).toBeGreaterThan(g);
    aiPillage(t, w, 1, ci);
    expect(c.slots[0]).toBe(-1);
    const ci2 = t.cities.findIndex((x, i) => i < t.cityCount && x.owner === 0x0f && x.sType < 2);
    t.cities[ci2]!.owner = 1;
    const nb = aiNeighbours(t, ci2);
    for (let k = 0; k < 6; k++) if (nb.idx[k] !== 0xff) t.cities[nb.idx[k]!]!.owner = 0x0f;
    const ev: GameEvent[] = [];
    aiRaze(t, w, 1, ci2, [], false, ev);
    expect(t.cities[ci2]!.owner).toBe(0x0f);
    expect(terrainAt(t, w, t.cities[ci2]!.x, t.cities[ci2]!.y)).not.toBe(10);
    expect(ev).toEqual([{ type: 'razed', city: ci2 }]);
  });
});

describe('diplomacy (FUN_10011804)', () => {
  test('with Diplomacy off only the orphan claim runs', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const d = Array.from(t.diplomacy);
    aiStepDiplomacy(t, w, 1);
    expect(Array.from(t.diplomacy)).toEqual(d);
  });
  test('with Diplomacy on the proposals are rewritten: Peace with the unexplored, Hostile toward a side that took our cities', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    t.options.diplomacy = true;
    t.aiOrigValid = true;
    // side 2 holds four cities originally ours
    let n = 0;
    for (let ci = 0; ci < t.cityCount && n < 4; ci++) if (t.cities[ci]!.owner === 0x0f && t.cities[ci]!.sType < 2) { t.cities[ci]!.owner = 2; t.aiOrig[ci] = 1; n++; }
    aiStepDiplomacy(t, w, 1);
    expect((t.diplomacy[1 * 8 + 2]! >> 2) & 3).toBeGreaterThanOrEqual(1);
  });
});

describe('heroes (FUN_100164e4, FUN_10032a24)', () => {
  test('the hero step lists the side\'s heroes and rolls the choice; a Knight\'s hero stays home on turn 1', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const c = t.cities[own(t, 1)]!;
    const h = addRecord(t, w, 1, c.x, c.y, [0x1c]);
    t.armies[h]!.mp = 16;
    syncAIOrders(t);
    const calls = t.rngCalls;
    aiStepHeroes(t, w, 1, []);
    expect(t.ai[1]!.heroCount).toBe(1);
    expect(t.rngCalls).toBeGreaterThan(calls);
    const hero = t.armies.find(a => a.owner === 1 && a.types[0] === 0x1c)!;
    expect(hero.x >= c.x && hero.x <= c.x + 1 && hero.y >= c.y && hero.y <= c.y + 1).toBe(true);
  });
  test('the paid offer: some seed buys a hero placed in an own city, paid, its allies with it', () => {
    let found = false;
    for (let seed = 1; seed <= 200 && !found; seed++) {
      const { w, s } = turn1(seed);
      const t = ready(w, s, 1);
      t.turn = 2;
      t.players[1]!.gold = 5000;
      const n = t.armies.length;
      aiHeroOffer(t, w, 1);
      if (t.armies.length === n) continue;
      found = true;
      const hero = t.armies[n]!;
      expect(hero.types[0]).toBe(0x1c);
      expect(cityAt(t, hero.x, hero.y)).toBeGreaterThanOrEqual(0);
      expect(t.cities[cityAt(t, hero.x, hero.y)]!.owner).toBe(1);
      expect(t.players[1]!.gold).toBeLessThan(5000 - 299);
    }
    expect(found).toBe(true);
  });
});

describe('free roam and site search (FUN_1001a348, FUN_10013a10)', () => {
  test('a released unit on a hidden map roams toward unexplored land and ends stuck', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    t.options.hiddenMap = true;
    const c = t.cities[own(t, 1)]!;
    // side 1 has seen only its city's surround (Hidden Map from the start)
    const FOG = 2184;
    t.fogExplored.fill(0, FOG, 2 * FOG);
    for (let y = c.y - 3; y <= c.y + 4; y++) for (let x = c.x - 3; x <= c.x + 4; x++) {
      const bit = y * 112 + x;
      t.fogExplored[FOG + (bit >> 3)] = t.fogExplored[FOG + (bit >> 3)]! | (1 << (bit & 7));
    }
    const r = addRecord(t, w, 1, c.x + 2, c.y, [4], [6]);
    t.armies[r]!.mp = 16;
    syncAIOrders(t);
    const a = t.armies[r]!;                         // by identity: a battle on the way may shift the records
    aiFreeRoam(t, w, 1, r, -1, []);
    expect(a.x !== c.x + 2 || a.y !== c.y).toBe(true);
  });
  test('a hero on an unsearched ruin searches it: +3 XP, the ruin is explored for everyone', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const si = t.cities.findIndex(c => c.sType >= 3 && c.site.kind !== 0 && c.site.searchable && !c.site.guardian && terrainAt(t, w, c.x, c.y) === 11);
    expect(si).toBeGreaterThanOrEqual(0);
    const site = t.cities[si]!;
    const h = addRecord(t, w, 1, site.x, site.y, [0x1c]);
    t.armies[h]!.mp = 10;
    syncAIOrders(t);
    expect(aiSearchSite(t, w, 1, h, si, [])).toBe(2);
    expect(t.armies[h]!.xp[0]).toBe(3);
    expect(site.site.kind).toBe(0);
    expect(t.tileFlags[site.y * MAP_W + site.x]! & 0x40).toBe(0x40);
  });
});

describe('records (main.c AISplitSlots / AISeparateUnits)', () => {
  test('a split moves the chosen slots to a new record on the tile with the same orders', () => {
    const { w, s } = turn1();
    const t = ready(w, s, 1);
    const r = addRecord(t, w, 1, 10, 10, [2, 3, 4]);
    syncAIOrders(t);
    t.aiOrders[r]!.type = 1; t.aiOrders[r]!.target = 7;
    const nr = aiSplitSlots(t, w, 1, r, [1]);
    expect(nr).toBe(t.armies.length - 1);
    expect(t.armies[r]!.types).toEqual([2, 4, 0xff, 0xff]);
    expect(t.armies[nr]!.types).toEqual([3, 0xff, 0xff, 0xff]);
    expect([t.armies[nr]!.x, t.armies[nr]!.y]).toEqual([10, 10]);
    expect(t.aiOrders[nr]).toMatchObject({ type: 1, target: 7 });
    const a = t.armies[r]!;
    const out = aiSeparateUnits(t, w, 1, [{ army: a, slot: 0 }, { army: a, slot: 1 }], []);
    expect(out).toEqual([r]);                               // a record whose every unit is listed stays whole
  });
});

describe('the whole computer turn (ExecuteAITurn)', () => {
  test('the progress strip at the original\'s values, between aiTurn and aiTurnEnd', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const ev: GameEvent[] = [];
    aiTurn(t, w, 1, ev);
    expect(ev[0]).toEqual({ type: 'aiTurn', player: 1 });
    expect(ev.at(-1)!.type).toBe('aiTurnEnd');
    expect((ev.at(-1) as { player?: number }).player).toBe(1);
    expect(ev.filter(e => e.type === 'aiProgress').map(e => (e as { progress: number }).progress))
      .toEqual([10, 15, 20, 25, 30, 40, 45, 50, 55, 60, 65, 70, 75, 80, 85, 90, 95]);
  });
});

describe('vectoring (ext+0x3E, PPC FUN_1004a854 / main.c ProcessVectorTransit, AIVectorTo)', () => {
  test('a vectored city\'s unit goes off the map, waits a turn (e -> f) and lands on the destination city', async () => {
    const { processStartOfTurn } = await import('../../src/engine/turnstart');
    const { w, s } = turn1();
    const t = structuredClone(s);
    const p = 1;
    const mine = t.cities.map((c, i) => [c, i] as const).filter(([c, i]) => i < t.cityCount && c.owner === p && c.sType < 2);
    let src = mine[0]![1], dst = mine[1]?.[1] ?? -1;
    if (dst < 0) {                                         // give side 1 a second city
      dst = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0x0f && c.sType < 2);
      t.cities[dst]!.owner = p;
    }
    const c = t.cities[src]!;
    const type = c.slots[0]!;
    c.production = type; c.progress = 1; c.vector = dst;
    t.players[p]!.gold = 1000;
    t.turn = 2;                                            // no turn-1 free hero in the way
    processStartOfTurn(t, w, p);
    const made = t.armies.find(a => a.transit)!;
    expect(made.types[0]).toBe(type);
    expect([made.x, made.y]).toEqual([-1, -1]);
    expect(made.transit).toEqual({ stage: 'e', dst, org: src });
    processStartOfTurn(t, w, p);
    expect(made.transit?.stage).toBe('f');
    processStartOfTurn(t, w, p);
    expect(made.transit).toBeUndefined();
    const d = t.cities[dst]!;
    expect(made.x >= d.x && made.x <= d.x + 1 && made.y >= d.y && made.y <= d.y + 1).toBe(true);
    void src;
  });
  test('the Standard (-2): a unit vectored to the planted Standard lands on its tile (FUN_1004a5f0 x -2, FUN_1004a854, FUN_10034074)', async () => {
    const { processStartOfTurn, VECTOR_STANDARD } = await import('../../src/engine/turnstart');
    const { ITEM_ST_GROUND } = await import('../../src/engine/heroes');
    const { w, s } = turn1();
    const t = structuredClone(s);
    const p = 1;
    const src = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === p && c.sType < 2);
    const c = t.cities[src]!;
    // a plains tile near the city for the planted Standard (item p, RD bit 0x40)
    let fx = -1, fy = -1;
    for (let r = 2; r < 8 && fx < 0; r++)
      for (let dy = -r; dy <= r && fx < 0; dy++)
        for (let dx = -r; dx <= r && fx < 0; dx++)
          if (terrainAt(t, w, c.x + dx, c.y + dy) === 7 && !t.armies.some(a => a.x === c.x + dx && a.y === c.y + dy)) { fx = c.x + dx; fy = c.y + dy; }
    expect(fx).toBeGreaterThanOrEqual(0);
    const plant = (st: GameState) => {
      Object.assign(st.items[p]!, { status: ITEM_ST_GROUND, carrier: -1, x: fx, y: fy });
      st.roadFlags[fy * MAP_W + fx] = st.roadFlags[fy * MAP_W + fx]! | 0x40;
    };
    plant(t);
    const type = c.slots[0]!;
    c.production = type; c.progress = 1; c.vector = VECTOR_STANDARD;
    t.players[p]!.gold = 1000;
    t.turn = 2;
    const back = structuredClone(t);
    processStartOfTurn(t, w, p);
    const made = t.armies.find(a => a.transit)!;
    expect([made.x, made.y]).toEqual([-2, -1]);
    expect(made.transit).toEqual({ stage: 'e', dst: VECTOR_STANDARD, org: src });
    processStartOfTurn(t, w, p);
    expect(made.transit?.stage).toBe('f');
    expect(t.cities[src]!.vector).toBe(VECTOR_STANDARD);       // planted: the vector stays
    processStartOfTurn(t, w, p);
    expect(made.transit).toBeUndefined();
    expect([made.x, made.y]).toEqual([fx, fy]);
    // not planted when it is due: FUN_10034130 stops the side's vectors to the Standard and the
    // unit turns into a transit back to its own city (not disbanded)
    processStartOfTurn(back, w, p);
    const m2 = back.armies.find(a => a.transit)!;
    processStartOfTurn(back, w, p);
    back.roadFlags[fy * MAP_W + fx] = back.roadFlags[fy * MAP_W + fx]! & ~0x40;
    processStartOfTurn(back, w, p);
    expect(back.cities[src]!.vector).toBe(-1);
    expect([m2.x, m2.y]).toEqual([-1, -1]);
    expect(m2.transit).toEqual({ stage: 'e', dst: src, org: src });
  });
  test('a city vectored to a razed one stops producing; capture clears the vectors aimed at the city', async () => {
    const { razeCity } = await import('../../src/engine/victory');
    const { s } = turn1();
    const t = structuredClone(s);
    const a = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1);
    const b = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 0x0f && c.sType < 2);
    t.cities[a]!.production = t.cities[a]!.slots[0]!; t.cities[a]!.progress = 2; t.cities[a]!.vector = b;
    razeCity(t, b, 1);
    expect(t.cities[a]!).toMatchObject({ production: -1, progress: 0, vector: -1 });
  });
});

test('a temple blesses the side\'s units there once (PPC FUN_10052900: +1 strength, a hero +1 XP, the temple\'s status bit)', async () => {
  const { aiTempleBless, aiBlessedAt, templeBit } = await import('../../src/engine/aiRoam');
  const { w, s } = turn1();
  const t = ready(w, s, 1);
  const si = t.cities.findIndex(c => c.sType === 2);
  expect(si).toBeGreaterThanOrEqual(0);
  const c = t.cities[si]!;
  const h = addRecord(t, w, 1, c.x, c.y, [0x1c], [5]);
  const u = addRecord(t, w, 1, c.x, c.y, [4], [4]);
  syncAIOrders(t);
  const bit = templeBit(t, si);
  expect([2, 4, 8, 16]).toContain(bit);
  expect(aiTempleBless(t, 1, h)).toBe(2);
  expect(t.armies[h]!.strength[0]).toBe(6);
  expect(t.armies[h]!.xp[0]).toBe(1);
  expect(t.armies[u]!.strength[0]).toBe(5);
  expect(aiBlessedAt(t, h, si)).toBe(true);
  expect(aiTempleBless(t, 1, h)).toBe(0);               // "We have already blessed thee!"
  expect(t.armies[u]!.strength[0]).toBe(5);
});
