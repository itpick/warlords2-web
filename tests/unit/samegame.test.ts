// The same-seed fixes (warlords2-decompile docs/2026-10-09-same-seed-ai.md, tests/host/t_samegame.c):
// the replica's Random() stream against the original's own log of an Erythea game
// (tests/fixtures/orig-erythea-715183689-dice.txt), and each fix that brought them together.
import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { erythea, turn1, addRecord } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply, type GameEvent } from '../../src/engine/commands';
import { dice, diceTrace, random } from '../../src/engine/rng';
import { removeArmy } from '../../src/engine/armies';
import { giveUid, recsAtDesc, unitTableSync, unitsInDesc } from '../../src/engine/unitTable';
import { aiStackAt, syncAIOrders } from '../../src/engine/ai';
import { aiGarrisonCity } from '../../src/engine/aiExpand';
import { aiHeroAlone } from '../../src/engine/aiHeroes';
import { aiNeighbourEnsure } from '../../src/engine/aiNb';
import { encodeSave, decodeSave } from '../../src/engine/save';
import { MUSIC_STATE, engineMusic, helmetComment } from '../../src/engine/music';
import { beginHumanTurn } from '../../src/engine/turn';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';

const SEED = 715183689;

type Call = { who: string; sides: number; add: number };
function originalLog(): Call[] {
  return readFileSync('tests/fixtures/orig-erythea-715183689-dice.txt', 'utf8').split('\n')
    .filter(l => l && !l.startsWith('#'))
    .map(l => { const [, who, sides, add] = l.split(' '); return { who: who!, sides: +sides!, add: +add! }; });
}

/** The replica's dice (one entry per Random() call) of the original's run: the turn-1 hero hired,
 *  then End Turn every turn (an offer declined), `turns` times; and the call count at each human
 *  turn start. */
