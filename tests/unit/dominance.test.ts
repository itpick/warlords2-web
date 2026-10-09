// The dominance flag gs+0x15e (PPC FUN_1003d094 sets it at a round end; FUN_10032a24 then offers
// no hero to anyone) and the quest hooks of the computer's hero step (PPC FUN_100164e4 /
// FUN_100159c8) with no quest held (tests/unit/quests.test.ts has the quests).
import { describe, expect, it } from 'vitest';
import { turn1 } from '../util/game';
import { roundEndDominance } from '../../src/engine/turn';
import { aiTurnOneHero, heroOfferCheck } from '../../src/engine/heroes';
import { aiHeroQuestHook, aiQuestCityHook, aiQuestTempleOpen } from '../../src/engine/aiHeroes';
import type { GameState } from '../../src/engine/state';

/** Gives side 0 the first `h` cities and side 1 the next `c`; the rest neutral. */
function own(s: GameState, h: number, c: number): void {
  for (let ci = 0; ci < s.cityCount; ci++) s.cities[ci]!.owner = ci < h ? 0 : ci < h + c ? 1 : 0x0f;
}

describe('dominance (gs+0x15e)', () => {
  it('is set when the one human holds more than half the cities and more than the strongest computer plus an eighth', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    const n = t.cityCount;                          // Erythea: 80 -> half 40, an eighth 10
    expect(n).toBe(80);
    own(t, 41, 30);                                 // 41 > 40, 41 > 30 + 10
    roundEndDominance(t);
    expect(t.dominance).toBe(true);
  });
  it('is not set at exactly half, nor within an eighth of the strongest computer side', () => {
    const { s } = turn1();
    const a = structuredClone(s); own(a, 40, 0); roundEndDominance(a); expect(a.dominance).toBeFalsy();
    const b = structuredClone(s); own(b, 41, 31); roundEndDominance(b); expect(b.dominance).toBeFalsy();
  });
  it('needs exactly one living human and a living computer side', () => {
    const { s } = turn1();
    const two = structuredClone(s); own(two, 60, 5); two.players[1]!.human = true;
    roundEndDominance(two); expect(two.dominance).toBeFalsy();
    const none = structuredClone(s); own(none, 60, 0);
    for (let p = 1; p < 8; p++) none.players[p]!.alive = false;
    roundEndDominance(none); expect(none.dominance).toBeFalsy();
  });
  it('stops every hero offer, the computer side\'s and the human\'s, without a Random() call', () => {
    const { s, w } = turn1();
    const t = structuredClone(s);
    t.turn = 5; t.dominance = true;
    for (const p of t.players) p.gold = 5000;
    const calls = t.rngCalls, armies = t.armies.length;
    expect(heroOfferCheck(t, w, 0, false)).toBeNull();
    aiTurnOneHero(t, w, 1);
    expect(t.rngCalls).toBe(calls);
    expect(t.armies.length).toBe(armies);
  });
});

describe('the hero step\'s quest hooks with no quest held', () => {
  it('a temple may give one (Quests on), there is no quest city and no quest march', () => {
    const { s, w } = turn1();
    const t = structuredClone(s);
    t.options.quests = true;
    expect(aiQuestTempleOpen(t, 1)).toBe(true);
    t.options.quests = false;
    expect(aiQuestTempleOpen(t, 1)).toBe(false);
    expect(aiQuestCityHook(t, 1)).toBe(-1);
    expect(aiHeroQuestHook(t, w, 1, 0, 0, [])).toBe(false);
  });
});
