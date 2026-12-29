import type { QuestRec } from './quests';
// The game state: everything a game changes, as one plain value that apply() clones
// (src/engine/commands.ts). The read-only data it runs on is the World (src/data/world.ts).
// Field offsets are the C remake's (main.c) and the original's game state (gs+...).
import type { RngState } from './rng';
import type { Options } from './setup';
import type { HistoryRound, HistorySide } from './history';

export type Point = { x: number; y: number };

/** The army-record table's capacity: the remake's MAX_ARMIES, commit `80c0b12` (the original's
 *  unit table is 1000 units, PPC FUN_10021434). Every producer of records checks it; the
 *  walkers below just read `s.armies.length`. */
export const MAX_ARMIES = 1000;

/** The C remake's army record (gs+0x1604 + i*0x42, main.c:2524; field list main.c:23714 area). */
export interface Army {
  x: number; y: number;              // +0, +2
  name: string;                      // +4, 16 bytes
  sprite: number;                    // +0x14 (unit table byte 0 of types[0]; a hero is 0x1C, either gender)
  owner: number;                     // +0x15, 0..7, 0x0F neutral
  types: number[];                   // +0x16..0x19, 0xFF = empty (always length 4)
  baseMove: number[];                // +0x1A[4]
  strength: number[];                // +0x1E[4]
  /** The unit's upkeep, a signed byte (the original's unit +0xB): PPC FUN_1004a5f0 sets it to the
   *  producing city's slot cost / 2 (toward zero); heroes, allies and neutrals get 0. */
  upkeep: number[];                  // +0x22[4]
  xp: number[];                      // +0x26[4]
  power: number;                     // +0x2A short: sum of strength * 2 (main.c RecalcArmyStrength)
  status: number;                    // +0x2C byte; 0x10 = embarked
  fortify: number;                   // +0x2D
  mp: number;                        // +0x2E
  originOwner: number;               // +0x2F
  moved: number;                     // +0x30
  heroLevel: number;                 // +0x31
  female?: boolean;                  // a hero's gender (gs+0x594 by hero slot); absent in older saves
  orders: number;                    // +0x32 (1 = has a stored destination)
  dest: Point;                       // +0x34/+0x36, -1/-1 = none
  medals: number[];                  // +0x38/+0x39 nibbles per slot (main.c GetMedals), 0..4
  items: number[];                   // +0x3A[4]
  visited: boolean;                  // sArmyVisited / the original's unit flag 0x200 (Next Group)
  /** +0x11: the group tag (main.c StackCommitGroups writes 1..8, 0 = no group); records on a tile
   *  with the same nonzero tag are selected together (PPC FUN_10055c64). */
  group: number;
  /** A vectored unit on its way (main.c: off the map at -1/-1, stage 'e' then 'f' in +0x30, the
   *  destination in +0x31, the origin city in +0x27; ProcessVectorTransit lands it). */
  transit?: { stage: 'e' | 'f'; dst: number; org: number };
  /** The original's unit status bit 1 CLEARED (Orders > Defend, PPC FUN_1005641c); Next Group
   *  (FUN_100559ac) passes over such records. New units have the bit set (false here). */
  defending: boolean;
  /** The temples that blessed each unit (PPC FUN_10052900: the unit status word's bits 2 / 4 / 8 /
   *  0x10, one per temple of the first four in the site table): bit k*4 + rank for slot k (main.c
   *  TryTempleBlessing's ext+0x3500 short). Absent = none. The computer's blessings stay in its
   *  order word (aiRoam aiBlessedAt). */
  blessed?: number;
}

/** sCityData (stride 0x20) + the ext city record (ext+0x24C + i*0x5C): cities first, then sites. */
export interface City {
  x: number; y: number; name: string;
  owner: number;                     // +4: 0..7, 0x0F neutral, 0xFF for sites
  defence: number;                   // +6
  income: number;                    // +8
  sType: number;                     // +0x17: 0 city, 1 capital, >=2 site (main.c site types)
  slots: number[];                   // ext+0x06[4], -1 = empty
  slotTurns: number[];               // ext+0x40[4]
  slotStrength: number[];            // ext+0x44[4]
  slotMove: number[];                // ext+0x48[4]
  slotCost: number[];                // ext+0x4C[4]
  attackedBy: number;                // ext+0x50 (the original's city+0x30): bit p = side p attacked it (FUN_1002d93c)
  origin: number;                    // city+0x0A: the side it was last taken from, 0x0F when it was not
  production: number;                // ext+0x02 unit type, -1 idle
  /** ext+0x3E: the city its production is vectored to (-1 / unset none; main.c AIVectorTo,
   *  PPC FUN_1004a854 sends the new unit into transit). */
  vector?: number;
  progress: number;                  // ext+0x58 turns left
  flags: number;                     // ext+0x5A: 0x08 port, 0x10 tower, 0x20 temple
  /** site-only fields (+0x0C kind, +0x0E ally rank, +0x10 item, +0x1A guardian, +0x1C hard,
   *  +0x1D searchable, +0x1E visited) */
  site: Record<string, number>;
}

