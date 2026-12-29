// Hero level-ups, the movement item, taking and dropping items, Plant Flag and the sage's finds.
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { carriedItems, flagBearer, groundItems, heroLevelUps, heroMoveBonus, PLANTED } from '../../src/engine/heroact';
import { heroItemBonus } from '../../src/engine/battle';
import { removeArmy } from '../../src/engine/armies';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_NONE } from '../../src/engine/heroes';
import { sageFinds } from '../../src/engine/search';
import { SITE_ALLIES, SITE_GOLD, SITE_ITEM, SITE_SAGE } from '../../src/engine/init';
import { terrainAt } from '../../src/engine/terrain';
import { MAP_H, MAP_W } from '../../src/data/scenario';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import { addRecord, heroAt, turn1 } from '../util/game';

/** A plain tile (no city, ruin, water or shore) near (x, y). */
function land(s: GameState, w: World, water = false): { x: number; y: number } {
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) {
    const t = terrainAt(s, w, x, y);
    if (water ? t === 2 : ![2, 3, 10, 11].includes(t)) return { x, y };
  }
  throw new Error('no tile');
}
const onLand = () => {
  const base = turn1();
  const at = land(base.s, base.w);
  return { ...heroAt(at.x, at.y), at };
};

describe('level-ups', () => {
  test('one level a turn at 15, 30 and 60 XP: strength +1 up to 9, move +2', () => {
    const { w, s, hero } = onLand();
    const a = s.armies[hero]!;
    a.xp[0] = 14;
    const ev: any[] = [];
    heroLevelUps(s, 0, w, ev);
    expect([a.heroLevel, ev.length]).toEqual([1, 0]);
    const str = a.strength[0]!, move = a.baseMove[0]!;
    a.xp[0] = 60;
    heroLevelUps(s, 0, w, ev);
    expect([a.heroLevel, a.strength[0], a.baseMove[0]]).toEqual([2, Math.min(9, str + 1), move + 2]);
    heroLevelUps(s, 0, w, ev);
    heroLevelUps(s, 0, w, ev);
    heroLevelUps(s, 0, w, ev);
    expect(a.heroLevel).toBe(4);
    expect(ev.map(e => e.level)).toEqual([2, 3, 4]);
    a.strength[0] = 9; a.heroLevel = 1; ev.length = 0;
    heroLevelUps(s, 0, w, ev);
    expect(ev[0]).toMatchObject({ str: 9, strGain: 0 });
  });

  test("the human's come with the next turn start", () => {
    const { w, s, hero } = onLand();
    s.armies[hero]!.xp[0] = 15;
    const r = apply(s, { type: 'endTurn' }, w);
    let state = r.state;
    const all = [...r.events];
    if (state.decision || state.pending) state = apply(state, { type: 'answerHero', hire: false, name: '', female: false }, w).state;
    const types = all.map(e => e.type);
    expect(types).toContain('heroPromoted');
    expect(types.indexOf('heroPromoted')).toBeGreaterThan(types.lastIndexOf('turnBegins'));
  });
});

