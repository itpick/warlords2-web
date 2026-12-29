// The random map generator: PPC FUN_100517f8 -> FUN_100516c0 -> FUN_100a6204, in the original's
// order. The same seed and choices give the original's files byte for byte.
import { Gen, type GenResources } from './gen';
import { applyChoices, cityText, clearMap, loadRandom, loadTemplate, siteText, writeScn, type MapChoices } from './setup';
import { coast, forests, strips, rivers, hills, swamp } from './terrain';
import { citySites, ruins, cityRecords, capitalsNamesGold } from './cities';
import { cityDefenceAndProduction } from './citiesDefence';
import { roads, roadShapes, signposts } from './roads';

export type GeneratedMap = {
  scn: Uint8Array; map: Uint8Array; roads: Uint8Array;
  /** The city and site description records, and the signposts. */
  cty: Uint8Array; spc: Uint8Array; sgn: Uint8Array;
};

/** MAP 10000: the first 112 x 156 tile words. */
const MAP_BYTES = 34944;

/** `allies` is the dialog's "Cities can produce allies" (PPC global 0x2000c5fa, set by
 *  FUN_10088724 from the 'ally' check box). */
export function generateMap(res: GenResources, seed: number, choices: MapChoices, allies = false): GeneratedMap {
  const g = new Gen(res, seed);
  // FUN_100577f0: a slider on its last stop (7) rolls its value, in slider order
  const roll = (v: number) => (v === 7 ? g.dice(1, 7, -1) : v);
  const water = roll(choices.water), hill = roll(choices.hills), cities = roll(choices.cities), forest = roll(choices.forest);
  loadRandom(g);
  applyChoices(g, { water, hills: hill, cities, forest });
  loadTemplate(g);
  clearMap(g);
  coast(g);
  forests(g);
  strips(g);
  rivers(g);
  hills(g);
  swamp(g);
  citySites(g);
  ruins(g);
  roads(g);
  roadShapes(g);
  cityRecords(g);
  capitalsNamesGold(g);
  cityDefenceAndProduction(g, allies);
  const sgn = signposts(g);
  return { scn: writeScn(g), map: g.tiles.b.slice(0, MAP_BYTES), roads: g.rd.b.slice(), cty: cityText(g), spc: siteText(g), sgn };
}