export interface Player {
  name: string;
  alive: boolean;                    // gs+0x138
  human: boolean;                    // gs+0xD0 (0 human)
  level: number;                     // gs+0xC0
  gold: number;                      // gs+0x186 + p*0x14
  capital: Point;                    // pstat +4/+6
  home: Point;                       // pstat +0x0E/+0x10
  notoriety: number;                 // gs+0x1122
  heroGender: number;                // gs+0x594 (0 male, 1 female), last hired hero
  nextRef: Point;                    // Next Group reference (FUN_100558f8: the capital at turn start)
  off?: boolean;                     // gs+0xC0 = 6: not in this game
  enhanced?: boolean;                // gs+0xf0, set by Game Settings (absent: the scenario's flag)
  observe?: boolean;                 // gs+0x148: the computer side's moves are shown
}

/** One front, the original's 0x5C bytes at block+0x24c (main.c AIFront). */
export interface AIFront {
  active: number;            // +0x00
  targetPlayer: number;      // +0x02
  staging: number;           // +0x04
  feeders: number[];         // +0x06, length 4
  targets: number[];         // +0x0e, length 6
  targetDist: number[];      // +0x26, length 6
  targetNeigh: number[];     // +0x32, length 6
  stacks: number[];          // +0x3e, length 4
  visited: number[];         // +0x46, length 6
  minMoves: number;          // +0x58
  flags: number;             // +0x5a
}

/** Per side, the original's _DAT_3be00000 (main.c AIBlock). role/turnsOwned/cflags/unitCount/poolCount
 *  are 140 long: the remake's AI_MAX_CITIES, because city records run to 139. */
export interface AIBlock {
  inited: boolean;
  rolesPassCount: number;
  ownCities: number; enemyCities: number; neutralCities: number; enemyUnexplored: number;
  pPersonality: number;
  flags: number;
  heroCount: number;
  lastBoughtType: number;
  releasedFlyers: number;
  boughtCount: number;
  biasA: number; biasB: number; biasC: number; biasD: number;
  winSamples: number;
  releasedLand: number; releasedOther: number;
  pRaze: number; pPillage: number; pSack: number; pMulCity: number;
  pLv0: number; pLv1: number; pLv2: number; pHuman: number; pPoor: number;
  allyHumans: number;
  minSlotStr: number; clsAcnt: number; clsBcnt: number; clsCcnt: number;
  warlordRaze: number;
  dominancePct: number;
  questCity: number;
  passive: number;
  frontCount: number;
  /** main.c AITurnTotals: PlayerIncome / PlayerUpkeep fixed for this computer turn. */
  incomeAt: number;
  upkeepAt: number;
  role: number[];
  turnsOwned: number[];
  cflags: number[];
  unitCount: number[];
  poolCount: number[];
  fronts: AIFront[];
  /** [field][attacker], field = heroes, units, battles, wins, cityBattles, cityWins. */
  battleMem: number[][];
}

/** Per army record (main.c AIOrder): the original's orders word, not Army.orders. */
export interface AIOrder {
  type: number;              // 0 none, 1 city, 2 item, 3 ruin, 4 free-roam
  target: number;
  front: number;             // front id + 1, 0 = none
  home: number;
  group: number;
  flags: number;
  destX: number; destY: number;
}

/** One entry of the original's path cache (PPC FUN_100424e4 family, main.c sPathCache): 0xd6
 *  bytes {state, mode, flags, src x/y, dest x/y, 200 directions (0xFF ends)}. */
export interface PathCacheEntry { state: number; mode: number; flags: number; sx: number; sy: number; dx: number; dy: number; dirs: number[] }

export type HeroOffer = { player: number; city: number; name: string; female: boolean; cost: number; initial: boolean };

/** What the engine waits for besides the hero offer (answerTreaty / answerVictory). */
export type Decision =
  | { kind: 'treaty'; armies: number[]; to: Point; owner: number }
  | { kind: 'victory'; city: number; who: string; lines: [number, number]; enabled: boolean[]; def: number; questIn?: boolean }   // questIn: the quest hero attacked in the battle
  | { kind: 'peace' };

/** One line of the Production report: kind 0 a vectored unit arrived, 1 one was made and sent on,
 *  2 one was made here. from / to are city indices; to -2 is the side's Standard. */
export interface Produced { kind: 0 | 1 | 2; type: number; from: number; to: number }

export interface GameItem { name: string; type: number; value: number; status: number; carrier: number; x: number; y: number }

