import { describe, expect, test } from 'vitest';
import { addRecord, erythea, heroAt, turn1, TEST_SEED } from '../util/game';
import { newGame } from '../../src/engine/init';
import { processStartOfTurn } from '../../src/engine/turnstart';
import { apply } from '../../src/engine/commands';
import { stackLeadAt, buildStack, stackChecks, nextGroupLead } from '../../src/engine/stack';
import { computePath, buildFlagGrid, pathBuildStack, previewPath, TERRAIN_COST, ARMY_EMBARKED_BIT } from '../../src/engine/move';
import { fogBit } from '../../src/engine/fog';
import { HERO, S } from '../../src/data/units';
import { terrainType } from '../../src/data/scenario';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const go = (w: World, s: GameState, armies: number[], x: number, y: number) => apply(s, { type: 'move', armies, to: { x, y } }, w);

describe('stacks at Mirea on turn 1', () => {
  const { w, s } = turn1();
  const lead = stackLeadAt(s, w, 86, 8, 0);
  test('the hero leads (fight order + 50 for heroes)', () => {
    expect(s.armies[lead]!.types[0]).toBe(HERO);
  });
  test('two slots: hero selected (14 MP), Heavy Cav. its own group (16 MP)', () => {
    const slots = buildStack(s, w, lead);
    expect(slots.map(x => [s.armies[x.army]!.mp, x.group, x.selected])).toEqual([[14, 0, true], [16, 1, false]]);
    expect(stackChecks(slots)).toEqual(['check', 'x']);
  });
  test('Next Group picks the Mirea stack and marks it visited', () => {
    expect(nextGroupLead(s, w, 0)).toBe(lead);
    const r = apply(s, { type: 'nextGroup' }, w);
    expect(r.events).toEqual([{ type: 'nextGroupSelected', armies: [lead] }]);
    expect(r.state.armies[lead]!.visited).toBe(true);
  });
});

describe('the original\'s turn-1 walk', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  const a = go(w, s, [hero], 86, 11);
  test('down the road to (86,11): path (86,9),(86,10),(86,11), cost 3, 14 -> 11', () => {
    expect(a.events[0]).toEqual({ type: 'moved', armies: [hero], path: [{ x: 86, y: 9 }, { x: 86, y: 10 }, { x: 86, y: 11 }] });
    expect(a.events).toHaveLength(1);
    expect(a.state.armies[hero]!.mp).toBe(11);
    expect(a.state.armies[hero]!.orders).toBe(0);       // arrived: orders cleared
  });
  const b = go(w, a.state, [hero], 87, 11), c = go(w, b.state, [hero], 88, 11), d = go(w, c.state, [hero], 89, 11);
  test('east through marsh: 11 -> 6 -> 1', () => {
    expect(b.state.armies[hero]!.mp).toBe(6);
    expect(c.state.armies[hero]!.mp).toBe(1);
  });
  test('the fourth click is refused with 1 MP left; the path is kept (orders to (89,11))', () => {
    expect(d.events).toEqual([{ type: 'moveRefused', reason: 'noMoves' }]);
    const h = d.state.armies[hero]!;
    expect([h.x, h.y, h.mp, h.orders, h.dest.x, h.dest.y]).toEqual([88, 11, 1, 1, 89, 11]);
  });
  test('without Hidden Map every tile is known and a move changes no fog (PPC FUN_1000931c)', () => {
    expect(fogBit(s.fogExplored, 0, 0, 0)).toBe(true);
    expect(c.state.fogExplored).toEqual(s.fogExplored);
    expect(c.state.fogVisible).toEqual(s.fogVisible);
  });
  test('the army bit follows the stack; Mirea keeps it for the Heavy Cav.', () => {
    expect(c.state.tileFlags[11 * 112 + 88]! & 0x10).toBe(0x10);
    expect(c.state.tileFlags[11 * 112 + 87]! & 0x10).toBe(0);
    expect(c.state.tileFlags[8 * 112 + 86]! & 0x10).toBe(0x10);
  });
  test('the Heavy Cav. stayed in Mirea with 16 MP', () => {
    const cav = d.state.armies.findIndex(x => x.owner === 0 && x.types[0] === 4);
    expect([d.state.armies[cav]!.x, d.state.armies[cav]!.y, d.state.armies[cav]!.mp]).toEqual([86, 8, 16]);
  });
  test('the hover preview gives the cumulative cost of each step', () => {
    // from (87,11): up onto the road at (88,10) (1), then the marsh at (89,11) (5)
    expect(previewPath(b.state, w, [hero], { x: 89, y: 11 })).toEqual({ steps: [{ x: 88, y: 10 }, { x: 89, y: 11 }], cum: [1, 6] });
  });
});