function replicaRun(turns: number): { calls: Call[]; starts: number[] } {
  const calls: Call[] = [];
  diceTrace.log = (n, sides, add) => { for (let i = 0; i < n; i++) calls.push({ who: '', sides, add }); };
  try {
    const { w, setup } = erythea();
    let s = apply(newGame(w, setup, SEED).state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state;
    const starts = [s.rngCalls];
    for (let t = 0; t < turns; t++) {
      s = apply(s, { type: 'endTurn' }, w).state;
      if (s.pending) s = apply(s, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
      starts.push(s.rngCalls);
    }
    return { calls, starts };
  } finally {
    diceTrace.log = null;
  }
}

describe('the same seed as the original (Erythea, seed 715183689)', () => {
  test('every Random() call agrees through round 4 and the start of round 5: the turn starts at the original\'s counts', () => {
    const orig = originalLog();
    const { calls, starts } = replicaRun(5);
    let k = 0;
    while (k < orig.length && k < calls.length && orig[k]!.sides === calls[k]!.sides && orig[k]!.add === calls[k]!.add) k++;
    // the original's turn-1..4 counts (the decompile's same-seed doc: 1214, 1548, 2056, 2740)
    expect(starts.slice(0, 4)).toEqual([1214, 1548, 2056, 2740]);
    // a ratchet: the first difference is call 3248, round 5, where the original's uncleared unit
    // table (fix 8, an emulator artefact, not ported) keeps side 4's unit 90 home
    expect(k).toBeGreaterThanOrEqual(3248);
  });

  test('the first 25 calls: the helmet, then the 24 personality dice, sides 7..0 (FUN_10020640: Knight 1d4 x3, the human as a Warlord 1d10 1d8 1d6)', () => {
    const orig = originalLog().slice(0, 25);
    expect(orig[0]).toMatchObject({ sides: 30, add: 10 });
    expect(orig.slice(1, 22).every(c => c.sides === 4 && c.who.startsWith('FUN_10020640'))).toBe(true);
    expect(orig.slice(22).map(c => c.sides)).toEqual([10, 8, 6]);
    const { calls } = replicaRun(0);
    expect(calls.slice(0, 25).map(c => [c.sides, c.add])).toEqual(orig.map(c => [c.sides, c.add]));
    // the dice land in the blocks (t_samegame.c new_game_builds_every_computer_block_first)
    const { w, setup } = erythea();
    const s = newGame(w, setup, SEED).state;
    const r = { rng: SEED, rngCalls: 0 };
    dice(r, 1, 30, 10);
    for (let p = 7; p >= 1; p--) {
      const [a, d, b] = [dice(r, 1, 4, 0), dice(r, 1, 4, 0), dice(r, 1, 4, 0)];
      expect([s.ai[p]!.biasA, s.ai[p]!.biasD, s.ai[p]!.biasB, s.ai[p]!.inited]).toEqual([a, d, b, true]);
    }
    expect([s.ai[0]!.biasA, s.ai[0]!.biasB, s.ai[0]!.biasC]).toEqual([dice(r, 1, 10, 0), dice(r, 1, 8, 0), dice(r, 1, 6, 0)]);
  });
});

describe('fix 1: a shipped scenario\'s overview is its PICT 10001 (FUN_1002869c), no roll', () => {
  test('newGame rolls no hill pool on Erythea; the stream after the helmet is the computer blocks\'', () => {
    const { w, setup } = erythea();
    expect(w.overview).toBeDefined();
    const s = newGame(w, setup, SEED, { voice: false, from: 'begin' }).state;
    expect(s.hillPool).toEqual([]);
    const r = { rng: SEED, rngCalls: 0 };
    expect(s.ai[7]!.biasA).toBe(dice(r, 1, 4, 0));
  });
});

describe('fix 3: the music and the helmet roll in the game (FUN_10065d24\'s phases)', () => {
  test('a human turn start: the helmet first, then the offer, then the turn tune only without an offer', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    t.turn = 7; t.music = { state: MUSIC_STATE.aiTurn, tune: 1002 };
    t.players[0]!.gold = 500;                                // 100..2800, and no offer can be paid for (>= 1001)
    const order: string[] = [];
    diceTrace.log = (_n, sides, add) => order.push(`${sides},${add}`);
    const ev: GameEvent[] = [];
    try { beginHumanTurn(t, w, 0, ev); } finally { diceTrace.log = null; }
    // the original's turn 7 (calls 7326-7328): FUN_10092c5c's Dice(1,5,0), FUN_10032a24's cost,
    // FUN_10092484(1)'s Dice(1,8,-1)
    // (a hero alive, gold in range: one in five a vmess line, Dice(1,4,-1) and the blink counter)
    expect(order[0]).toBe('5,0');
    expect(order.slice(-2)).toEqual(['600,1000', '8,-1']);
    expect(order.length === 3 || order.join() === ['5,0', '4,-1', '30,10', '600,1000', '8,-1'].join()).toBe(true);
    expect(t.music!.state).toBe(MUSIC_STATE.turn);
    expect(ev.filter(e => e.type !== 'voice').map(e => e.type)).toEqual(['turnBegins', 'music']);
  });
  test('with an offer the hero tune plays and the turn tune is not rolled; turn 1 says nothing', () => {
    const { w, setup } = erythea();
    const order: number[] = [];
    diceTrace.log = (_n, sides) => order.push(sides);
    let g;
    try { g = newGame(w, setup, SEED); } finally { diceTrace.log = null; }
    expect(order.slice(-1)).toEqual([8]);                    // the hero's name (FUN_1003302c), nothing after it
    expect(g.events.filter(e => e.type === 'music')).toEqual([{ type: 'music', state: MUSIC_STATE.hero, tune: 1011 }]);
    expect(g.events.some(e => e.type === 'voice')).toBe(false);
  });
  test('the computer turns\' tune rolls once per run of computer turns (Dice(1,5,-1)); the same state rolls nothing', () => {
    const { s } = turn1();
    const t = structuredClone(s), ev: GameEvent[] = [];
    const calls = t.rngCalls;
    engineMusic(t, MUSIC_STATE.aiTurn, ev);
    engineMusic(t, MUSIC_STATE.aiTurn, ev);
    expect(t.rngCalls - calls).toBe(1);
    expect(ev).toHaveLength(1);
    expect([1002, 1003, 1005, 1007, 1013]).toContain(t.music!.tune);
  });
  test('the helmet\'s levels: a side that drops below its level hears a losing line, rolled, then the blink counter', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.turn = 3; t.voiceLevel = [5, 0, 0, 0, 0, 0, 0, 0];
    const calls = t.rngCalls, ev: GameEvent[] = [];
    helmetComment(t, 0, ev);
    expect(t.rngCalls - calls).toBe(2);                      // Dice(1,1,-1), then HelmetVoice's Dice(1,30,10)
    expect(ev).toEqual([{ type: 'voice', player: 0, snd: 1015 }]);   // vlose05
    expect([t.voiceLevel[0], t.voiceMood![0]]).toEqual([0, 2]);
    const off = structuredClone(s); off.turn = 3; off.voiceLevel = [5, 0, 0, 0, 0, 0, 0, 0]; off.voice = false;
    helmetComment(off, 0, []);
    expect(off.rngCalls).toBe(s.rngCalls);
  });
});

