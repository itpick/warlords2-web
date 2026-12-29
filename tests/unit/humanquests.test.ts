// A human's quests (PPC FUN_1004b11c(0) from View 4110's Quest, FUN_1004e384's notices and
// reward, View 4200's lines).
import { describe, expect, test } from 'vitest';
import { turn1, addRecord, cityNamed } from '../util/game';
import { apply, type GameEvent } from '../../src/engine/commands';
import { createHero } from '../../src/engine/heroes';
import { syncAIOrders } from '../../src/engine/ai';
import { removeArmy } from '../../src/engine/armies';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { templeUnder } from '../../src/engine/search';
import {
  QUEST_FIND_ITEM, QUEST_KILL_TYPE, QUEST_OCCUPY, QUEST_RAZE, QUEST_SLAUGHTER, QUEST_SLAY_HERO, QUEST_STEAL_GOLD,
  questCheck, questGenerate, questItemPos, questOffered, questRec, questTrackBegin, questTrackEnd, questTrackMoved,
  type QuestRec,
} from '../../src/engine/quests';
import { questDirection } from '../../src/ui/game/questwin';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

/** Turn 1 with Quests on and the current (human) side's hero at (x, y) with 20 MP. */
function withHero(x: number, y: number): { w: World; t: GameState; me: number; hero: number } {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.options.quests = true;
  t.options.razing = 'always';
  const me = t.current;
  const hero = createHero(t, w, me, 'Quester', false, x, y);
  t.armies[hero]!.mp = 20;
  syncAIOrders(t);
  return { w, t, me, hero };
}
const atTemple = () => {
  const { s } = turn1();
  const si = s.cities.findIndex(c => c.sType === 2);
  return { ...withHero(s.cities[si]!.x, s.cities[si]!.y), si };
};
const setQuest = (t: GameState, p: number, q: Partial<QuestRec>) => {
  t.quests = Array.from({ length: 8 }, () => ({ active: 0, type: 0, hero: -1, target: 0, need: 0, have: 0 }));
  Object.assign(t.quests[p]!, { active: 1, ...q });
};
describe('the Quest button (FUN_1004b11c(0))', () => {
  test('a quest for the stack\'s hero, one a side, only with Quests on', () => {
    const f = atTemple();
    expect(templeUnder(f.t, f.w, [f.hero])).toBeGreaterThanOrEqual(0);
    expect(questOffered(f.t, [f.hero])).toBe(true);
    const r = apply(f.t, { type: 'takeQuest', armies: [f.hero] }, f.w);
    const q = questRec(r.state, f.me);
    expect(q.active).toBe(1);
    expect(q.hero).toBe(f.hero);
    expect(questOffered(r.state, [f.hero])).toBe(false);
    // a second take changes nothing (no dice either)
    const again = apply(r.state, { type: 'takeQuest', armies: [f.hero] }, f.w);
    expect(again.state.quests).toEqual(r.state.quests);
    expect(again.state.rng).toEqual(r.state.rng);
    f.t.options.quests = false;
    expect(questOffered(f.t, [f.hero])).toBe(false);
  });

  test('not away from a temple, and not without a hero', () => {
    const f = withHero(95, 13);
    expect(questRec(apply(f.t, { type: 'takeQuest', armies: [f.hero] }, f.w).state, f.me).active).toBe(0);
    const g = atTemple();
    const plain = addRecord(g.t, g.w, g.me, g.t.armies[g.hero]!.x, g.t.armies[g.hero]!.y, [2], [3]);
    expect(questOffered(g.t, [plain])).toBe(false);
  });

  test('every type can be rolled, each with a target it can reach', () => {
    const base = atTemple();
    const enemy = createHero(base.t, base.w, (base.me + 1) % 8, 'Foe', false, 20, 20);
    for (let k = 0; k < 14; k++) addRecord(base.t, base.w, (base.me + 1) % 8, 30 + k, 30, [2], [3]);
    syncAIOrders(base.t);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 400 && seen.size < 7; seed++) {
      const t = structuredClone(base.t);
      // a different point of the dice stream each time
      for (let k = 0; k < seed; k++) questGenerate(t, base.w, base.me, base.hero);
      const q = questRec(t, base.me);
      seen.add(q.type);
      expect(q.hero).toBe(base.hero);
      if (q.type === QUEST_SLAY_HERO) expect(t.armies[q.target]!.types).toContain(0x1c);
      if (q.type === QUEST_SLAY_HERO) expect(t.armies[q.target]!.owner).not.toBe(base.me);
      if (q.type === QUEST_FIND_ITEM) expect(questItemPos(t, q.target)).not.toBeNull();
      if (q.type === QUEST_KILL_TYPE) expect(t.armies.some(a => a.owner !== base.me && a.types.includes(q.target))).toBe(true);
      if (q.type === QUEST_SLAUGHTER) expect(q.need).toBeGreaterThanOrEqual(11);
      if (q.type === QUEST_OCCUPY || q.type === QUEST_RAZE) expect(t.cities[q.target]!.owner).not.toBe(base.me);
      if (q.type === QUEST_STEAL_GOLD) expect(q.need).toBeGreaterThanOrEqual(503);
      expect(t.historyLines).toBeDefined();
    }
    expect(enemy).toBeGreaterThan(0);
    expect([...seen].sort()).toContain(QUEST_OCCUPY);
    expect(seen.size).toBeGreaterThanOrEqual(5);
  });

  test('the quest is saved and loaded', () => {
    const f = atTemple();
    const r = apply(f.t, { type: 'takeQuest', armies: [f.hero] }, f.w);
    expect(questRec(decodeSave(encodeSave(r.state), f.w), f.me)).toEqual(questRec(r.state, f.me));
  });

  test('a slay-hero target follows its hero through a regroup', () => {
    const f = withHero(95, 13);
    const foe = createHero(f.t, f.w, (f.me + 1) % 8, 'Foe', false, 20, 20);
    setQuest(f.t, f.me, { type: QUEST_SLAY_HERO, hero: f.hero, target: foe });
    const from = f.t.armies[foe]!;
    questTrackBegin(f.t);
    const to = structuredClone(from);
    f.t.armies.push(to);
    questTrackMoved(from, to);
    removeArmy(f.t, f.w, foe);
    questTrackEnd(f.t);
    expect(f.t.armies[questRec(f.t, f.me).target]).toBe(to);
  });
});

