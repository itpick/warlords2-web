import { describe, expect, test } from 'vitest';
import { MYRE, addRecord, cityNamed, heroAt } from '../util/game';
import { testAssets } from '../util/harness';
import { loadWorld } from '../../src/data/world';
import { scnMaxBonus, scnTutorial } from '../../src/data/scenario';
import { battleRounds, battleValues, gatherBattle, heroItemBonus, terrainClass, type Battle } from '../../src/engine/battle';
import { dice } from '../../src/engine/rng';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';

const SCOUTS = 11, LIGHT_INF = 2, GIANTS = 0, PEGASI = 8, CATAPULTS = 10, ELEPHANTS = 18;
const nib = (s: GameState, x: number, y: number, owner: number) => { const o = y * 112 + x; s.tileFlags[o] = (s.tileFlags[o]! & 0xf0) | owner; };
/** The Sirians' hero next to Myre (88,16), attacking its tile (88,15) — the original's turn-3 battle. */
const myre = () => { const r = heroAt(88, 16, 10); return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') }; };

describe('scenario values', () => {
  test('the side-bonus cap is 5 in every scenario; only Tutoria is a tutorial', () => {
    const a = testAssets();
    for (const sc of a.scenarios) {
      const w = loadWorld(a, sc.file);
      expect(scnMaxBonus(w.scenario.scn)).toBe(5);
      expect(scnTutorial(w.scenario.scn)).toBe(sc.name === 'Tutoria');
    }
  });
});

describe('Myre, turn 3 (fight_turn3/battle shots): the hero against the neutral Scouts', () => {
  test('gather: the hero alone against Myre\'s one Scout; the city defends, the tile is neutral', () => {
    const { w, s, hero, to, ci } = myre();
    const b = gatherBattle(s, w, hero, to);
    expect(b.att.map(u => [u.rec, u.type, u.str])).toEqual([[hero, HERO, 5]]);
    expect(b.def.map(u => [u.type, u.str])).toEqual([[SCOUTS, 1]]);
    expect([b.city, b.anchor, b.terr, b.cls, b.tileOwner, b.defOwner]).toEqual([ci, MYRE, 10, 0, 0x0f, 0x0f]);
    expect(s.armies[b.firstDef]!.types[0]).toBe(SCOUTS);
  });
  test('values: hero 5 + leadership LEAD[5] 1 + his Standard 1 = 7; Scouts 1 + Myre defence 1 halved to 0 = 1', () => {
    const { w, s, hero, to } = myre();
    expect(heroItemBonus(s, hero)).toMatchObject({ battle: 0, command: 1 });
    const b = gatherBattle(s, w, hero, to);
    battleValues(s, w, b);
    expect([b.att[0]!.value, b.def[0]!.value]).toEqual([7, 1]);
  });
});

describe('values (FUN_100ac0cc)', () => {
  test('a side\'s city: defence 2 in full; the attacker\'s Catapults (special 1) cancel it', () => {
    const { w, s, hero, to, ci } = myre();
    s.cities[ci]!.owner = 1; s.cities[ci]!.defence = 2;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) nib(s, MYRE.x + dx!, MYRE.y + dy!, 1);
    s.armies.forEach(a => { if (a.types[0] === SCOUTS && a.x === MYRE.x && a.y === MYRE.y) a.owner = 1; });
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(3);                                 // Scouts 1 + site 2
    const cat = addRecord(s, w, 0, 88, 16, [CATAPULTS]);
    s.armies[hero]!.group = 1; s.armies[cat]!.group = 1;
    b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att.map(u => u.type).sort()).toEqual([CATAPULTS, HERO].sort());
    expect(b.def[0]!.value).toBe(1);                                 // site cancelled
  });
  test('the attacker\'s Elephants (penalty -1) lower the defender\'s bonus after the cap', () => {
    const { w, s, hero, to, ci } = myre();
    s.cities[ci]!.owner = 1; s.cities[ci]!.defence = 2;
    nib(s, to.x, to.y, 1);
    s.armies.forEach(a => { if (a.types[0] === SCOUTS && a.x === MYRE.x && a.y === MYRE.y) a.owner = 1; });
    const el = addRecord(s, w, 0, 88, 16, [ELEPHANTS]);
    s.armies[hero]!.group = 2; s.armies[el]!.group = 2;
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(1 + 2 - 1);
  });
  test('leadership and command items are capped at the scenario maximum (5)', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.strength[0] = 9;                                 // LEAD[9] = 3, + Standard 1 = 4
    s.items.push({ name: 'Horn of Ages', type: 2, value: 2, status: 3, carrier: hero, x: -1, y: -1 });
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(Math.min(15, 9 + 5));              // 3 + 1 + 2 = 6 capped at 5
  });
  test('a tower in the open: class 0 and site 1 for the defender', () => {
    const { w, s, hero } = heroAt(89, 11, 10);
    const tgt = { x: 90, y: 11 };
    addRecord(s, w, 1, tgt.x, tgt.y, [LIGHT_INF]);
    nib(s, tgt.x, tgt.y, 1);
    s.tileFlags[tgt.y * 112 + tgt.x]! |= 0x20;
    expect(terrainClass(s, w, tgt.x, tgt.y).cls).toBe(0);
    const b = gatherBattle(s, w, hero, tgt); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(2 + 1);
  });
  test('fight order: defenders on the tile owner\'s row, lower first, stable', () => {
    const { w, s, hero, to } = myre();
    addRecord(s, w, 0x0f, MYRE.x, MYRE.y, [GIANTS]);
    addRecord(s, w, 0x0f, MYRE.x + 1, MYRE.y, [LIGHT_INF]);
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def.map(u => u.type)).toEqual([SCOUTS, LIGHT_INF, GIANTS]);   // row 8: 0, 1, 8
  });
  test('a side with a hero sends its first flyer last on water, shore or mountains only', () => {
    const { w, s, hero, to } = myre();
    const peg = addRecord(s, w, 0, 88, 16, [PEGASI]);
    s.armies[hero]!.group = 3; s.armies[peg]!.group = 3;
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att.map(u => u.type)).toEqual([PEGASI, HERO]);          // 16 before 27 in a city
    b = gatherBattle(s, w, hero, to); b.terr = 3; battleValues(s, w, b);
    expect(b.att.map(u => u.type)).toEqual([HERO, PEGASI]);          // 16 + 80 on shore
  });
  test('embarked units fight at 4 only on a water or shore battle tile', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.status |= 0x10;
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(7);                                 // a city: full value
    b = gatherBattle(s, w, hero, to); b.terr = 2; battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(4);
  });
});