describe('fix 4: the unit table (FUN_10021434 the lowest free index; the computer walks it from the top)', () => {
  test('a new unit takes the lowest free index, a dead one frees its own (t_samegame.c a_new_unit_takes_the_lowest_free_table_index)', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    t.armies = [];
    const a = addRecord(t, w, 1, 10, 10, [3]), b = addRecord(t, w, 1, 10, 10, [4, 5]), c = addRecord(t, w, 2, 20, 20, [6]);
    unitTableSync(t);
    expect([t.armies[a]!.uid[0], t.armies[b]!.uid[0], t.armies[b]!.uid[1], t.armies[c]!.uid[0]]).toEqual([0, 1, 2, 3]);
    removeArmy(t, w, a);
    const d = addRecord(t, w, 2, 30, 30, [7]);
    giveUid(t, t.armies[d]!, 0);
    expect(t.armies.map(r => r.uid.filter(u => u >= 0))).toEqual([[1, 2], [3], [0]]);
  });
  test('Erythea\'s starting units take the original\'s indices: side 4\'s type 26 is 43, the turn-1 heroes 80..84', () => {
    const { w, setup } = erythea();
    let s = apply(newGame(w, setup, SEED).state, { type: 'answerHero', hire: true, name: 'X', female: false }, w).state;
    expect(s.armies.find(a => a.owner === 4 && a.types[0] === 26)!.uid[0]).toBe(43);
    expect(s.armies.find(a => a.owner === 0 && a.types[0] === 0x1c)!.uid[0]).toBe(80);
    s = apply(s, { type: 'endTurn' }, w).state;
    expect(s.armies.find(a => a.owner === 4 && a.types[0] === 0x1c)!.uid[0]).toBe(84);   // the doc's round-2 hero
  });
  test('a tile\'s units are walked from the highest index down (t_samegame.c the_computer_walks_a_tiles_units_from_the_last_index_down)', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    for (const a of t.armies) if (a.x === 50 && a.y === 50) a.x = 0;
    const r0 = addRecord(t, w, 4, 50, 50, [12, 26]), r1 = addRecord(t, w, 4, 50, 50, [0x1c]);
    t.armies[r0]!.uid = [88, 43, -1, -1]; t.armies[r1]!.uid = [84, -1, -1, -1];
    syncAIOrders(t);
    expect(unitsInDesc(t, 4, 50, 50, 50, 50)).toEqual([{ rec: r0, slot: 0 }, { rec: r1, slot: 0 }, { rec: r0, slot: 1 }]);
    expect(recsAtDesc(t, 4, 50, 50)).toEqual([r0, r1]);
    // AIStackAt (FUN_1001ee88) gathers in that order, not by record
    t.armies[r0]!.uid = [7, 43, -1, -1];
    expect(aiStackAt(t, 4, 50, 50, 0, 0, 0).recs).toEqual([r1, r0]);
  });
  test('saves keep the indices; a save from before them takes them in record and slot order', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === 0x1c);
    t.armies[hero]!.uid = [500, -1, -1, -1];
    expect(decodeSave(encodeSave(t), w).armies[hero]!.uid).toEqual([500, -1, -1, -1]);
    const doc = JSON.parse(encodeSave(t)) as { v: number; state: GameState };
    for (const a of doc.state.armies) delete (a as Partial<typeof a>).uid;
    const old = decodeSave(JSON.stringify(doc), w);
    let next = 0;
    for (const a of old.armies) for (let k = 0; k < 4; k++) if (a.types[k] !== 0xff) expect(a.uid[k]).toBe(next++);
  });
});

