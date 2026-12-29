// Heroes > Search… (command 0x643) and the control window's "?" slot for the human side: the
// enable rule (PPC DoSetupMenus, PPC_0002.c:4097-4170) and the search itself: a temple's
// blessing (PPC FUN_1005447c -> FUN_10052900, main.c TryTempleBlessing), a ruin's guardian and
// find (FUN_100539e8) and the sage. The guardian fight and rewards are shared with the
// computer's search (aiRoam aiSearchSite).
import type { World } from '../data/world';
import { HERO } from '../data/units';
import { MAP_H, MAP_W, T } from '../data/scenario';
import type { Army, GameState } from './state';
import { EMPTY, recalcArmyStrength } from './armies';
import { terrainAt } from './terrain';
import { handle } from './registry';
import { SITE_ALLIES, SITE_GOLD, SITE_ITEM, SITE_SAGE, SITE_TEMPLE } from './init';
import { aiTileSearched, revealRect, searchSiteReward, siteGuardianFight, siteMarkExplored, type SiteFind } from './aiRoam';
import { fogRevealUnit } from './fog';
import { aiDist } from './move';
import { addHistoryLine } from './history';
import { dice } from './rng';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND } from './heroes';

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

export type Find = SiteFind | { kind: 'sageMoney'; gold: number } | { kind: 'sageMap' } | { kind: 'sageItem'; site: number };

/** One line of the sage's "Items" list: the site it would show, and what is said of it. `item` is
 *  the item's index, or null for the one treasure and the one allies entry. */
export type SageFind = { site: number; kind: 'gold' | 'allies' | 'item'; item: number | null };

/** PPC FUN_10052ca8 / FUN_10054d88: what a sage at (x, y) can tell the current side of: the
 *  hidden sites within 35 it has not found and no one has searched. In the site table's order,
 *  every item, and one entry each for treasure and allies, which shows the nearest of them. */
export function sageFinds(s: GameState, x: number, y: number): SageFind[] {
  const out: SageFind[] = [];
  const near = new Map<'gold' | 'allies', { entry: SageFind; d: number }>();
  for (let si = s.cityCount; si < s.cities.length; si++) {
    const c = s.cities[si]!;
    if (!c.site.hard || ((c.site.known ?? 0) & (1 << s.current)) || aiTileSearched(s, c.x, c.y)) continue;
    const d = aiDist(c.x, c.y, x, y);
    if (d >= 35) continue;
    if (c.site.kind === SITE_ITEM) { out.push({ site: si, kind: 'item', item: c.site.item ?? 0 }); continue; }
    const kind = c.site.kind === SITE_GOLD ? 'gold' : c.site.kind === SITE_ALLIES ? 'allies' : null;
    if (!kind) continue;
    const had = near.get(kind);
    if (!had) { const entry: SageFind = { site: si, kind, item: null }; near.set(kind, { entry, d }); out.push(entry); }
    else if (d < had.d) { had.entry.site = si; had.d = d; }
  }
  return out;
}

/** The site (ruin, sage, temple) under the stack's lead, or -1. */
export function siteUnder(s: GameState, w: World, armies: readonly number[]): number {
  const lead = s.armies[armies[0] ?? -1];
  if (!lead || lead.x < 0 || lead.y < 0 || terrainAt(s, w, lead.x, lead.y) !== T.RUIN) return -1;
  return siteAt(s, lead.x, lead.y);
}

/** Search (FUN_1005447c) for the human's selected stack, lead first. At a temple the stack is
 *  blessed (a stack with a hero has had View 4110's Bless first: the UI shows it). At a ruin the
 *  stack's hero gains 3 XP, fights the guardian and takes the find. A sage needs the choice the
 *  UI got from View 4120. Nothing for a search the menu rule refuses. */
handle('search', (s, c, w, ev) => {
  if (!searchEnabled(s, w, c.armies)) return;
  const temple = templeUnder(s, w, c.armies);
  if (temple >= 0) { ev.push({ type: 'blessed', site: temple, count: templeBless(s, c.armies, temple) }); return; }
  const si = siteUnder(s, w, c.armies);
  const rec = c.armies.find(i => hasHero(s.armies[i]));
  if (si < 0 || rec === undefined) return;
  const site = s.cities[si]!, a = s.armies[rec]!, owner = a.owner;
  const sage = site.site.kind === SITE_SAGE;
  if (sage && !c.sage) return;
  const slot = a.types.indexOf(HERO), hero = a.name;
  a.xp[slot] = Math.min(60, a.xp[slot]! + 3);
  const guardian = sage ? 0 : site.site.guardian ?? 0;
  const done = (slain: boolean, found: Find) => ev.push({ type: 'searched', site: si, hero, guardian, slain, found });
  if (sage) {
    addHistoryLine(s, owner, 6, 0x65, 0, hero);
    if (c.sage!.choice === 'money') {
      const gold = dice(s, 3, 500, 500);                                 // PPC FUN_10054824
      s.players[owner]!.gold = Math.min(30000, s.players[owner]!.gold + gold);
      done(false, { kind: 'sageMoney', gold });
    } else if (c.sage!.choice === 'items') {
      const at = c.sage!.site;
      if (sageFinds(s, a.x, a.y).some(f => f.site === at)) {
        const t = s.cities[at]!;
        t.site.known = (t.site.known ?? 0) | (1 << owner);              // PPC FUN_10054d88
        fogRevealUnit(s, w, owner, t.x, t.y, false);
        done(false, { kind: 'sageItem', site: at });
      }
    } else {
      revealRect(s, w, owner, c.sage!.at.x, c.sage!.at.y);
      done(false, { kind: 'sageMap' });
    }
    siteMarkExplored(s, si);
    return;
  }
  if (guardian && !siteGuardianFight(s, w, rec, si)) {
    addHistoryLine(s, owner, 1, -2, 0, hero);                            // FUN_100539e8: slain
    done(true, null);
    return;
  }
  done(false, searchSiteReward(s, w, rec, si));
});

/** View 4100 closed with Done rather than Take it: the found item stays on the ground there. */
handle('leaveItem', (s, c) => {
  const it = s.items[c.item - 1];
  if (!it || it.status !== ITEM_ST_CARRIED) return;
  const a = s.armies[it.carrier];
  if (!a || a.owner !== s.current) return;
  a.items = a.items.map(id => (id === c.item ? 0 : id));
  Object.assign(it, { status: ITEM_ST_GROUND, carrier: -1, x: a.x, y: a.y });
});