const FOG_BYTES = 2184;
/** Hidden Map, then only the tiles named here stay explored for player 0. */
function exploredOnly(s: GameState, tiles: { x: number; y: number }[]): void {
  s.options = { ...s.options, hiddenMap: true };
  s.fogExplored.fill(0, 0, FOG_BYTES);
  for (const t of tiles) {
    const idx = t.y * 112 + t.x;
    const o = idx >> 3;
    s.fogExplored[o] = (s.fogExplored[o] ?? 0) | (1 << (idx & 7));
  }
}

describe('path search fog and naval blocking (FUN_10042ee4)', () => {
  test('hidden-map fog exempts a ground destination, not the source tile', () => {
    const open = heroAt(86, 8, 20);
    exploredOnly(open.s, [{ x: 86, y: 8 }, { x: 86, y: 9 }]);
    expect(computePath(open.s, open.w, [open.hero], { x: 86, y: 10 })).toEqual([{ x: 86, y: 9 }, { x: 86, y: 10 }]);
    const shut = heroAt(86, 8, 20);
    exploredOnly(shut.s, [{ x: 86, y: 9 }, { x: 86, y: 10 }]);
    expect(computePath(shut.s, shut.w, [shut.hero], { x: 86, y: 10 })).toBeNull();
  });
  test('flying and naval fog exempts the destination row or column', () => {
    const { w, s, hero } = heroAt(86, 8, 20);
    s.items.push({ name: 'Wings', type: 5, value: 1, status: 3, carrier: hero, x: 0, y: 0 });
    exploredOnly(s, [{ x: 86, y: 8 }]);
    expect(computePath(s, w, [hero], { x: 88, y: 8 })).not.toBeNull();
    const ground = heroAt(86, 8, 20);
    exploredOnly(ground.s, [{ x: 86, y: 8 }]);
    expect(computePath(ground.s, ground.w, [ground.hero], { x: 88, y: 8 })).toBeNull();
    const naval = heroAt(17, 5, 20);
    const ship = addRecord(naval.s, naval.w, 0, 17, 5, [5]);
    exploredOnly(naval.s, [{ x: 17, y: 5 }]);
    expect(computePath(naval.s, naval.w, [ship], { x: 19, y: 5 })).not.toBeNull();
  });
  test('a naval tile blocks only when the water bit is clear, so a cost-0 coastal city stays open', () => {
    const { w, s } = heroAt(0, 0, 20);
    expect((w.units[5]!.stats[S.NAVAL]! & 0xff) >= 1).toBe(true);
    const st = structuredClone(s);
    const ship = addRecord(st, w, 0, 17, 5, [5]);
    const path = computePath(st, w, [ship], { x: 18, y: 8 });
    expect(path).not.toBeNull();
    expect(path!.some(p => p.x === 17 && p.y === 7 || p.x === 18 && p.y === 7 || p.x === 17 && p.y === 8)).toBe(true);
  });
});

describe('fog with Hidden Map', () => {
  const { w, setup } = erythea();
  setup.options = { ...setup.options, hiddenMap: true };
  const start = newGame(w, setup, TEST_SEED);
  const s = apply(start.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state;
  const hero = stackLeadAt(s, w, 86, 8, 0);
  test('moving reveals 3x3 around each step', () => {
    expect(fogBit(s.fogVisible, 0, 89, 12)).toBe(false);
    const a = go(w, s, [hero], 86, 11), b = go(w, a.state, [hero], 87, 11), c = go(w, b.state, [hero], 88, 11);
    expect(fogBit(c.state.fogVisible, 0, 89, 12)).toBe(true);
    expect(fogBit(c.state.fogExplored, 0, 89, 12)).toBe(true);
    expect(fogBit(c.state.fogVisible, 0, 90, 13)).toBe(false);
  });
});

describe('Next Group and Leave Group', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  const cav = s.armies.findIndex(x => x.owner === 0 && x.types[0] === 4);
  test('MP play no part in Next Group (FUN_100559ac)', () => {
    const t = structuredClone(s);
    t.armies[hero]!.mp = 0;
    expect(nextGroupLead(t, w, 0)).toBe(hero);
  });
  test('a record left to Defend is passed over', () => {
    const t = structuredClone(s);
    t.armies[hero]!.defending = true;
    expect(nextGroupLead(t, w, 0)).toBe(cav);
  });
  test('Leave Group (0x57E) sets the turn\'s skip bit, keeps MP, then Next Group picks the Heavy Cav.', () => {
    const r = apply(s, { type: 'leaveGroup', armies: [hero] }, w);
    expect(r.state.armies[hero]!.mp).toBe(14);
    expect(r.state.armies[hero]!.fortify & 0x40).toBe(0x40);
    expect(r.events).toEqual([{ type: 'nextGroupSelected', armies: [cav] }]);
    // the old name is gone
    expect(() => apply(s, { type: 'skip', armies: [hero] } as never, w)).toThrow(/unknown command skip/);
  });
  test('pass 2 clears only the current side\'s visited flags', () => {
    const t = structuredClone(s);
    for (const a of t.armies) a.visited = true;
    const r = apply(t, { type: 'nextGroup' }, w);
    expect(r.events[0]).toMatchObject({ type: 'nextGroupSelected' });
    expect(r.state.armies.filter(a => a.owner !== 0).every(a => a.visited)).toBe(true);
    expect(r.state.armies.filter(a => a.owner === 0 && a.visited)).toHaveLength(1);
  });
});

