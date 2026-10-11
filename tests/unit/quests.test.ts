// The computer's quests (PPC FUN_1004b11c(1), FUN_1004e384, FUN_1004dc94 / FUN_1004e0f4, the hero
// step's FUN_10015324, FUN_10012a8c after each computer battle, FUN_100651cc's turn-start check).
import { describe, expect, test } from 'vitest';
import { turn1, addRecord, cityNamed } from '../util/game';
import { apply } from '../../src/engine/commands';
import { newGame } from '../../src/engine/init';
import { PRESETS, type Level } from '../../src/engine/setup';
import { erythea } from '../util/game';
import { createHero } from '../../src/engine/heroes';
import { syncAIOrders } from '../../src/engine/ai';
import { removeArmy } from '../../src/engine/armies';
import { aiSearchSite } from '../../src/engine/aiRoam';
import { aiHeroQuestHook, aiQuestCityHook, aiQuestTempleOpen } from '../../src/engine/aiHeroes';
import { processStartOfTurn } from '../../src/engine/turnstart';
import { terrainAt } from '../../src/engine/terrain';
import {
  QUEST_OCCUPY, QUEST_RAZE, QUEST_SLAUGHTER, QUEST_STEAL_GOLD, questActive, questGenerateAI, questRec, type QuestRec,
} from '../../src/engine/quests';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import type { GameEvent } from '../../src/engine/commands';

const HERO = 0x1c;

/** Turn 1 with Quests on, side 1 to move, and a side-1 hero at (x, y) with 20 MP. */
function withHero(x: number, y: number): { w: World; t: GameState; hero: number } {
  const { w, s } = turn1();
  const t = structuredClone(s);
  t.options.quests = true;
  t.current = 1;
  const hero = createHero(t, w, 1, 'Quester', false, x, y);
  t.armies[hero]!.mp = 20;
  syncAIOrders(t);
  return { w, t, hero };
}
const setQuest = (t: GameState, p: number, q: Partial<QuestRec>) => {
  t.quests = Array.from({ length: 8 }, () => ({ active: 0, type: 0, hero: -1, target: 0, need: 0, have: 0 }));
  Object.assign(t.quests[p]!, { active: 1, ...q });
};

/** Marspray (97,13), neutral with a weak garrison, and a strong side-1 stack with the hero west
 *  of it at (95,13). */
function marsprayAttack(type: number, razing: 'always' | 'never' = 'always') {
  const f = withHero(95, 13);
  f.t.options.razing = razing;
  const ci = cityNamed(f.t, 'Marspray');
  for (let k = 0; k < 6; k++) { const r = addRecord(f.t, f.w, 1, 95, 13, [2], [9]); f.t.armies[r]!.mp = 20; }
  syncAIOrders(f.t);
  setQuest(f.t, 1, { type, hero: f.hero, target: ci });
  f.t.ai[1]!.inited = true;
  return { ...f, ci };
}

