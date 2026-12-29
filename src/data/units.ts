// Unit table, hero names and item list, parsed as the C remake / the original read them.
import { cstr, le16, macRoman } from './bytes';

/** Stat indices into UnitType.stats (LE shorts at entry +0x16; MEMORY unit-type-standard-ids).
 *  COST is the gold cost the city window shows ("Cost: 5"); the upkeep the game charges is
 *  Math.trunc(stats[S.COST] / 2). PRICE is the price of buying the type into a city slot.
 *  SITE + class (0 site, 1 open, 2 forest, 3 hills): the unit's own terrain bonus; STACK + class:
 *  the side's terrain bonus (the best one); PENALTY: the enemy side's bonus (the lowest); SPECIAL 1
 *  cancels the enemy's site bonus and its special 4, 2 the enemy's leadership, 3 the enemy's stack
 *  terrain bonus, 4 +1 in the open (FUN_100ac0cc). */
export const S = { STRENGTH: 0, TURNS: 1, COST: 2, MOVE: 3, PRICE: 4, SITE: 5, STACK: 9, ALLY: 13, PENALTY: 14, SPECIAL: 15, FLY: 16, FOREST: 17, HILLS: 18, NAVAL: 19 } as const;
export const HERO = 0x1c, NAVY = 5, SCOUTS = 0x0b;

/** `order`: the entry's place in the army file, the order Build Production lists them in. */
export type UnitType = { id: number; name: string; stats: number[]; order?: number };

const UNIT_TYPE_ENTRY = 0x3e, UNIT_TYPES = 29;

/** main.c LoadArmySprites + IndexUnitTypesBySprite: 29 entries of 0x3E bytes; byte 0 is the
 *  standard type id (= sprite index), name[20] at +2, 20 LE-short stats at +0x16 (main.c
 *  UnitStatLE). Returned indexed by id. main.c leaves the DAT order when the ids are not a
 *  permutation, which would silently break every type id, so that throws here. */
export function parseUnitTable(dat: Uint8Array): UnitType[] {
  if (dat.length < UNIT_TYPES * UNIT_TYPE_ENTRY) throw new Error(`unit table: ${dat.length} bytes`);
  const out: UnitType[] = [];
  for (let i = 0; i < UNIT_TYPES; i++) {
    const o = i * UNIT_TYPE_ENTRY, id = dat[o]!;
    if (id >= UNIT_TYPES || out[id]) throw new Error(`unit table: ids are not a permutation (entry ${i} id ${id})`);
    out[id] = { id, order: i, name: cstr(dat, o + 2, 20), stats: Array.from({ length: 20 }, (_, k) => le16(dat, o + 0x16 + 2 * k)) };
  }
  return out;
}

export type HeroName = { name: string; female: boolean };

/** main.c PickHeroName (68k CODE_064): entries are '#<g> <name>' lines; the byte after '#' is
 *  the gender (non-'0' = female); the name starts two bytes later and runs while bytes are
 *  >= ' ' (at most 31). */
export function parseHeroNames(dat: Uint8Array): HeroName[] {
  const out: HeroName[] = [];
  for (let i = 0; i < dat.length; i++) {
    if (dat[i] !== 0x23 || i + 1 >= dat.length) continue;
    const female = dat[i + 1] !== 0x30;
    let e = i + 3;
    while (e < dat.length && dat[e]! >= 0x20 && e - (i + 3) < 31) e++;
    if (e > i + 3) out.push({ name: macRoman(dat.subarray(i + 3, e)), female });
  }
  return out;
}

export type ItemDef = { name: string; type: number; value: number };

/** PPC FUN_10039180 (reads the scenario's 'ITM ' 10000, byte-equal to the app's DAT 1011): a
 *  2-digit count and CR LF (non-numeric throws), then per entry a 20-byte name field (19 chars kept), a separator, the type digit, a
 *  separator, the value digit and CR LF (26 bytes). In the name the first space ends it and '_'
 *  reads as ' '. (main.c LoadDATItemDefs expects Pascal strings and parses nothing from this
 *  text; the remake runs on its hardcoded sItemTable, in another order.) */
export function parseItemDefs(dat: Uint8Array): ItemDef[] {
  const head = macRoman(dat.subarray(0, 2));
  if (!/^\s*\d+$/.test(head)) throw new Error(`item list: bad count ${JSON.stringify(head)}`);
  const n = parseInt(head, 10);
  const out: ItemDef[] = [];
  for (let i = 0; i < n; i++) {
    const o = 4 + i * 26;
    if (o + 26 > dat.length) break;
    const raw = macRoman(dat.subarray(o, o + 19));   // the original NULs byte 0x13: 19 chars at most
    const name = raw.split(/[\0 ]/, 1)[0]!.replace(/_/g, ' ');
    out.push({ name, type: dat[o + 21]! - 0x30, value: dat[o + 23]! - 0x30 });
  }
  return out;
}