describe('group tags (+0x11)', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  const cav = s.armies.findIndex(x => x.owner === 0 && x.types[0] === 4);
  test('a group of two records is selected and moves together after reselect', () => {
    const g = apply(s, { type: 'setGroups', slots: [{ army: hero, group: 0 }, { army: cav, group: 0 }] }, w).state;
    expect([g.armies[hero]!.group, g.armies[cav]!.group]).toEqual([1, 1]);
    const lead = stackLeadAt(g, w, 86, 8, 0);
    expect(lead).toBe(hero);
    const slots = buildStack(g, w, lead);
    expect(slots.map(x => [x.army, x.group, x.selected])).toEqual([[hero, 0, true], [cav, 0, true]]);
    expect(stackChecks(slots)).toEqual(['check', 'hidden']);
    const r = go(w, g, slots.filter(x => x.selected).map(x => x.army), 86, 10);
    expect(r.events[0]).toEqual({ type: 'moved', armies: [hero, cav], path: [{ x: 86, y: 9 }, { x: 86, y: 10 }] });
    expect([r.state.armies[cav]!.x, r.state.armies[cav]!.y, r.state.armies[cav]!.mp]).toEqual([86, 10, 14]);
  });
  test('a record with a different group stays behind', () => {
    const g = apply(s, { type: 'setGroups', slots: [{ army: hero, group: 0 }, { army: cav, group: 1 }] }, w).state;
    expect([g.armies[hero]!.group, g.armies[cav]!.group]).toEqual([0, 0]);
    const slots = buildStack(g, w, stackLeadAt(g, w, 86, 8, 0));
    expect(slots.filter(x => x.selected).map(x => x.army)).toEqual([hero]);
  });
  test('turn start clears a tag only one on-map unit carries (PPC FUN_10021e20)', () => {
    const t = structuredClone(s);
    t.armies[hero]!.group = 3;
    processStartOfTurn(t, w, 0);
    expect(t.armies[hero]!.group).toBe(0);
  });
  test('turn start keeps tag 1 and a tag held by two units of one record', () => {
    const t = structuredClone(s);
    t.armies[hero]!.group = 1;
    t.armies[cav]!.group = 4;
    t.armies[cav]!.types[1] = 1;
    processStartOfTurn(t, w, 0);
    expect(t.armies[hero]!.group).toBe(1);
    expect(t.armies[cav]!.group).toBe(4);
  });
  test('turn start clears tags 2..254 on one unit and leaves an off-map record', () => {
    const t = structuredClone(s);
    t.armies[hero]!.group = 200;
    const off = addRecord(t, w, 0, -1, -1, [4]);
    t.armies[off]!.group = 6;
    processStartOfTurn(t, w, 0);
    expect(t.armies[hero]!.group).toBe(0);
    expect(t.armies[off]!.group).toBe(6);
  });
  test('a stack commit gives a defending group tag 1 and reuses the later active tag', () => {
    const t = structuredClone(s);
    t.armies[hero]!.group = 5;
    t.armies[cav]!.group = 7;
    const a = addRecord(t, w, 0, 10, 10, [4]);
    const b = addRecord(t, w, 0, 10, 10, [4]);
    t.armies[a]!.defending = true;
    t.armies[b]!.fortify = 3;
    const g = apply(t, { type: 'setGroups', slots: [
      { army: hero, group: 0 }, { army: cav, group: 0 },
      { army: a, group: 1 }, { army: b, group: 1 },
    ] }, w).state;
    expect([g.armies[hero]!.group, g.armies[cav]!.group]).toEqual([7, 7]);
    expect([g.armies[a]!.group, g.armies[b]!.group]).toEqual([1, 1]);
  });
  test('an active group takes a new tag the side does not already carry', () => {
    const t = structuredClone(s);
    const other = addRecord(t, w, 0, 20, 20, [4]);
    t.armies[other]!.group = 1;
    const g = apply(t, { type: 'setGroups', slots: [{ army: hero, group: 0 }, { army: cav, group: 0 }] }, w).state;
    expect([g.armies[hero]!.group, g.armies[cav]!.group]).toEqual([2, 2]);
    expect(g.armies[other]!.group).toBe(1);
  });
  test('selected records stop defending, and the skip bit stays', () => {
    const t = structuredClone(s);
    t.armies[hero]!.defending = true;
    t.armies[hero]!.fortify = 0x43;
    t.armies[cav]!.defending = true;
    t.armies[cav]!.fortify = 3;
    const g = apply(t, { type: 'setGroups', slots: [
      { army: hero, group: 0, selected: true }, { army: cav, group: 0, selected: true },
    ] }, w).state;
    expect(g.armies[hero]!.defending).toBe(false);
    expect(g.armies[hero]!.fortify).toBe(0x40);
    expect(g.armies[cav]!.defending).toBe(false);
    expect(g.armies[cav]!.fortify).toBe(0);
  });
});

