// A female hero is the knight on the map (sprite 0x1C), as a male one. Sprite 0x1D of each army
// sheet is the side's Standard (a banner on a pole: the Lich King's is black with a white skull);
// drawing a female hero with it put a lone flag on the map (the black side's hero on a temple
// looked like a broken city). PPC FUN_10033280 writes 0x1C for every hero, the gender apart in
// gs+0x594, and the map draw FUN_10004400 blits the record's byte unchanged.
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { newGame } from '../../src/engine/init';
import { createHero } from '../../src/engine/heroes';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';
import type { World } from '../../src/data/world';
import { MAP_CONTENT } from '../../src/ui/game/layout';
import { drawArmySprite } from '../../src/gfx/sprites';
import { erythea } from '../util/game';
import { gameScreen } from '../util/gamescreen';

const LICH = 7;
const STANDARD = 0x1d;

/** Turn 1 with the Lich King's hero (`female`) alone on the Lich Temple, the view on it. */
function lichHeroOnTemple(female: boolean): { w: World; s: GameState; hero: number; at: { x: number; y: number } } {
  const { w, setup } = erythea();
  const s = apply(newGame(w, setup, 1).state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state;
  const temple = s.cities.find(c => c.sType === 2 && c.name === 'Lich Temple')!;
  const hero = createHero(s, w, LICH, female ? 'Toxillia' : 'Nick the Black', female, temple.x, temple.y);
  return { w, s, hero, at: { x: temple.x, y: temple.y } };
}

/** The 40x40 tile at `at`, drawn by the map window, as port pixel values. */
function tilePixels(w: World, s: GameState, at: { x: number; y: number }): number[] {
  const g = gameScreen(w, s, 'map_t1_full.png', c => c.centerOn(at.x, at.y));
  g.draw();
  const x0 = MAP_CONTENT.left + at.x * 40 - g.ctl.view.x, y0 = MAP_CONTENT.top + at.y * 40 - g.ctl.view.y;
  const px: number[] = [];
  for (let y = y0; y < y0 + 40; y++) for (let x = x0; x < x0 + 40; x++) px.push(g.port.getPixel(x, y));
  return px;
}

describe('a female hero on the map', () => {
  test('createHero gives either gender the hero sprite 0x1C; the gender is kept apart', () => {
    const f = lichHeroOnTemple(true), m = lichHeroOnTemple(false);
    expect(f.s.armies[f.hero]!.sprite).toBe(HERO);
    expect(m.s.armies[m.hero]!.sprite).toBe(HERO);
    expect(f.s.players[LICH]!.heroGender).toBe(1);
    expect(m.s.players[LICH]!.heroGender).toBe(0);
  });

  test('the human\'s female hire is the knight too', () => {
    const { w, setup } = erythea();
    const s = apply(newGame(w, setup, 1).state, { type: 'answerHero', hire: true, name: 'Lady Ann', female: true }, w).state;
    const hero = s.armies.find(a => a.owner === 0 && a.types[0] === HERO)!;
    expect(hero.sprite).toBe(HERO);
    expect(s.players[0]!.heroGender).toBe(1);
  });

  test('the Lich King\'s female hero on a temple draws as the male knight, not the skull Standard', () => {
    const f = lichHeroOnTemple(true), m = lichHeroOnTemple(false);
    const female = tilePixels(f.w, f.s, f.at), male = tilePixels(m.w, m.s, m.at);
    expect(female).toEqual(male);
    // the Standard sprite would change the tile (the check above can tell them apart)
    const g = gameScreen(f.w, f.s, 'map_t1_full.png', c => c.centerOn(f.at.x, f.at.y));
    g.draw();
    const x0 = MAP_CONTENT.left + f.at.x * 40 - g.ctl.view.x, y0 = MAP_CONTENT.top + f.at.y * 40 - g.ctl.view.y;
    drawArmySprite(g.port, g.ctl.a, LICH, STANDARD, x0 + 8, y0 + 7);
    let differ = 0;
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (g.port.getPixel(x0 + x, y0 + y) !== male[y * 40 + x]) differ++;
    expect(differ).toBeGreaterThan(100);
  });

  test('a save from before the fix (a female hero at 0x1D) loads with the knight', () => {
    const f = lichHeroOnTemple(true);
    f.s.armies[f.hero]!.sprite = STANDARD;
    const back = decodeSave(encodeSave(f.s), f.w);
    expect(back.armies[f.hero]!.sprite).toBe(HERO);
  });
});

