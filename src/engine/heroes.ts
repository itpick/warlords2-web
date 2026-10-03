// Heroes at game start: the name pick, the hero record, the Standard, the computer sides' free
// heroes and the answer to the hero offer (answerHero).
import type { World } from '../data/world';
import { HERO } from '../data/units';
import type { GameEvent } from './commands';
import type { GameState } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { capitalXY, newArmy, recalcArmyStrength } from './armies';
import { typeStat } from './production';

export const ITEM_ST_NONE = 0, ITEM_ST_GROUND = 1, ITEM_ST_RUIN = 2, ITEM_ST_CARRIED = 3;

/** PPC FUN_1003302c (main.c PickHeroName): the side's HERONAM list (DAT 30010+p); on turn 1 the
 *  Dice(1,8)th '#' entry, later the Dice(1,100)th. One Random() call. (main.c makes two: a
 *  Random()%20 index into its own name table first, then Random()%count; the original has only
 *  the dice.) */
export function pickHeroName(s: GameState, w: World, p: number): { name: string; female: boolean } {
  const want = s.turn === 1 ? dice(s, 1, 8, 0) : dice(s, 1, 100, 0);
  const e = w.heroNames[p]?.[want - 1];
  return e ? { name: e.name, female: e.female } : { name: '', female: false };
}

/** main.c GiveStartingStandard: a hero hired while turn <= 1 carries its side's Standard (game
 *  item record p, type 8), in its first item slot (1-based record id). */
export function giveStartingStandard(s: GameState, p: number, armyIdx: number): void {
  if (p < 0 || p >= 8 || armyIdx < 0 || s.turn > 1) return;
  const ir = s.items[p];
  if (!ir || ir.name === '' || ir.status !== ITEM_ST_NONE) return;
  ir.status = ITEM_ST_CARRIED;                   // +0x16
  ir.carrier = armyIdx;                          // +0x18
  const a = s.armies[armyIdx]!, k = a.items.indexOf(0);
  if (k >= 0) a.items[k] = p + 1;                // +0x3A
}

/** The hero record of main.c ShowHeroHire's hire (and AIGiveInitialHero; PPC FUN_10033280): one
 *  unit of type 0x1C with the type's strength and moves (GetUnitTypeStat), current moves = moves,
 *  level 1, upkeep 0; the gender in players[p].heroGender (gs+0x594). Returns the record index. */
export function createHero(s: GameState, w: World, p: number, name: string, female: boolean, x: number, y: number): number {
  const a = newArmy();
  a.x = x; a.y = y;                              // +0, +2
  a.name = name.slice(0, 15);                    // +4 (15 chars and a NUL)
  a.sprite = female ? 0x1d : HERO;               // +0x14 (main.c remaps a female hero's sprite at draw time)
  a.owner = p;                                   // +0x15
  a.types[0] = HERO;                             // +0x16
  a.baseMove[0] = typeStat(w, HERO, 3) || 14;    // +0x1A
  a.strength[0] = typeStat(w, HERO, 0) || 5;     // +0x1E
  a.upkeep[0] = 0;                               // +0x22: a hero's upkeep (FUN_10033280: +0xB = 0)
  recalcArmyStrength(a);
  a.mp = a.baseMove[0]!;                         // +0x2E
  a.heroLevel = 1;                               // +0x31
  s.armies.push(a);
  s.players[p]!.heroGender = female ? 1 : 0;     // gs+0x594
  return s.armies.length - 1;
}

/** main.c AIGiveInitialHero (the original's FUN_10033548 on a computer side's turn 1: the name
 *  pick FUN_1003302c, then FUN_10033280): a free hero at the side's capital with its Standard. */
export function aiGiveInitialHero(s: GameState, w: World, p: number): void {
  if (s.armies.length >= 100) return;
  const { x, y } = capitalXY(s, p);
  if (x <= 0 && y <= 0) return;
  const { name, female } = pickHeroName(s, w, p);
  const i = createHero(s, w, p, name, female, x, y);
  s.armies[i]!.originOwner = p;                  // +0x2F (AIGiveInitialHero writes it; ShowHeroHire does not)
  giveStartingStandard(s, p, i);
  // (the hero instance record gs+0x1422, with TickCount() & 0xFF at +3, is not modelled in M2)
}

/** The cities whose production window the original opens on turn 1 (main.c:36980-36990). */
function turnOneProduction(s: GameState, p: number, ev: GameEvent[]): void {
  for (let ci = 0; ci < s.cityCount; ci++)
    if (s.cities[ci]!.sType < 2 && s.cities[ci]!.owner === p) ev.push({ type: 'cityProduction', city: ci });
}

// main.c ShowHeroHire's hire path (22990-23105) and the turn-1 sequence after it (36968-36990).
handle('answerHero', (s, c, w, ev) => {
  const o = s.pending;
  if (!o) throw new Error('answerHero: no pending hero offer');
  if (!c.hire && o.initial) throw new Error('answerHero: the initial offer has no Don\'t Hire button');
  s.pending = null;
  if (!c.hire) return;
  s.players[o.player]!.gold -= o.cost;                       // gs+0x186+p*0x14
  const city = s.cities[o.city]!;
  // turn 1: the capital (GetCapitalXY); later the offer's city
  const at = o.initial ? capitalXY(s, o.player) : { x: city.x, y: city.y };
  const army = createHero(s, w, o.player, c.name, c.female, at.x, at.y);
  giveStartingStandard(s, o.player, army);
  // TODO(M3): allies from turn 2 (main.c HeroBringsAllies, PPC FUN_10032e2c)
  ev.push({ type: 'heroHired', army, allies: 0 });
  if (o.initial) {
    // the computer sides' free starting heroes, in index order (P11: part of game start)
    for (let p = 0; p < 8; p++) {
      const pl = s.players[p]!;
      if (p !== o.player && pl.alive && !pl.human) aiGiveInitialHero(s, w, p);
    }
    turnOneProduction(s, o.player, ev);
  }
});