describe('costs and blocking', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  test('terrain cost table (FUN_10044110): mountains block', () => {
    expect(TERRAIN_COST).toEqual([1, 1, 1, 2, 4, 6, 0, 2, 5, 2, 1, 2]);
  });
  test('a neutral city (Myre, 87..88 x 14..15) is blocked for a human ground stack except as the destination', () => {
    const g = buildFlagGrid(s, w, pathBuildStack(s, w, [hero]));
    expect(g[14 * 112 + 87]! & 7).toBe(0);
    expect(g[8 * 112 + 86]! & 0x80).toBe(0x80);       // own city flag
  });
  // main.c ExecutePathSteps / FUN_10017844: a path never attacks; the stack stops in front of the
  // foreign city and keeps its orders (stoppedShort). Only an adjacent click or step attacks.
  test('a path onto Myre stops in front, orders kept', () => {
    const fresh = structuredClone(s);
    fresh.armies[hero]!.mp = 40;                       // enough to reach Myre this turn
    const r = go(w, fresh, [hero], 87, 14);
    expect(r.events[0]).toMatchObject({ type: 'moved' });
    expect(r.events.at(-1)).toEqual({ type: 'stoppedShort', armies: [hero] });
    const h = r.state.armies[hero]!;
    expect(Math.max(Math.abs(h.x - 87), Math.abs(h.y - 14))).toBe(1);
    expect([h.orders, h.dest.x, h.dest.y]).toEqual([1, 87, 14]);
  });
  test('a move next to Myre onto it is the attack (cursor 8): fought, then the hero advances', () => {
    const fresh = structuredClone(s);
    Object.assign(fresh.armies[hero]!, { x: 87, y: 13, mp: 10 });
    const r = go(w, fresh, [hero], 87, 14);
    expect(r.events[0]!.type).toBe('battle');
    const h = r.state.armies.find(a => a.types[0] === 0x1c)!;   // the dead garrison shifts the table
    expect([h.x, h.y, h.mp]).toEqual([87, 14, 8]);
  });
  test('a move from the coastal city onto the sea boards there (main.c:16140, the human too)', () => {
    expect(computePath(s, w, [hero], { x: 84, y: 7 })).toEqual([{ x: 85, y: 7 }, { x: 84, y: 7 }]);
    const r = go(w, s, [hero], 84, 7);
    // the one affordable step onto the water commits and boards the stack (result 2):
    // stoppedShort keeps the orders, the rest of the path runs next turn
    expect(r.events[0]).toMatchObject({ type: 'moved', path: [{ x: 85, y: 7 }] });
    expect(r.events.at(-1)).toEqual({ type: 'stoppedShort', armies: [hero] });
    expect(r.state.armies[hero]!.status & ARMY_EMBARKED_BIT).toBe(ARMY_EMBARKED_BIT);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([85, 7]);
    expect(r.state.armies[hero]!.orders).toBe(1);
  });
  test('an unreachable tile (mountains) is refused with noPath and the orders are cleared', () => {
    let mx = -1, my = -1;
    for (let y = 0; y < 156 && mx < 0; y++) for (let x = 0; x < 112; x++) if (terrainType(w.scenario, x, y) === 6) { mx = x; my = y; break; }
    expect(computePath(s, w, [hero], { x: mx, y: my })).toBe(null);
    const r = go(w, s, [hero], mx, my);
    expect(r.events).toEqual([{ type: 'moveRefused', reason: 'noPath' }]);
    expect(r.state.armies[hero]!.orders).toBe(0);
  });
  test('cancelPath clears stored orders and the destination (PPC FUN_10014bcc pattern: +0x12/+0x14 = -1)', () => {
    const p = apply(s, { type: 'setPath', armies: [hero], to: { x: 86, y: 11 } }, w).state;
    expect(p.armies[hero]!.orders).toBe(1);
    const c = apply(p, { type: 'cancelPath', armies: [hero] }, w).state.armies[hero]!;
    expect(c.orders).toBe(0);
    expect(c.dest).toEqual({ x: -1, y: -1 });
    expect(c.group).toBe(p.armies[hero]!.group);   // the human cancel keeps the group tag
  });
  test('step S from Mirea is a one-step move without a search (adjacent, same element)', () => {
    const r = apply(s, { type: 'step', armies: [hero], dir: 4 }, w);   // S
    expect(r.events[0]).toEqual({ type: 'moved', armies: [hero], path: [{ x: 86, y: 9 }] });
  });
  test('runOrders runs the stored path', () => {
    const p = apply(s, { type: 'setPath', armies: [hero], to: { x: 86, y: 11 } }, w).state;
    const r = apply(p, { type: 'runOrders', armies: [hero] }, w);
    expect(r.events).toEqual([{ type: 'moved', armies: [hero], path: [{ x: 86, y: 9 }, { x: 86, y: 10 }, { x: 86, y: 11 }] }]);
    expect(r.state.armies[hero]!.orders).toBe(0);
  });
});

