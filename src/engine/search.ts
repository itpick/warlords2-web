// Heroes > Search… (command 0x643) and the control window's "?" slot for the human side: the
// enable rule (PPC DoSetupMenus, PPC_0002.c:4097-4170) and the temple half of the search itself
// (PPC FUN_1005447c -> FUN_10052900, main.c TryTempleBlessing). The ruin half (FUN_100539e8:
// the guardian, the find and its windows) is not built for the human yet; the computer's is
// aiRoam aiSearchSite.
import type { World } from '../data/world';
import { HERO } from '../data/units';
import { MAP_H, MAP_W, T } from '../data/scenario';
import type { Army, GameState } from './state';
import { EMPTY, recalcArmyStrength } from './armies';
import { terrainAt } from './terrain';
import { handle } from './registry';
import { SITE_TEMPLE } from './init';

/** PPC FUN_1002bef8: the site (a ruin or temple, sType >= 2) on (x, y), -1 for none. */
export function siteAt(s: GameState, x: number, y: number): number {
  const n = Math.min(s.cities.length, 140);
  for (let i = 0; i < n; i++) {
    const c = s.cities[i]!;
    if (c.sType >= 2 && c.x === x && c.y === y) return i;
  }
  return -1;
}

/** The site's temple number for the blessing bits: FUN_10052900 takes the first four temples
 *  (site kind 1) in table order; a later temple has none (-1), and so blesses nobody. */
export function templeRank(s: GameState, si: number): number {
  let rank = 0;
  for (let i = 0; i < Math.min(s.cities.length, 140) && rank < 4; i++) {
    const c = s.cities[i]!;
    if (c.sType < 2 || c.site.kind !== SITE_TEMPLE) continue;
    if (i === si) return rank;
    rank++;
  }
  return -1;
}

const hasHero = (a: Army | undefined) => !!a && a.types.some(t => t === HERO);

/** The temple the stack's lead stands on (site index), or -1. */
export function templeUnder(s: GameState, w: World, armies: readonly number[]): number {
  const lead = s.armies[armies[0] ?? -1];
  if (!lead || lead.x < 0 || lead.y < 0) return -1;
  if (terrainAt(s, w, lead.x, lead.y) !== T.RUIN) return -1;
  const si = siteAt(s, lead.x, lead.y);
  return si >= 0 && s.cities[si]!.site.kind === SITE_TEMPLE ? si : -1;
}

/** Whether any of the stack's records carries a hero (FUN_1005447c's stack hero, gs DAT_57e31838). */
export function stackHasHero(s: GameState, armies: readonly number[]): boolean {
  return armies.some(i => hasHero(s.armies[i]));
}

/** Heroes > Search…'s enable (PPC_0002.c:4161-4170, FUN_10075570(0x643)): a stack selected
 *  (lead first) of the current side, its lead on a site tile (terrain 11, a site record there),
 *  that site a temple or the stack led by a hero, the tile not searched (map bit 22, the replica's
 *  tileFlags 0x40) and the lead with moves left (unit +7). A temple needs no hero. */
export function searchEnabled(s: GameState, w: World, armies: readonly number[]): boolean {
  const lead = s.armies[armies[0] ?? -1];
  if (!lead || lead.owner !== s.current || lead.x < 0 || lead.y < 0 || lead.x >= MAP_W || lead.y >= MAP_H) return false;
  if (terrainAt(s, w, lead.x, lead.y) !== T.RUIN) return false;
  const si = siteAt(s, lead.x, lead.y);
  if (si < 0) return false;
  const temple = s.cities[si]!.site.kind === SITE_TEMPLE;
  if (!temple && !stackHasHero(s, armies)) return false;
  if ((s.tileFlags[lead.y * MAP_W + lead.x]! & 0x40) !== 0) return false;
  return lead.mp > 0;
}

/** PPC FUN_10052900 (main.c TryTempleBlessing) for the human: each unit of the stack (the
 *  current stack DAT_409e0034[0..7], here the selected records) not yet blessed at this temple
 *  gains 1 strength (FUN_10021200, at most 9), a hero also 1 XP (FUN_1003357c, at most 60), and
 *  is marked. Returns the count blessed: 0 "We have already blessed thee!", 1 "Thou hast been
 *  blessed!", more "%d armies have been blessed!" (DAT groups 0x38 / 0x39: 334, 335, 336). */
export function templeBless(s: GameState, armies: readonly number[], si: number): number {
  const rank = templeRank(s, si);
  if (rank < 0) return 0;
  let blessed = 0;
  for (const i of armies) {
    const a = s.armies[i];
    if (!a || a.owner !== s.current) continue;
    for (let k = 0; k < 4; k++) {
      if (a.types[k] === EMPTY) continue;
      const bit = 1 << (k * 4 + rank);
      if ((a.blessed ?? 0) & bit) continue;
      a.blessed = (a.blessed ?? 0) | bit;
      if (a.strength[k]! < 9) a.strength[k]!++;
      if (a.types[k] === HERO) a.xp[k] = Math.min(60, a.xp[k]! + 1);
      blessed++;
    }
    recalcArmyStrength(a);
  }
  return blessed;
}

/** Search (FUN_1005447c) for the human's selected stack, lead first. At a temple the stack is
 *  blessed (a stack with a hero has had View 4110's Bless first: the UI shows it). Nothing for a
 *  search the menu rule refuses, or a ruin (not built). */
handle('search', (s, c, w, ev) => {
  if (!searchEnabled(s, w, c.armies)) return;
  const si = templeUnder(s, w, c.armies);
  if (si < 0) return;
  ev.push({ type: 'blessed', site: si, count: templeBless(s, c.armies, si) });
});
