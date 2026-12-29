// Scenario resources (SCN/MAP/RD 10000) read the way the C remake reads its raw copies:
// main.c GameInit copies the SCN into gs, the MAP into gMapTiles and the RD into gRoadData.
import { cstr, le16 } from './bytes';

export const MAP_W = 112, MAP_H = 156, TILE = 40;
/** Terrain types (gs+0x710 table values; MEMORY "Terrain Type Mapping", main.c TERRAIN_TYPE_OFS). */
export const T = { ROAD: 0, BRIDGE: 1, WATER: 2, SHORE: 3, FOREST: 4, HILLS: 5, MOUNTAINS: 6, PLAINS: 7, MARSH: 8, SEA: 9, CITY: 10, RUIN: 11 } as const;

export interface ScenarioData { file: string; scn: Uint8Array; map: Uint8Array; roads: Uint8Array;
  /** 'SGN ' 10000, the signposts (engine/signposts.ts). */
  sgn?: Uint8Array }
export type ScnSide = { name: string; used: boolean; gold: number; capX: number; capY: number };
/** One SCN city record. The per-slot arrays are indexed alike: an empty slot (0xFF) is -1 in
 *  `slots` and keeps its place, so slots[i] and turns[i] always describe the same slot. */
export type ScnCity = { x: number; y: number; name: string; defence: number; owner: number; slots: number[]; turns: number[]; strength: number[]; move: number[];
  /** +0x26, 4 bytes per slot: meaning unverified (main.c never reads it; Mirea's 4,6,16,8 match no unit stat). */
  unk26: number[]; income: number };
export type ScnSite = { x: number; y: number; name: string; type: number };

const TERRAIN_TYPE_OFS = 0x710;   // main.c TERRAIN_TYPE_OFS

/** MAP tile index byte (main.c: mapData[y*0xE0 + x*2]). */
export function tileIndex(s: ScenarioData, x: number, y: number): number {
  return s.map[y * 0xe0 + x * 2]!;
}
/** MAP second byte (owner nibble etc.; main.c: mapData[y*0xE0 + x*2 + 1]). */
export function tileByte1(s: ScenarioData, x: number, y: number): number {
  return s.map[y * 0xe0 + x * 2 + 1]!;
}
/** main.c GetMovementCost: type = gs[tile + TERRAIN_TYPE_OFS]; if (type > 11) type = 7. */
export function terrainType(s: ScenarioData, x: number, y: number): number {
  const t = s.scn[TERRAIN_TYPE_OFS + tileIndex(s, x, y)]!;
  return t > 11 ? T.PLAINS : t;
}
/** main.c: gRoadData[y*112 + x] & 0x1F (road tile index; 0 = no road). */
export function roadTile(s: ScenarioData, x: number, y: number): number {
  return s.roads[y * 0x70 + x]! & 0x1f;
}

/** main.c SetupSlotUnused: empty, or "Not Used" / "Not used". */
function sideUsed(name: string): boolean {
  return name !== '' && !(name.startsWith('Not ') && /^[Uu]sed/.test(name.slice(4)));
}

/** 8 x 20-byte side names at SCN+0; player blocks at SCN+0x185+p*0x14 (one byte before the
 *  original's gs+0x186): gold LE short at +0 (main.c GameInit "Per-player gold"), capital X/Y
 *  bytes at +4/+6 (main.c GameInit: pstat = gs+0x186+p*0x14, capX = pstat[3], capY = pstat[5]). */
export function scnSides(scn: Uint8Array): ScnSide[] {
  return Array.from({ length: 8 }, (_, p) => {
    const name = cstr(scn, p * 20, 20), o = 0x185 + p * 0x14;
    return { name, used: sideUsed(name), gold: le16(scn, o), capX: scn[o + 4]!, capY: scn[o + 6]! };
  });
}

/** main.c GameInit "Rebuild city records": LE count at SCN+0x157B (capped at 99), records of 0x41
 *  bytes from SCN+0x157D; stop at (0,0) or off-map coordinates. Fields: +0 x, +2 y (LE shorts),
 *  +4 name[16], +0x14 defence, +0x15 owner, +0x16..0x19 slots, +0x1A turns[4], +0x1E strength[4],
 *  +0x22 move[4], +0x26 unk26[4] (unverified), +0x2A income. */
export function scnCities(scn: Uint8Array): ScnCity[] {
  let n = le16(scn, 0x157b);
  if (n < 0 || n > 99) n = 99;
  const out: ScnCity[] = [];
  for (let i = 0; i < n; i++) {
    const o = 0x157d + i * 0x41, x = le16(scn, o), y = le16(scn, o + 2);
    if ((x === 0 && y === 0) || x >= MAP_W || y >= MAP_H) break;
    const four = (k: number) => Array.from({ length: 4 }, (_, j) => scn[o + k + j]!);
    out.push({
      x, y, name: cstr(scn, o + 4, 16), defence: scn[o + 0x14]!, owner: scn[o + 0x15]!,
      slots: four(0x16).map(t => (t === 0xff ? -1 : t)),
      turns: four(0x1a), strength: four(0x1e), move: four(0x22), unk26: four(0x26), income: scn[o + 0x2a]!,
    });
  }
  return out;
}

/** main.c GameInit "Load ruins/temples": SCN+0x811 stride 0x1F, at most 40; +0 x byte, +2 y byte,
 *  +4 name[20], +0x18 type (1 = temple, 2 = ruin, ...); stop at the first type 0. */
export function scnSites(scn: Uint8Array): ScnSite[] {
  const out: ScnSite[] = [];
  for (let i = 0; i < 40; i++) {
    const o = 0x811 + i * 0x1f, type = scn[o + 0x18]!;
    if (type === 0) break;
    out.push({ x: scn[o]!, y: scn[o + 2]!, name: cstr(scn, o + 4, 20), type });
  }
  return out;
}

/** main.c GameInit "Per-player Standard names": SCN+0xCE9 + i*0x1D, name[20]; a name that does
 *  not start A-Z or holds a non-printable byte falls back to "Knight Standard". */
export function scnStandardNames(scn: Uint8Array): string[] {
  return Array.from({ length: 8 }, (_, i) => {
    const o = 0xce9 + i * 0x1d;
    let ok = scn[o]! >= 0x41 && scn[o]! <= 0x5a;
    for (let j = 0; ok && j < 20 && scn[o + j]; j++) if (scn[o + j]! < 0x20 || scn[o + j]! > 0x7e) ok = false;
    return ok ? cstr(scn, o, 19) : 'Knight Standard';
  });
}

/** gs+0x112 (= SCN+0x111, the 1-byte SCN/gs shift) as the Mac reads it, a big-endian short: the
 *  scenario's side-bonus cap, 5 in every shipped scenario (PPC_0004.c:12788/12801; no fallback). */
export function scnMaxBonus(scn: Uint8Array): number { return (scn[0x111]! << 8) | scn[0x112]!; }
/** gs+0x12E (= SCN+0x12D), big-endian: the tutorial flag (FUN_1002d654's spared hero). */
export function scnTutorial(scn: Uint8Array): boolean { return ((scn[0x12d]! << 8) | scn[0x12e]!) !== 0; }