describe('Move All Armies (PPC FUN_10041cf8)', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0);
  const cav = s.armies.findIndex(x => x.owner === 0 && x.types[0] === 4);
  // orders for both records, nothing selected: the hero to (86,11), the Heavy Cav. to (86,10)
  const o1 = apply(s, { type: 'setPath', armies: [hero], to: { x: 86, y: 11 } }, w).state;
  const o2 = apply(o1, { type: 'setPath', armies: [cav], to: { x: 86, y: 10 } }, w).state;
  const r = apply(o2, { type: 'moveAll', armies: [] }, w);
  test('every own record with orders runs them once, each group selected first (with its start tile)', () => {
    const sel = r.events.filter(e => e.type === 'moveAllGroup');
    expect(sel).toHaveLength(2);
    for (const e of sel) expect(e).toMatchObject({ from: { x: 86, y: 8 } });
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([86, 11]);
    expect([r.state.armies[cav]!.x, r.state.armies[cav]!.y]).toEqual([86, 10]);
    expect(r.state.armies[hero]!.orders).toBe(0);
    expect(r.state.armies[hero]!.visited && r.state.armies[cav]!.visited).toBe(true);
  });
  test('a stack that stops short gets the turn\'s skip bit (FUN_100562e0)', () => {
    const far = apply(s, { type: 'setPath', armies: [hero], to: { x: 86, y: 30 } }, w).state;
    const m = apply(far, { type: 'moveAll', armies: [] }, w);
    expect(m.events.some(e => e.type === 'stoppedShort')).toBe(true);
    expect(m.state.armies[hero]!.fortify & 0x40).toBe(0x40);
  });
  test('the selected stack runs first, without the visited mark', () => {
    const m = apply(o1, { type: 'moveAll', armies: [hero] }, w);
    expect(m.events[0]).toMatchObject({ type: 'moved', armies: [hero] });
    expect([m.state.armies[hero]!.x, m.state.armies[hero]!.y]).toEqual([86, 11]);
  });
});

test('a traced path stops at 198 steps (PATH_TRACE_MAX)', () => {
  const { w, s, hero } = heroAt(0, 0, 99);
  const path = computePath(s, w, [hero], { x: 111, y: 155 });
  expect(path).not.toBeNull();
  expect(path!.length).toBe(198);
  expect(path!.at(-1)).not.toEqual({ x: 111, y: 155 });
});