export interface GameState extends RngState {
  scenario: string;                  // scenarios.json `file`
  turn: number;                      // gs+0x136
  current: number;                   // gs+0x110
  order: number[];                   // gs+0x164
  orderIndex: number;                // gs+0x174
  options: Options;
  greatest: boolean;                 // gs+0x116
  players: Player[];                 // 8
  cities: City[];                    // cities, then sites
  cityCount: number;                 // number of real cities (Erythea 80)
  armies: Army[];                    // <= MAX_ARMIES records
  tileFlags: Uint8Array;             // MAP byte 1 per tile (owner nibble, 0x10 army, 0x20, 0x80 anchor)
  tiles: Uint8Array;                 // MAP byte 0 per tile (112 wide): Raze changes it
  roadFlags: Uint8Array;             // RD byte per tile (bits 5-7; bits 0-4 never change)
  fogExplored: Uint8Array;           // 8 x 2184 bytes (main.c:1315 FogSetBit layout)
  fogVisible: Uint8Array;            // 8 x 2184 bytes
  items: GameItem[];                 // gs+0xD12, 22 records
  /** The signposts once one has been changed (signposts.ts); until then the scenario's. */
  signs?: { x: number; y: number; line1: string; line2: string }[];
  fightOrder: number[];              // gs+0x60C = SCN+0x60B, 9 rows x 29 (row 8 = defaults); lower fights first
  lastAttTypes: number[];            // 0x40850028: the last battle's attackers' types in fight order (8)
  pending: HeroOffer | null;         // a decision the engine waits for (answerHero)
  decision: Decision | null;         // the treaty question / the Victory choice
  /** gs+0x1582: 8x8 diplomacy bytes (bits 0-1 the effective state: 0 Peace, 1 Hostile, 2 War;
   *  bits 2-3 the proposed one). main.c:8240: all Peace with Diplomacy on, else all War. */
  diplomacy: Uint8Array;
  /** The 20-slot path cache (main.c sPathCache); cleared only at start-up, save and load. */
  pathCache: PathCacheEntry[];
  /** The overview's hill/mountain pixel pool: 256 x Dice(1,3,1) values 2..4 (PPC FUN_10063af8's
   *  local table), rolled from the game stream when the scenario loads, before Begin Game
   *  (newGame). Kept so the overview replays and survives save/load. */
  hillPool: number[];
  /** gs+0x1422: each side's history lines of the round (PPC FUN_10038c60; history.ts). */
  historyLines: HistorySide[];
  /** The rounds' history records (PPC FUN_10038890; history.ts). */
  history: HistoryRound[];
  /** Eight AI blocks (main.c sAIBlocks). Uninited until that side's first computer turn. */
  ai: AIBlock[];
  /** Parallel to armies (main.c sAIOrd). Shifted by removeArmy. */
  aiOrders: AIOrder[];
  /** city+0x2f, the computer sides' zones (main.c sAIOrigOwner): 140 slots, claimed at Begin Game
   *  (PPC FUN_1001db60, init.ts aiSetupZones); 0x0F where the slot is not a real city or no one's.
   *  A save from before the zones has aiOrigValid false and takes the owners on the first computer
   *  turn (main.c AIOrigEnsure). */
  aiOrig: number[];
  aiOrigValid: boolean;
  /** main.c sAIAllyFlag (DAT_40820014): allyHumans copied on each computer turn, before step 0. */
  aiAllyFlag: number[];
  /** The AI's city neighbour table (PPC _DAT_2c030000): 140 rows x 6 of neighbour city
   *  indices (0xFF none) and path distances. Built once per game by aiTurn's step 0
   *  (FUN_1000c7b4). */
  nbIdx: number[];
  nbDist: number[];
  nbValid: boolean;
  /** main.c sAIExpandLastTarget / sAIExpandLastCity (FUN_10018800's statics): the last expansion
   *  target and the city it went from, shared by every computer side; unset = -1 / -1. */
  aiExpandLast?: { target: number; city: number };
  /** gs+0x15e, the dominance flag: set at a round end (PPC FUN_1003d094) when the one living
   *  human holds more than half the cities and more than the strongest computer side plus an
   *  eighth of them; from then on FUN_10032a24 offers no hero to anyone. Cleared only by a new
   *  game (FUN_1003c368). Absent in older saves (= 0). */
  dominance?: boolean;
  /** gs+0x1142 + p*0xC, the quest records (src/engine/quests.ts); absent until a side first
   *  takes a quest (older saves load without it). */
  quests?: QuestRec[];
  /** The game has stopped: 'noHuman' when the last human side fell (the original lets the
   *  computer sides play on: milestone 4). */
  over: 'noHuman' | 'won' | null;
  /** The winning side (gs+0x15c set), once over is 'won'. */
  winner?: number;
  /** gs+0x160: the computer sides' Offer of Peace has been made. */
  offerMade?: boolean;
  /** The current human side's production report, made at its turn start (FUN_1004a854). */
  produced?: Produced[];
  /** History > Triumphs, 8 x 8 x 5 counters (engine triumphs.ts). */
  triumphs?: number[];
}
