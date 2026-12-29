// The engine side of the Reports, History, Diplomacy and Offer of Peace screens.
import { describe, expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { apply } from '../../src/engine/commands';
import { armyCounts, cityCounts, report, winningScores, winningValues } from '../../src/engine/reports';
import { convergeDiplomacy, diplomacyRatings, effectiveState, proposedState } from '../../src/engine/diplomacy';
import { noteTriumph, triumphCount } from '../../src/engine/triumphs';
import { offerPeace, roundEndVictory } from '../../src/engine/endgame';
import { playerIncome, playerUpkeep, processStartOfTurn } from '../../src/engine/turnstart';
import { historySnapshot } from '../../src/engine/history';
import { compass, questLines } from '../../src/ui/game/questwin';
import type { GameEvent } from '../../src/engine/commands';

const clone = () => { const { w, s } = turn1(); return { w, s: structuredClone(s) }; };

describe('reports', () => {
  test('counts units and cities; the gold scale is made even', () => {
    const { w, s } = clone();
    expect(cityCounts(s)[0]).toBe(1);
    expect(armyCounts(s)[0]).toBeGreaterThan(0);
    s.players[0]!.gold = 235; for (let p = 1; p < 8; p++) s.players[p]!.gold = 10;
    expect(report(s, w, 2)).toMatchObject({ max: 236, own: 235 });
  });
  test('winning: (gold + 5 income + upkeep + defence x income) / 30, rank by score', () => {
    const { w, s } = clone();
    const c = s.cities.find((c, i) => i < s.cityCount && c.owner === 0)!;
    const want = Math.trunc((Math.min(s.players[0]!.gold, 10000) + 5 * playerIncome(s, 0) + playerUpkeep(s, 0) + c.defence * c.income) / 30);
    expect(winningScores(s)[0]).toBe(want);
    expect(winningValues(s)[0]).toBe(Math.trunc(want / 5));
    s.players[0]!.gold = 30000;
    expect(report(s, w, 4)).toMatchObject({ max: 100, rank: 0 });
  });
  test('the round record keeps the winning values', () => {
    const { w, s } = clone();
    s.turn = 2;
    historySnapshot(s, w);
    expect(s.history!.at(-1)!.scores).toEqual(winningValues(s));
  });
  test('the production report lists what the human turn start made', () => {
    const { w, s } = clone();
    const ci = s.cities.findIndex((c, i) => i < s.cityCount && c.owner === 0);
    const c = s.cities[ci]!;
    c.production = c.slots[0]!; c.progress = 1;
    processStartOfTurn(s, w, 0);
    expect(s.produced).toEqual([{ kind: 2, type: c.slots[0], from: ci, to: ci }]);
  });
});

describe('diplomacy', () => {
  const withDiplomacy = () => {
    const { w, s } = clone();
    s.options.diplomacy = true;
    s.diplomacy.fill(0);
    return { w, s };
  };
  test('a proposal changes nothing until a turn starts; war takes effect both ways', () => {
    const { w, s } = withDiplomacy();
    const t = apply(s, { type: 'propose', side: 1, state: 2 }, w).state;
    expect([proposedState(t, 0, 1), effectiveState(t, 0, 1)]).toEqual([2, 0]);
    const ev: GameEvent[] = [];
    convergeDiplomacy(t, 0, ev);
    expect([effectiveState(t, 0, 1), effectiveState(t, 1, 0)]).toEqual([2, 2]);
    expect(proposedState(t, 1, 0)).toBe(2);
    expect(t.historyLines![0]!.e).toContainEqual({ kind: 9, a: 0, b: 1, text: '' });
    expect(ev).toEqual([]);            // the message is a computer turn's only
  });
  test('peace needs both sides', () => {
    const { s } = withDiplomacy();
    s.diplomacy[1] = s.diplomacy[8] = (2 << 2) | 2;
    s.diplomacy[1] = 2;                // side 0 proposes peace
    convergeDiplomacy(s, 0);
    expect(effectiveState(s, 0, 1)).toBe(2);
    s.diplomacy[8] = 2;                // side 1 does too
    s.options.hiddenMap = false;
    const ev: GameEvent[] = [];
    convergeDiplomacy(s, 1, ev);
    expect([effectiveState(s, 0, 1), effectiveState(s, 1, 0)]).toEqual([0, 0]);
    expect(ev).toEqual([{ type: 'diplomacy', player: 1, other: 0, war: false }]);
  });
  test('proposing needs the option and a living side', () => {
    const { w, s } = clone();
    s.options.diplomacy = false;
    expect(() => apply(s, { type: 'propose', side: 1, state: 0 }, w)).toThrow();
  });
  test('ratings: least notorious first, the titles spread over the living sides', () => {
    const { s } = clone();
    s.players.forEach((p, i) => { p.notoriety = 80 - i; p.alive = i < 4; });
    expect(diplomacyRatings(s)).toEqual([{ side: 3, title: 0 }, { side: 2, title: 1 }, { side: 1, title: 5 }, { side: 0, title: 7 }]);
  });
});

describe('triumphs', () => {
  test('a kill is the loser\'s loss and the killer\'s triumph; neutrals keep none', () => {
    const { s } = clone();
    noteTriumph(s, 1, 0, 2);
    noteTriumph(s, 0, 15, 0);
    noteTriumph(s, 15, 0, 0);
    expect([triumphCount(s, 0, 1, 2), triumphCount(s, 1, 1, 2), triumphCount(s, 0, 0, 0)]).toEqual([1, 1, 1]);
    expect(s.triumphs!.reduce((a, b) => a + b, 0)).toBe(3);
  });
});

describe('victory and the Offer of Peace', () => {
  test('the offer is made once; accepting wins', () => {
    const { w, s } = clone();
    s.dominance = true;
    const ev: GameEvent[] = [];
    expect(offerPeace(s, ev)).toBe(true);
    expect(s.decision).toEqual({ kind: 'peace' });
    const yes = apply(s, { type: 'answerPeace', accept: true }, w);
    expect([yes.state.over, yes.state.winner]).toEqual(['won', 0]);
    expect(yes.state.players.filter(p => p.alive)).toHaveLength(1);
    expect(yes.events).toEqual([{ type: 'gameWon', player: 0 }]);
    const no = apply(s, { type: 'answerPeace', accept: false }, w);
    expect([no.state.over, no.state.decision]).toEqual([null, null]);
    expect(offerPeace(no.state, [])).toBe(false);
  });
  test('a lone human wins only with more than half the cities', () => {
    const { s } = clone();
    for (let p = 1; p < 8; p++) s.players[p]!.alive = false;
    roundEndVictory(s, []);
    expect(s.over).toBeNull();
    for (let i = 0; i < s.cityCount; i++) s.cities[i]!.owner = 0;
    roundEndVictory(s, []);
    expect(s.over).toBe('won');
  });
});

describe('quest report', () => {
  test('compass', () => {
    expect([compass(5, 5, 5, 1), compass(5, 5, 9, 1), compass(5, 5, 9, 5), compass(5, 5, 1, 9)]).toEqual([0, 1, 2, 5]);
  });
  test('a gold quest reads out its sum', () => {
    const { s } = clone();
    const hero = s.armies.findIndex(a => a.owner === 0 && a.types.includes(0x1c));
    s.quests = Array.from({ length: 8 }, () => ({ active: 1, type: 6, hero, target: 0, need: 900, have: 40 }));
    const lines = questLines(s, ['', ...Array(300).fill('%d gold')], () => '')!;
    expect(lines[0]).toBe(`${s.armies[hero]!.name}'s Quest`);
    expect([lines[2], lines[6]]).toEqual(['900 gold', '40 gold']);
  });
});