describe('a human quest\'s checks and notices (FUN_1004e384)', () => {
  test('turn start: a lost cause sends the two Alas! lines and ends the quest', () => {
    const f = withHero(95, 13);
    const ci = cityNamed(f.t, 'Marspray');
    setQuest(f.t, f.me, { type: QUEST_OCCUPY, hero: f.hero, target: ci });
    f.t.cities[ci]!.owner = f.me;
    const ev: GameEvent[] = [];
    questCheck(f.t, f.w, f.me, -1, 0, ev);
    expect(ev).toEqual([{ type: 'questFailed', player: f.me, lines: [299, 300] }]);
    expect(questRec(f.t, f.me).active).toBe(0);
  });

  test('a dead hero: DAT 279, 280', () => {
    const f = withHero(95, 13);
    setQuest(f.t, f.me, { type: QUEST_STEAL_GOLD, hero: f.hero, need: 900 });
    removeArmy(f.t, f.w, f.hero);
    const ev: GameEvent[] = [];
    questCheck(f.t, f.w, f.me, -1, 0, ev);
    expect(ev).toEqual([{ type: 'questFailed', player: f.me, lines: [279, 280] }]);
  });

  test('the next turn\'s check comes after the banner', () => {
    const f = withHero(95, 13);
    setQuest(f.t, f.me, { type: QUEST_STEAL_GOLD, hero: f.hero, need: 900 });
    removeArmy(f.t, f.w, f.hero);
    const r = apply(f.t, { type: 'endTurn' }, f.w);
    const types = r.events.map(e => e.type);
    expect(types.indexOf('questFailed')).toBeGreaterThan(types.indexOf('turnBegins'));
  });

  test('a completed quest rewards the hero and names the reward', () => {
    const kinds = new Set<number>();
    for (let seed = 0; seed < 60; seed++) {
      const f = withHero(95, 13);
      // a different point of the dice stream each time
      for (let k = 0; k < seed; k++) { setQuest(f.t, f.me, { type: QUEST_STEAL_GOLD, hero: f.hero, need: 1 }); questCheck(f.t, f.w, f.me, 1, 1, [], true); }
      setQuest(f.t, f.me, { type: QUEST_STEAL_GOLD, hero: f.hero, need: 500 });
      const gold = f.t.players[f.me]!.gold, xp = f.t.armies[f.hero]!.xp[0]!;
      const ev: GameEvent[] = [];
      expect(questCheck(f.t, f.w, f.me, 1, 500, ev, true)).toBe(1);
      const e = ev[0]!;
      if (e.type !== 'questCompleted') throw new Error('no event');
      kinds.add(e.kind);
      expect(e.hero).toBe('Quester');
      expect(f.t.armies[f.hero]!.xp[0]).toBe(Math.min(60, xp + 10));
      if (e.kind === 2) expect(f.t.players[f.me]!.gold).toBe(Math.min(30000, gold + e.arg));
      if (e.kind === 3) expect(f.w.units[e.ally]).toBeDefined();
    }
    expect(kinds.size).toBeGreaterThan(1);
  });

  test('an item quest completes when the hero holds the item and the check runs', () => {
    const f = withHero(95, 13);
    const item = f.t.items.findIndex((it, i) => i > 7 && it.status === 2);
    Object.assign(f.t.items[item]!, { status: 3, carrier: f.hero });
    f.t.armies[f.hero]!.items[1] = item + 1;
    setQuest(f.t, f.me, { type: QUEST_FIND_ITEM, hero: f.hero, target: item });
    const r = apply(f.t, { type: 'checkItemQuest' }, f.w);
    expect(r.events.map(e => e.type)).toEqual(['questCompleted']);
    expect(questRec(r.state, f.me).active).toBe(0);
  });
});