describe('a computer hero takes a quest at a temple (PPC FUN_10013a10 -> FUN_1004b11c(1))', () => {
  test('with Quests on and no quest held: the blessing, then a quest of the computer\'s kinds for that hero', () => {
    const { s } = turn1();
    const si = s.cities.findIndex(c => c.sType === 2);
    const f = withHero(s.cities[si]!.x, s.cities[si]!.y);
    expect(aiQuestTempleOpen(f.t, 1)).toBe(true);
    aiSearchSite(f.t, f.w, 1, f.hero, si, []);
    const q = questRec(f.t, 1);
    expect(q.active).toBe(1);
    expect(q.hero).toBe(f.hero);
    expect([QUEST_SLAUGHTER, QUEST_OCCUPY, QUEST_RAZE, QUEST_STEAL_GOLD]).toContain(q.type);
    expect(aiQuestTempleOpen(f.t, 1)).toBe(false);          // one quest at a time
    expect(f.t.historyLines![1]!.e.some(l => l.kind === 3 && l.text === 'Quester')).toBe(true);   // FUN_10038c60(me, 3)
  });

  test('with Quests off nothing is taken', () => {
    const { s } = turn1();
    const si = s.cities.findIndex(c => c.sType === 2);
    const f = withHero(s.cities[si]!.x, s.cities[si]!.y);
    f.t.options.quests = false;
    aiSearchSite(f.t, f.w, 1, f.hero, si, []);
    expect(questActive(f.t, 1)).toBe(false);
  });

  test('the computer\'s kinds: try 1 occupy (raze one time in five with razing on), the occupy target another side\'s or a neutral city within reach', () => {
    const kinds = new Set<number>();
    for (let seed = 1; seed <= 30; seed++) {
      const { w, s } = turn1(seed);
      const t = structuredClone(s);
      const hero = createHero(t, w, 1, 'Q', false, 97, 20);
      questGenerateAI(t, w, 1, hero);
      const q = questRec(t, 1);
      kinds.add(q.type);
      if (q.type === QUEST_OCCUPY || q.type === QUEST_RAZE) {
        expect(t.cities[q.target]!.owner).not.toBe(1);
        expect(terrainAt(t, w, t.cities[q.target]!.x, t.cities[q.target]!.y)).toBe(10);
      }
    }
    expect(kinds.has(QUEST_OCCUPY)).toBe(true);
    expect(kinds.has(QUEST_RAZE)).toBe(true);
  });
});

describe('the quest hero\'s march (FUN_10015324) and the check after the battle (FUN_10012a8c)', () => {
  test('the questCity is the occupy / raze quest\'s city', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    expect(aiQuestCityHook(f.t, 1)).toBe(f.ci);
    f.t.quests![1]!.type = QUEST_SLAUGHTER;
    expect(aiQuestCityHook(f.t, 1)).toBe(-1);
  });

  test('occupy: the hero takes the stack to the city, the battle is won, the quest is done: +10 XP and a reward', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    const gold = f.t.players[1]!.gold, xp = f.t.armies[f.hero]!.xp[0]!;
    const heroArmy = f.t.armies[f.hero]!;
    const ev: GameEvent[] = [];
    expect(aiHeroQuestHook(f.t, f.w, 1, 0, f.hero, ev)).toBe(true);
    expect(ev.some(e => e.type === 'battle')).toBe(true);
    expect(f.t.cities[f.ci]!.owner).toBe(1);
    expect(questActive(f.t, 1)).toBe(false);
    expect(heroArmy.xp[0]).toBeGreaterThanOrEqual(Math.min(60, xp + 10));   // the battle's XP too
    const items = f.t.items.filter(it => it.status === 3 && f.t.armies[it.carrier] === heroArmy).length;
    const known = f.t.cities.some(c => c.sType >= 2 && ((c.site.known ?? 0) & 2) !== 0);
    const more = f.t.armies.filter(a => a.owner === 1).length > 7;
    expect(f.t.players[1]!.gold > gold || items > 0 || known || more).toBe(true);
    expect(f.t.ai[1]!.questCity).toBe(-1);
    expect(f.t.historyLines![1]!.e.some(l => l.kind === 2 && l.text === 'Quester')).toBe(true);   // FUN_1004e0f4's line
  });

  test('raze: the city taken by the quest stack is razed (FUN_1001bbf0(c, 1)) and the quest is done (code 2)', () => {
    const f = marsprayAttack(QUEST_RAZE);
    const xp = f.t.armies[f.hero]!.xp[0]!, heroArmy = f.t.armies[f.hero]!;
    const ev: GameEvent[] = [];
    expect(aiHeroQuestHook(f.t, f.w, 1, 0, f.hero, ev)).toBe(true);
    expect(ev.some(e => e.type === 'razed')).toBe(true);
    expect(terrainAt(f.t, f.w, 97, 13)).not.toBe(10);
    expect(questActive(f.t, 1)).toBe(false);
    expect(heroArmy.xp[0]).toBeGreaterThanOrEqual(Math.min(60, xp + 10));   // the battle's XP too
  });

  test('a stack not ordered there needs a win estimate of 75: one lone hero does not go', () => {
    const f = withHero(95, 13);
    const ci = cityNamed(f.t, 'Marspray');
    setQuest(f.t, 1, { type: QUEST_OCCUPY, hero: f.hero, target: ci });
    f.t.armies[f.hero]!.strength[0] = 1;
    expect(aiHeroQuestHook(f.t, f.w, 1, 0, f.hero, [])).toBe(false);
    expect(questActive(f.t, 1)).toBe(true);
  });

  test('another side\'s city after turn 7 needs two units with MP >= 8 on the hero\'s tile', () => {
    const f = withHero(95, 13);
    const ci = cityNamed(f.t, 'Marspray');
    f.t.cities[ci]!.owner = 2;
    f.t.turn = 8;
    setQuest(f.t, 1, { type: QUEST_OCCUPY, hero: f.hero, target: ci });
    f.t.aiOrders[f.hero] = { ...f.t.aiOrders[f.hero]!, type: 1, target: ci };   // ordered there: no estimate
    expect(aiHeroQuestHook(f.t, f.w, 1, 0, f.hero, [])).toBe(false);
  });
});