describe('fix 5: one unit per record (the original\'s units are separate)', () => {
  test('a garrison placement leaves every unit in a record of its own, with its index (t_samegame.c ai_regroup_keeps_one_unit_per_record)', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const ci = t.cities.findIndex(c => c.owner === 4 && c.sType < 2);
    const c = t.cities[ci]!;
    for (const a of t.armies) if (a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1) a.x = 0;
    const rec = addRecord(t, w, 4, c.x, c.y, [12, 26, 0x1c]);
    unitTableSync(t);
    const uids = t.armies[rec]!.uid.slice(0, 3);
    syncAIOrders(t);
    aiGarrisonCity(t, w, 4, ci, true, []);
    const mine = t.armies.filter(a => a.owner === 4 && a.x >= c.x && a.x <= c.x + 1 && a.y >= c.y && a.y <= c.y + 1);
    expect(mine).toHaveLength(3);
    expect(mine.every(a => a.types.filter(u => u !== 0xff).length === 1)).toBe(true);
    expect(mine.map(a => a.uid[0]).sort()).toEqual([...uids].sort());
    expect(mine.find(a => a.types[0] === 0x1c)!.uid[0]).toBe(uids[2]);
  });
});

test('fix 5: a hero sent alone leaves the units its record packs (FUN_10015554 moves the hero, FUN_100161fc fights it alone)', () => {
  const { w, s } = turn1();
  const t = structuredClone(s);
  const rec = addRecord(t, w, 4, 60, 60, [0x1c, 12, 26]);
  unitTableSync(t);
  syncAIOrders(t);
  const hero = t.armies[rec]!, uids = hero.uid.slice(0, 3);
  aiHeroAlone(t, w, 4, rec);
  expect(t.armies[rec]!.types).toEqual([0x1c, 0xff, 0xff, 0xff]);
  expect(t.armies[rec]!.uid[0]).toBe(uids[0]);
  const rest = t.armies[t.armies.length - 1]!;
  expect([rest.x, rest.y, rest.types.slice(0, 2), rest.uid.slice(0, 2)]).toEqual([60, 60, [12, 26], uids.slice(1)]);
  expect(aiStackAt(t, 4, 60, 60, 0, 0, 12).recs).toContain(rec);
});

describe('fix 6: the city neighbour table is the scenario\'s \'AI  \' 10000 (FUN_1001db60)', () => {
  test('every shipped scenario carries one; Ensure copies it (t_samegame.c the_city_neighbour_table_is_the_scenarios)', () => {
    const { w, s } = turn1();
    const res = new Uint8Array(1200);
    for (let ci = 0; ci < 100; ci++) for (let i = 0; i < 6; i++) { res[ci * 6 + i] = (ci + i + 1) % 100; res[600 + ci * 6 + i] = 10 + i; }
    const t = structuredClone(s);
    aiNeighbourEnsure(t, { ...w, aiNb: res } as World);
    expect(t.nbValid).toBe(true);
    expect(t.nbIdx[0]).toBe(1);
    expect(t.nbIdx[36 * 6 + 5]).toBe(42);
    expect(t.nbDist[36 * 6 + 5]).toBe(15);
    expect(t.nbIdx[120 * 6]).toBe(0xff);                       // past the table's 100 cities
    const real = structuredClone(s);
    const calls = real.rngCalls;
    aiNeighbourEnsure(real, w);
    expect(w.aiNb).toHaveLength(1200);
    expect(real.nbIdx.slice(0, 600)).toEqual(Array.from(w.aiNb!.slice(0, 600)));
    expect(real.rngCalls).toBe(calls);
  });
});

test('random() and dice() agree with the log\'s first call: the launch seed\'s helmet die', () => {
  const r = { rng: SEED, rngCalls: 0 };
  const v = dice(r, 1, 30, 10);
  const r2 = { rng: SEED, rngCalls: 0 };
  expect(Math.trunc((Math.abs(random(r2)) / 32767) * 30 + 1) + 10).toBe(v);
});