/** Marspray (97,13), neutral with a weak garrison, and a strong stack with the hero next to it. */
function marsprayAttack(type: number, need = 0) {
  const f = withHero(96, 13);
  const ci = cityNamed(f.t, 'Marspray');
  const movers = [f.hero];
  for (let k = 0; k < 6; k++) { const r = addRecord(f.t, f.w, f.me, 96, 13, [2], [9]); f.t.armies[r]!.mp = 20; movers.push(r); }
  syncAIOrders(f.t);
  setQuest(f.t, f.me, { type, hero: f.hero, target: ci, need });
  const r = apply(f.t, { type: 'move', armies: movers, to: { x: f.t.cities[ci]!.x, y: f.t.cities[ci]!.y } }, f.w);
  return { ...f, ci, r };
}

describe('Occupy, Pillage, Sack and Raze with a quest (FUN_100472f4)', () => {
  test('Occupy completes an occupy quest before the city window', () => {
    const { r, w, me } = marsprayAttack(QUEST_OCCUPY);
    expect(r.state.decision).toMatchObject({ kind: 'victory', def: 0, questIn: true });
    const a = apply(r.state, { type: 'answerVictory', choice: 0 }, w);
    expect(a.events.map(e => e.type)).toEqual(['questCompleted', 'occupy']);
    expect(questRec(a.state, me).active).toBe(0);
  });

  test('a raze quest\'s city: Raze is the default and completes it; Occupy fails it', () => {
    const { r, w } = marsprayAttack(QUEST_RAZE);
    expect(r.state.decision).toMatchObject({ def: 3 });
    expect(apply(r.state, { type: 'answerVictory', choice: 3 }, w).events.map(e => e.type)).toEqual(['razed', 'questCompleted']);
    const o = apply(r.state, { type: 'answerVictory', choice: 0 }, w);
    expect(o.events[0]).toMatchObject({ type: 'questFailed', lines: [285, 286] });
  });

  test('a gold quest: Sack or Pillage is the default, and its gold counts', () => {
    const { r, w, me } = marsprayAttack(QUEST_STEAL_GOLD, 30000);
    const d = r.state.decision!;
    if (d.kind !== 'victory') throw new Error('no victory');
    expect(d.def).toBe(d.enabled[2] ? 2 : d.enabled[1] ? 1 : 0);
    const a = apply(r.state, { type: 'answerVictory', choice: d.def }, w);
    const report = a.events.find(e => e.type === 'pillageReport');
    if (report?.type === 'pillageReport') expect(questRec(a.state, me).have).toBe(report.gold);
  });
});

test('the eight directions (FUN_1002c970)', () => {
  const o = { x: 5, y: 5 };
  expect([[5, 4], [6, 4], [6, 5], [6, 6], [5, 6], [4, 6], [4, 5], [4, 4], [5, 5]].map(([x, y]) => questDirection(o, { x: x!, y: y! })))
    .toEqual(['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest', 'north']);
});