describe('the turn-start check (PPC FUN_100651cc -> FUN_1004e384(-1)) and the record follow-ups', () => {
  test('the hero is dead: the quest ends', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    removeArmy(f.t, f.w, f.hero);
    expect(questRec(f.t, 1).hero).toBe(-1);
    processStartOfTurn(f.t, f.w, 1);
    expect(questActive(f.t, 1)).toBe(false);
  });

  test('the occupy target already the side\'s: the quest ends (0x2b)', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    f.t.cities[f.ci]!.owner = 1;
    processStartOfTurn(f.t, f.w, 1);
    expect(questActive(f.t, 1)).toBe(false);
  });

  test('a live quest with nothing wrong stays', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    processStartOfTurn(f.t, f.w, 1);
    expect(questActive(f.t, 1)).toBe(true);
  });

  test('a record removed below the hero shifts its reference down (main.c QuestRecRemoved)', () => {
    const f = marsprayAttack(QUEST_OCCUPY);
    const heroArmy = f.t.armies[f.hero]!;
    removeArmy(f.t, f.w, 0);
    expect(f.t.armies[questRec(f.t, 1).hero]).toBe(heroArmy);
  });
});

describe('Erythea, Intermediate (Quests on): the computer sides take quests in play', () => {
  test('within 20 rounds some computer side takes a quest, and every quest names a living hero of its side or ends', () => {
    const { w, setup } = erythea();
    const q = structuredClone(setup);
    q.options = { ...PRESETS.intermediate };
    q.sides.forEach((sd, i) => { if (sd.used && i > 0) sd.level = (i % 2 ? 'lord' : 'warlord') as Level; });
    let s = newGame(w, q, 7).state;
    if (s.pending) s = apply(s, { type: 'answerHero', hire: true, name: 'Sir Test', female: false }, w).state;
    let taken = 0;
    for (let i = 0; i < 20; i++) {
      if (s.pending) s = apply(s, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
      if (s.decision?.kind === 'victory') s = apply(s, { type: 'answerVictory', choice: 0 }, w).state;
      if (s.over) break;                                   // at 1000 records a computer side can win outright
      s = apply(s, { type: 'endTurn' }, w).state;
      for (let p = 1; p < 8; p++) {
        const r = questRec(s, p);
        if (!r.active) continue;
        taken++;
        if (r.hero >= 0) {
          expect(s.armies[r.hero]!.owner).toBe(p);
          expect(s.armies[r.hero]!.types).toContain(HERO);
        }
      }
    }
    expect(taken).toBeGreaterThan(0);
  });
});