describe('rounds (FUN_1002d654)', () => {
  const duel = (av: number, dv: number): { s: GameState; w: ReturnType<typeof myre>['w']; b: Battle } => {
    const { w, s, hero, to } = myre();
    const b = gatherBattle(s, w, hero, to);
    b.att[0]!.value = av; b.def[0]!.value = dv;
    return { s, w, b };
  };
  test('the defender\'s die comes first; a unit dies at its second hit; the kill is recorded', () => {
    const { s, w, b } = duel(7, 1);
    const r = { rng: s.rng, rngCalls: 0 }, hits = { a: 0, d: 0 };
    while (hits.a < 2 && hits.d < 2) {
      const rd = dice(r, 1, 20, 0), ra = dice(r, 1, 20, 0);
      const df = 1 < rd, af = 7 < ra;
      if (df !== af) { if (df) hits.d++; else hits.a++; }
    }
    const calls = s.rngCalls;
    const won = battleRounds(s, w, b);
    expect(won).toBe(hits.d === 2);
    expect(s.rngCalls - calls).toBe(r.rngCalls);
    expect(b.kills).toEqual([{ side: won ? 0 : 1, type: won ? 11 : HERO }]);
  });
  test('an empty side: the attacker wins with no roll', () => {
    const { s, w, b } = duel(7, 1);
    b.def = [];
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(true);
    expect(s.rngCalls).toBe(calls);
  });
  test('past 10000 steps the roll is forced on the attacker: 10003 steps, 20006 Random() calls', () => {
    const { s, w, b } = duel(20, 20);                                 // neither ever fails a d20
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(false);
    expect(s.rngCalls - calls).toBe(20006);
  });
  test('Intense Combat rolls a d24', () => {
    const { s, w, b } = duel(20, 20);
    s.options.intenseCombat = true;
    const r = { rng: s.rng, rngCalls: 0 };
    let steps = 0, hitsA = 0, hitsD = 0;
    while (hitsA < 2 && hitsD < 2) {
      const rd = dice(r, 1, 24, 0), ra = dice(r, 1, 24, 0);
      const df = 20 < rd, af = 20 < ra;
      if (steps > 10000) { hitsA++; } else if (df !== af) { if (df) hitsD++; else hitsA++; }
      steps++;
    }
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(hitsD === 2);
    expect(s.rngCalls - calls).toBe(r.rngCalls);
  });
});