describe('items', () => {
  test('the movement item doubles the moves of the stack on its tile', () => {
    const { w, s, hero, at } = onLand();
    const other = addRecord(s, w, 0, at.x, at.y, [1]);
    Object.assign(s.items[8]!, { type: 6, status: ITEM_ST_CARRIED, carrier: hero });
    s.armies[hero]!.mp = 10; s.armies[other]!.mp = 12;
    heroMoveBonus(s, 0, s.armies.length);
    expect(s.armies[hero]!.mp).toBe(10 + s.armies[hero]!.baseMove[0]!);
    expect(s.armies[other]!.mp).toBe(12 + s.armies[other]!.baseMove[0]!);
  });

  test('take and drop; a drop on water sinks; the flag goes with the Standard', () => {
    const { w, s, hero, at } = onLand();
    expect(carriedItems(s, hero)).toContain(0);          // the starting Standard
    let t = apply(s, { type: 'dropItem', army: hero, item: 0 }, w).state;
    expect(t.items[0]).toMatchObject({ status: ITEM_ST_GROUND, carrier: -1, x: at.x, y: at.y });
    expect(groundItems(t, at.x, at.y)).toEqual([0]);
    expect(heroItemBonus(t, hero).command).toBe(0);
    t = apply(t, { type: 'takeItem', army: hero, item: 0 }, w).state;
    expect(t.items[0]).toMatchObject({ status: ITEM_ST_CARRIED, carrier: hero });
    const sea = land(t, w, true);
    Object.assign(t.armies[hero]!, sea);
    t = apply(t, { type: 'dropItem', army: hero, item: 0 }, w).state;
    expect(t.items[0]!.status).toBe(ITEM_ST_NONE);
  });

  test('a removed hero leaves every item, also past the record four', () => {
    const { s, hero, at } = onLand();
    for (const i of [8, 9, 10, 11, 12]) Object.assign(s.items[i]!, { status: ITEM_ST_CARRIED, carrier: hero });
    removeArmy(s, turn1().w, hero);
    expect(groundItems(s, at.x, at.y)).toEqual(expect.arrayContaining([0, 8, 9, 10, 11, 12]));
  });
});

describe('Plant Flag', () => {
  test('leaves the Standard with its flag; taking it takes the flag down', () => {
    const { w, s, hero, at } = onLand();
    expect(flagBearer(s, w, [hero])).toBe(hero);
    let t = apply(s, { type: 'plantFlag', army: hero }, w).state;
    expect(t.items[0]).toMatchObject({ status: ITEM_ST_GROUND, x: at.x, y: at.y });
    expect(t.roadFlags[at.y * MAP_W + at.x]! & PLANTED).toBe(PLANTED);
    expect(flagBearer(t, w, [hero])).toBe(-1);
    t = apply(t, { type: 'takeItem', army: hero, item: 0 }, w).state;
    expect(t.roadFlags[at.y * MAP_W + at.x]! & PLANTED).toBe(0);
  });
});

describe('the sage', () => {
  test('lists the hidden sites within 35, one treasure and one allies, and shows the one asked for', () => {
    const { w, s, hero } = onLand();
    const sites = s.cities.map((_, i) => i).slice(s.cityCount);
    for (const i of sites) Object.assign(s.cities[i]!.site, { hard: 0, known: 0 });
    const sage = sites.find(i => s.cities[i]!.site.kind === SITE_SAGE)!;
    const here = s.cities[sage]!;
    Object.assign(s.armies[hero]!, { x: here.x, y: here.y });
    const [g, al, it, g2] = sites.filter(i => i !== sage);
    const put = (i: number, kind: number, dx: number) => {
      const c = s.cities[i]!;
      Object.assign(c, { x: here.x + (here.x > 50 ? -dx : dx), y: here.y });
      Object.assign(c.site, { kind, hard: 1, known: 0, item: 9 });
      s.tileFlags[c.y * MAP_W + c.x] = s.tileFlags[c.y * MAP_W + c.x]! & ~0x40;
    };
    put(g!, SITE_GOLD, 10); put(al!, SITE_ALLIES, 12); put(it!, SITE_ITEM, 14); put(g2!, SITE_GOLD, 3);
    const finds = sageFinds(s, here.x, here.y);
    expect(finds.map(f => f.kind)).toEqual(['gold', 'allies', 'item']);
    expect(finds[0]!.site).toBe(g2);                          // the nearer treasure
    expect(finds[2]!.item).toBe(9);
    const r = apply(s, { type: 'search', armies: [hero], sage: { choice: 'items', site: it! } }, w);
    expect(r.state.cities[it!]!.site.known! & 1).toBe(1);
    expect(r.events.find(e => e.type === 'searched')).toMatchObject({ found: { kind: 'sageItem', site: it } });
  });
});
