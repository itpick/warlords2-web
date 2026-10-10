// A new game: the state the original shows when the turn-1 banner appears.
//
// The order follows the original's Begin Game (PPC FUN_1003c838 turn order, FUN_1003d4dc,
// FUN_1003c368: FUN_1003956c ruins and items, FUN_1003c068 owners / Quick Start / FUN_1003b9f8
// slot stats, FUN_1002cbbc starting units, the notoriety dice), with the C remake's GameInit
// (main.c GameInit), ShowGameSetup's Begin Game write, FinalizeCitySlots and
// RefreshInitialArmyStats as the transliterated code. The C remake runs GameInit when the picker
// loads the scenario, before Game Setup; the original initialises after Begin Game, so the
// setup's options and sides apply here before any Random() call.
import type { World } from '../data/world';
import { scnCities, scnSides, scnSites, scnStandardNames, tileByte1, MAP_H, MAP_W, T } from '../data/scenario';
import { NAVY, S, SCOUTS } from '../data/units';
import type { Level, SetupState } from './setup';
import type { Applied, GameEvent } from './commands';
import type { City, GameItem, GameState, Player } from './state';
import { dice } from './rng';
import { EMPTY, NEUTRAL, newArmy, recalcArmyStrength } from './armies';
import { FOG_BYTES_PER_PLAYER, fogAllKnown, fogUpdatePlayer } from './fog';
import { newPathCache } from './move';
import { advanceToNextPlayer, beginHumanTurn } from './turn';
import { blankAIAllyFlag, blankAIBlocks, blankAIOrig, initAIBlock } from './ai';
import { unitTableSync } from './unitTable';
import { blankNbDist, blankNbIdx } from './aiNb';
import { blankHistoryLines } from './history';
import { ITEM_ST_NONE, ITEM_ST_RUIN } from './heroes';
import { citySlotStat, slotUpkeep, typeStat } from './production';
import { processStartOfTurn, techFlag } from './turnstart';
import { scenarioTiles, terrainAt } from './terrain';

// main.c SITE_* (site+0x0C kind)
export const SITE_EMPTY = 0, SITE_TEMPLE = 1, SITE_ITEM = 2, SITE_SAGE = 3, SITE_GOLD = 4, SITE_ALLIES = 5;
const ITEM_TYPE_COMMAND = 2, ITEM_TYPE_FLYING = 5, ITEM_TYPE_MOVEMENT = 6, ITEM_TYPE_FLAT_PLUS = 8;
const GAME_ITEM_COUNT = 22;
const FIGHT_ORDER_OFS = 0x60b;       // gs+0x60C = SCN+0x60B (the 1-byte SCN/gs shift): 9 rows x 29

/** FUN_1000a884: the Euclidean distance, truncated. */
function dist(x1: number, y1: number, x2: number, y2: number): number {
  const dx = x1 - x2, dy = y1 - y2;
  return Math.trunc(Math.sqrt(dx * dx + dy * dy));
}

// main.c IsSpecialItemTV (FUN_1003956c): movement, flying, command > 1, standard
export function isSpecialItem(type: number, value: number): boolean {
  return type === ITEM_TYPE_MOVEMENT || type === ITEM_TYPE_FLYING || (type === ITEM_TYPE_COMMAND && value > 1) || type === ITEM_TYPE_FLAT_PLUS;
}

/** gs+0xC0 level word (PPC FUN_1005a6ac): Knight 0, Lord 1, Warlord 2; a human side carries 2. */
function levelWord(l: Level): number {
  return l === 'lord' ? 1 : l === 'warlord' || l === 'human' ? 2 : 0;
}

function newCity(x: number, y: number, name: string): City {
  return {
    x, y, name, owner: NEUTRAL, defence: 0, income: 0, sType: 0,
    slots: [-1, -1, -1, -1], slotTurns: [0, 0, 0, 0], slotStrength: [0, 0, 0, 0], slotMove: [0, 0, 0, 0], slotCost: [0, 0, 0, 0],
    production: -1, progress: -1, flags: 0, attackedBy: 0, origin: 0x0f, site: {},
  };
}

/** Where `seed` is taken (M2 ledger, M3 entry criterion b). 'launch' (the app): randSeed when the
 *  scenario loads; with the voice on, the helmet's 'vbegin' blink counter (FUN_10092c5c(1) from
 *  FUN_1005a6ac: Dice(1,30,10)) comes first, and on a map without its own overview (PICT 10001)
 *  the overview's hill pool (PPC FUN_10063af8) before it. 'begin' (the lockstep against the C
 *  remake): randSeed at the remake's BeginNewGame entry, after both; a pool comes from a scratch
 *  stream with the same seed (overview pixels only). `voice` also gates the helmet's turn
 *  comments (GameState.voice). */
export type NewGameOptions = { from?: 'launch' | 'begin'; voice?: boolean };

/** Builds the new game and runs the first turn up to the free hero offer. Events: the turn-1
 *  banner and the hero offer, which waits in `state.pending` for answerHero. */
export function newGame(w: World, setup: SetupState, seed: number, opts: NewGameOptions = {}): Applied {
  const scn = w.scenario.scn;
  const sides = scnSides(scn);
  const s: GameState = {
    rng: seed, rngCalls: 0, scenario: w.scenario.file, turn: 1, current: 0,
    order: [0, 1, 2, 3, 4, 5, 6, 7], orderIndex: 0, options: { ...setup.options }, greatest: setup.greatest,
    players: [], cities: [], cityCount: 0, armies: [],
    tileFlags: new Uint8Array(MAP_W * MAP_H), roadFlags: new Uint8Array(MAP_W * MAP_H),
    fogExplored: new Uint8Array(8 * FOG_BYTES_PER_PLAYER), fogVisible: new Uint8Array(8 * FOG_BYTES_PER_PLAYER),
    items: [], fightOrder: [], lastAttTypes: [0, 0, 0, 0, 0, 0, 0, 0], pending: null, decision: null,
    diplomacy: new Uint8Array(64), pathCache: [], hillPool: [], over: null,
    ai: blankAIBlocks(), aiOrders: [], aiOrig: blankAIOrig(), aiOrigValid: false, aiAllyFlag: blankAIAllyFlag(),
    nbIdx: blankNbIdx(), nbDist: blankNbDist(), nbValid: false,
    historyLines: blankHistoryLines(), history: [],
    tiles: scenarioTiles(w.scenario),
    voice: opts.voice ?? true, voiceLevel: Array<number>(8).fill(0), voiceMood: Array<number>(8).fill(0),
  };
  // main.c:8240 (68k CODE_117 FUN_00000ad2): every pair at Peace with Diplomacy on, else at War;
  // bits 2-3 the state, bits 0-1 its copy
  { const st = s.options.diplomacy ? 0 : 2; s.diplomacy.fill(((st & 3) << 2) | (st & 3)); }
  s.pathCache = newPathCache();

  // --- Sides: GameInit's alive flags (a real name; capital Y inside the map) and gold, with
  // ShowGameSetup's Begin Game write (human/computer, level words, Off sides dead).
  for (let p = 0; p < 8; p++) {
    const sd = sides[p]!, lv = setup.sides[p]?.level ?? 'off';
    const alive = sd.used && lv !== 'off' && sd.capY > 0 && sd.capY < MAP_H;     // gs+0x138
    const cap = { x: sd.capX, y: sd.capY };                                     // pstat[3], pstat[5]
    const pl: Player = {
      name: sd.name, alive,
      human: alive && lv === 'human',                                           // gs+0xD0 == 0
      level: alive ? levelWord(lv) : 0,                                         // gs+0xC0
      gold: alive ? sd.gold : 0,                                                // gs+0x186 (SCN+0x185 LE)
      capital: { ...cap }, home: { ...cap },                                    // pstat+4/6, +0x0E/0x10
      notoriety: 0, heroGender: 0, nextRef: { ...cap },
    };
    s.players.push(pl);
  }

  // --- The overview. The setup window draws it when it loads the scenario (PPC_0003 view 0xBD0
  // -> FUN_1005887c -> FUN_10057448 -> FUN_1002869c), before Begin Game. FUN_1002869c draws the
  // scenario's own PICT 10001 (every shipped scenario has one: World.overview) and rolls
  // nothing; only a map without one is built by FUN_100641d0 -> FUN_10063af8, whose hill pool
  // is 256 x Dice(1,3,1) before its tile loop (the original's Random() log of an Erythea game has
  // no FUN_10063af8 call: docs/2026-10-09-same-seed-ai.md in the decompile, fix 1). With 'begin'
  // a pool is from a scratch stream so the game RNG starts at BeginNewGame entry.
  const launch = (opts.from ?? 'launch') === 'launch';
  if (!w.overview) {
    const src = launch ? s : { rng: seed, rngCalls: 0 };
    for (let i = 0; i < 256; i++) s.hillPool.push(dice(src, 1, 3, 1));
  }
  if (launch && s.voice) dice(s, 1, 30, 10);           // FUN_10092c5c(1): the helmet's blink counter

  // --- The Start button (FUN_1005a6ac -> FUN_1000c67c): every side's computer block, sides 7..0
  // (FUN_10020ae8 -> FUN_10020640's three personality dice: a Knight 1d4 1d4 1d4, a Lord 1d4 1d4
  // 1d8, a Warlord and a human side 1d10 1d8 1d6), before the turn order and the sites: the
  // original's rolls 1-24 of an Erythea game. A human side gets a block too (the battle memory
  // FUN_1000dc4c keeps for every defender).
  for (let p = 7; p >= 0; p--) initAIBlock(s, p);

  // --- Turn order (PPC FUN_1003c838, before the rest of FUN_1003c368): 0..7, and with Random
  // Turns 20 swaps of two Dice(1,8,-1) picks (main.c uses Random()%8: X-1)
  if (s.options.randomTurns) {
    for (let k = 0; k < 20; k++) {
      const a = dice(s, 1, 8, -1), b = dice(s, 1, 8, -1);
      const t = s.order[b]!; s.order[b] = s.order[a]!; s.order[a] = t;
    }
  }
  s.orderIndex = 0;                                                             // gs+0x174

  // --- The first side (PPC FUN_1003d4dc, main.c BeginNewGame): the first living side in the
  // order moves first, not necessarily the human; gs+0x110 is set here, before the rest of
  // FUN_1003c368 (the starting units read the current side's flag gs+0xf0)
  for (let i = 0; i < 8; i++) {
    const p = s.order[s.orderIndex]!;
    s.current = p;                                                              // gs+0x110
    s.orderIndex++;                                                             // gs+0x174 (> 7: gs+0x118)
    if (s.players[p]!.alive) break;                                             // gs+0x138
  }

  // --- Fight order (gs+0x60C): the SCN's 9 rows of 29 (row 8 = the defaults). main.c writes
  // 0..28 into every row; the original keeps the scenario's table.
  for (let i = 0; i < 9 * 29; i++) s.fightOrder.push(scn[FIGHT_ORDER_OFS + i]!);

  // --- Cities (main.c GameInit "Rebuild city records"; owners as FUN_1003c068 sets them: a living
  // side's capital is its own, every other city neutral)
  const scnC = scnCities(scn);
  s.cityCount = scnC.length;
  for (let i = 0; i < scnC.length; i++) {
    const c = scnC[i]!, city = newCity(c.x, c.y, c.name);
    for (let j = 0; j < 8; j++) {
      const pl = s.players[j]!;
      if (pl.alive && c.x === pl.capital.x && c.y === pl.capital.y) { city.owner = j; break; }
    }
    city.defence = c.defence;                                                   // +6 (SCN +0x14)
    city.income = c.income;                                                     // +8 (SCN +0x2A)
    // PPC FUN_1003b9f8: type 5 (Navy) leaves every city's slots, and one pass closes the gaps
    // (an original Erythea save: Mirea 01 04 05 0a -> 01 04 0a ff)
    const sl = c.slots.map(t => (t === NAVY ? -1 : t));
    for (let k = 0; k < 4; k++) {
      if (sl[k] !== -1) continue;
      for (let j = k; j < 3; j++) sl[j] = sl[j + 1]!;
      sl[3] = -1;
    }
    city.slots = sl;                                                            // ext+0x06
    // 68k CODE_072 / PPC FUN_10048c90: defence from the filled slot count
    city.defence = sl.filter(t => t >= 0).length >= 3 ? 2 : 1;
    // ports: a Water (2) or Sea (9) tile among the 8 neighbours (ext+0x5A 0x08)
    for (const [dx, dy] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]] as const) {
      const nx = c.x + dx, ny = c.y + dy;
      if (nx < 0 || nx >= MAP_W || ny < 0 || ny >= MAP_H) continue;
      const tt = scn[0x710 + w.scenario.map[ny * 0xe0 + nx * 2]!]!;
      if (tt === T.WATER || tt === T.SEA) { city.flags |= 0x08; break; }
    }
    s.cities.push(city);
  }

  // --- Sites (main.c GameInit "Load ruins/temples": SCN type -> sType {0,2,3,4,3,5,3})
  const gsTypeMap = [0, 2, 3, 4, 3, 5, 3];
  for (const r of scnSites(scn)) {
    if (s.cities.length >= 139) break;
    if (r.x <= 0 || r.y <= 0 || r.x >= MAP_W || r.y >= MAP_H) continue;
    const site = newCity(r.x, r.y, r.name);
    site.owner = 0xff;                                                          // no owner
    site.sType = r.type >= 1 && r.type <= 6 ? gsTypeMap[r.type]! : 4;
    site.progress = 0;                                                          // ext+0x58 (non-city)
    s.cities.push(site);
  }

  // --- Capitals (main.c GameInit: the first city each side owns; a side without one is out)
  for (let p = 0; p < 8; p++) {
    const pl = s.players[p]!;
    const ci = s.cities.findIndex((c, i) => i < s.cityCount && c.owner === p && c.sType === 0);
    if (ci >= 0) {
      const c = s.cities[ci]!;
      pl.capital = { x: c.x, y: c.y }; pl.home = { x: c.x, y: c.y }; pl.nextRef = { x: c.x, y: c.y };
    } else if (pl.alive) {
      pl.alive = false; pl.human = false; pl.level = 0; pl.gold = 0;   // FUN_1003c368: no capital -> out
    }
  }

  ruinsAndItems(s, w);
  if (s.options.quickStart) quickStart(s);
  finalizeCitySlots(s, w);
  aiSetupZones(s, w);
  startingArmies(s, w);
  unitTableSync(s);                  // the starting units' unit-table indices, in creation order (FUN_1002cbbc)
  mapFlags(s, w);

  // --- Notoriety (PPC FUN_1003c368): Dice(1,8), +400 for a human side under "I am the Greatest"
  // (main.c RollDie(8): X-1).
  for (let p = 0; p < 8; p++) {
    const pl = s.players[p]!;
    pl.notoriety = dice(s, 1, 8, 0) + (s.greatest && pl.human ? 400 : 0);     // gs+0x1122
  }

  // --- Fog (main.c GameInit): every living side's sight around its armies
  if (!s.options.hiddenMap) fogAllKnown(s);
  for (let p = 0; p < 8; p++) if (s.players[p]!.alive) fogUpdatePlayer(s, p);

  // --- The first turn (main.c, after BeginNewGame: "First turn: income, turn splash, hero
  // hire"). A computer side first (the human is not first in the order): its slot is given back
  // and the turn passes on from it as at any turn end (AdvanceToNextPlayer: each side before the
  // human gets its start of turn and plays its turn 1, the M2 stub). The human first: its start of
  // turn, its slot already taken by the loop above. Then the banner and the free hero offer
  // (PPC FUN_10032a24: turn 1, free, at the capital; the name FUN_1003302c), as every human turn
  // begins (turn.ts beginHumanTurn).
  const events: GameEvent[] = [];
  const first = s.players[s.current]!;
  let human = true;
  if (!first.alive || !first.human) {
    if (s.orderIndex > 0) s.orderIndex--;
    human = advanceToNextPlayer(s, w, events);
  } else processStartOfTurn(s, w, s.current);
  if (human) beginHumanTurn(s, w, s.current, events);
  return { state: s, events };
}

/** main.c SiteFarFromCapitals (FUN_1003956c's test): no living side's capital within distance 15. */
function siteFar(s: GameState, site: City): boolean {
  for (const pl of s.players) {
    if (!pl.alive) continue;
    if (dist(pl.home.x, pl.home.y, site.x, site.y) < 15) return false;
  }
  return true;
}

/** Ruins, temples and items: PPC FUN_1003956c with FUN_10038fb8 (hidden sites) and FUN_10039180
 *  (item picks), as main.c GameInit ports it. Items come from World.items in the ITM order. */
function ruinsAndItems(s: GameState, w: World): void {
  const sites: number[] = [], used: boolean[] = [];
  for (let i = 0; i < s.cities.length && i < 139; i++) {
    const c = s.cities[i]!;
    if (c.sType < 2) continue;
    c.site = {
      kind: c.sType === 2 ? SITE_TEMPLE : SITE_EMPTY,  // +0x0C
      allyRank: 0,                                      // +0x0E
      item: 0xff,                                       // +0x10
      known: 0xff,                                      // +0x12
      guardian: 0,                                      // +0x1A
      hard: 0,                                          // +0x1C (hidden)
      searchable: 0,                                    // +0x1D
      visited: c.sType === 2 ? 0xff : 0,                // +0x1E
    };
    used.push(c.sType === 2);
    sites.push(i);
  }
  const n = sites.length;
  const p = Math.trunc(n * 2 / 10);
  const site = (k: number): City => s.cities[sites[k]!]!;

  // FUN_10038fb8: sites*3/10 random non-temple sites are hidden
  const nHidden = Math.trunc(n * 3 / 10);
  for (let k = 0; k < nHidden; k++) {
    let c: City, guard = 0;
    do { c = site(dice(s, 1, n, -1)); } while ((c.sType === 2 || c.site.hard) && ++guard < 10000);
    c.site.hard = 1;
    if (s.options.quests) c.site.known = 0;
  }

  // FUN_10039180(p): records 0-7 the Standards, 8-21 unique picks (special ones for 8..8+p-1)
  const names = scnStandardNames(w.scenario.scn);
  const pick: number[] = [];
  s.items = [];
  for (let r = 0; r < GAME_ITEM_COUNT; r++) {
    const it: GameItem = { name: '', type: 0, value: 0, status: ITEM_ST_NONE, carrier: -1, x: 0, y: 0 };
    if (r < 8) { it.name = names[r]!; it.type = ITEM_TYPE_FLAT_PLUS; it.value = 0; }
    s.items.push(it);
    pick.push(-1);
  }
  for (let r = 8; r < GAME_ITEM_COUNT; r++) {
    let c = 0, ok = false, guard = 0;
    while (!ok && ++guard < 20000) {
      c = dice(s, 1, w.items.length, -1);
      ok = !pick.slice(0, r).includes(c);
      if (!ok) continue;
      const sp = isSpecialItem(w.items[c]!.type, w.items[c]!.value);
      ok = r < p + 8 ? sp : !sp;
    }
    pick[r] = c;
    const it = s.items[r]!;
    it.name = w.items[c]!.name; it.type = w.items[c]!.type; it.value = w.items[c]!.value;
  }

  // item placement: k = min(2d3+1, p); N = min(22, sites/3 + 1d5-3 + 8)
  let k = dice(s, 2, 3, 1);
  if (k > p) k = p;
  let nItems = Math.trunc(n / 3) + dice(s, 1, 5, -3) + 8;
  if (nItems > GAME_ITEM_COUNT) nItems = GAME_ITEM_COUNT;
  for (let r = 8; r < nItems && n > 0; r++) {
    const it = s.items[r]!;
    const special = isSpecialItem(it.type, it.value) ? 1 : 0;
    if (!(r < k + 8 || r >= p + 8)) continue;                   // status 0: out of the game
    let tries = 0, si = 0, found = false;
    do {
      tries++;
      si = dice(s, 1, n, -1);
      if ((site(si).site.hard ? 1 : 0) === special) {
        if (!used[si]) { used[si] = true; found = true; }
        if (tries > 100) break;                                  // stays status 0
      }
    } while (!found);
    if (tries < 101) {
      const c = site(si);
      it.status = ITEM_ST_RUIN;                                  // +0x16
      it.carrier = sites[si]!;                                   // +0x18: the site
      it.x = c.x; it.y = c.y;                                    // +0x1A, +0x1C
      c.site.kind = SITE_ITEM;
      c.site.item = r;
    }
  }

  // fixed rewards for the other sites
  const kFar = [SITE_SAGE, SITE_GOLD, SITE_ALLIES, SITE_SAGE, SITE_GOLD];
  const kNear = [SITE_SAGE, SITE_GOLD, SITE_ALLIES];
  const kHard = [SITE_ALLIES, SITE_ALLIES, SITE_GOLD];
  for (let q = 0; q < n; q++) {
    if (used[q]) continue;
    const c = site(q);
    if (!c.site.hard) c.site.kind = siteFar(s, c) ? kFar[dice(s, 1, 5, -1)]! : kNear[dice(s, 1, 3, -1)]!;
    else c.site.kind = kHard[dice(s, 1, 3, -1)]!;
    used[q] = true;
  }

  // guardians and ally ranks (FUN_10038d8c's lists, resolved at search time)
  for (let q = 0; q < n; q++) {
    const c = site(q);
    if (c.sType === 2) continue;                                 // temple: none
    if (c.site.kind === SITE_ALLIES) {
      if (!c.site.hard) {
        if (siteFar(s, c)) c.site.allyRank = 4 + dice(s, 1, 3, -1);   // FUN_1003956c: Dice(1,3,-1) into the far list
        else { dice(s, 1, 2, -1); c.site.allyRank = 0xff; }
      } else c.site.allyRank = dice(s, 1, 4, -1);
    } else c.site.guardian = dice(s, 1, 9, 0);
    c.site.searchable = 1;
  }
}

/** main.c AssignCityOwner (PPC FUN_1004f438): the owner, its tiles' owner nibble, no production. */
function assignCityOwner(s: GameState, ci: number, owner: number): void {
  const c = s.cities[ci]!;
  c.owner = owner;
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const tx = c.x + dx, ty = c.y + dy;
      if (tx >= 0 && tx < MAP_W && ty >= 0 && ty < MAP_H) s.tileFlags[ty * MAP_W + tx] = (s.tileFlags[ty * MAP_W + tx]! & 0xf0) | (owner & 0x0f);
    }
  c.production = -1; c.progress = 0;                             // ext+0x02, ext+0x58
  // (vectoring is not modelled in M2: ext+0x3E and the vectors aimed at the city)
}

/** PPC FUN_1001db60 (Begin Game: FUN_1003c368 -> FUN_10025f2c, after FUN_1003c068 and before the
 *  starting units FUN_1002cbbc; main.c AISetupZones): the computer sides' zones, city+0x2f (the
 *  replica's aiOrig). Every slot starts 0x0F (FUN_1001d15c copied the scenario's owner byte, 0x0F
 *  in every shipped scenario, when it loaded). Each living side's capital city (FUN_1002be50) is
 *  its own; the computer sides, or with none but some human every living side but the best of one
 *  Dice(1,100,0) each (sides 7..0, a strictly higher roll wins), then take the unclaimed cities
 *  round-robin from the highest such side: each the unclaimed city still on a city tile nearest to
 *  where it stands (FUN_1001da40: cities last to first, strict '<', FUN_1000a884), then
 *  Dice(1,10,-1) < 5 back to its capital, else at the city taken. (The 'AI  ' 10000 resource the
 *  function loads first is in every shipped scenario: no music, no roll; the neighbour table it
 *  then builds is aiNb's, built at the first computer turn.) */
export function aiSetupZones(s: GameState, w: World): void {
  const orig = blankAIOrig();
  const n = Math.min(s.cityCount, orig.length);
  const from = s.players.map(pl => ({ ...pl.capital }));
  const flag = [0, 0, 0, 0, 0, 0, 0, 0];
  let nHuman = 0, nComp = 0;
  for (let p = 7; p >= 0; p--) {
    const pl = s.players[p]!;
    if (!pl.alive) continue;
    if (pl.human) nHuman++; else { flag[p] = 1; nComp++; }
    for (let ci = 0; ci < n; ci++) {
      const c = s.cities[ci]!;
      if (c.sType >= 2 || from[p]!.x - c.x < 0 || from[p]!.x - c.x > 1 || from[p]!.y - c.y < 0 || from[p]!.y - c.y > 1) continue;
      orig[ci] = p;
      break;
    }
  }
  if (nComp === 0 && nHuman !== 0) {
    let bestP = -1, bestR = 0;
    for (let p = 7; p >= 0; p--) {
      if (!s.players[p]!.alive) continue;
      flag[p] = 1;
      const r = dice(s, 1, 100, 0);
      if (bestP === -1 || bestR < r) { bestR = r; bestP = p; }
    }
    if (bestP !== -1) flag[bestP] = 0;
  }
  let p = 7;
  while (p >= 0 && !flag[p]) p--;
  if (p >= 0) {
    for (let guard = 0; ; ) {
      let best = -1, bestD = 1000;
      for (let ci = n - 1; ci >= 0; ci--) {
        const c = s.cities[ci]!;
        if (c.sType >= 2 || orig[ci] !== 0x0f || terrainAt(s, w, c.x, c.y) !== T.CITY) continue;
        const d = dist(from[p]!.x, from[p]!.y, c.x, c.y);
        if (d < bestD) { best = ci; bestD = d; }
      }
      if (best < 0 || ++guard > 200) break;
      orig[best] = p;
      if (dice(s, 1, 10, -1) < 5) from[p] = { ...s.players[p]!.capital };
      else from[p] = { x: s.cities[best]!.x, y: s.cities[best]!.y };
      do { p = (p + 1) % 8; } while (!flag[p]);
    }
  }
  s.aiOrig = orig;
  s.aiOrigValid = true;
}

/** Quick Start (main.c GameInit; PPC FUN_1003c068): every neutral city is handed out round-robin,
 *  each side taking the neutral city nearest (FUN_1002bf64: truncated distance, first index on a
 *  tie) to its capital or, Dice(1,10,-1) < 5, to the city it took last. */
function quickStart(s: GameState): void {
  const from = s.players.map(pl => ({ ...pl.capital }));
  if (!s.players.some(pl => pl.alive)) return;
  let p = 0, guard = 0;
  while (!s.players[p]!.alive) p = (p + 1) % 8;
  for (;;) {
    let best = -1, bestD = 1000;
    for (let ci = 0; ci < s.cityCount; ci++) {
      const c = s.cities[ci]!;
      if (c.owner !== NEUTRAL) continue;
      const d = dist(from[p]!.x, from[p]!.y, c.x, c.y);
      if (d < bestD) { bestD = d; best = ci; }
    }
    if (best < 0 || ++guard > 200) break;
    assignCityOwner(s, best, p);
    if (dice(s, 1, 10, -1) < 5) from[p] = { ...s.players[p]!.capital };
    else from[p] = { x: s.cities[best]!.x, y: s.cities[best]!.y };
    do { p = (p + 1) % 8; } while (!s.players[p]!.alive);
  }
}

/** main.c FinalizeCitySlots + InitCitySlotStatsBase + JitterCitySlotStats (PPC FUN_1003b9f8): each
 *  filled slot takes its type's strength, turns, cost and moves (FUN_10049628), the slots are
 *  sorted stably by |stat 4| (FUN_100496c8), and every filled slot is jittered with Dice(1,100). */
function finalizeCitySlots(s: GameState, w: World): void {
  const st = (t: number, k: number) => w.units[t]!.stats[k]!;
  for (let ci = 0; ci < s.cityCount; ci++) {
    const c = s.cities[ci]!;
    // InitCitySlotStatsBase / SetCitySlotBase: (unsigned char)UnitStatLE
    for (let k = 0; k < 4; k++) {
      const t = c.slots[k]!;
      if (t < 0) { c.slotStrength[k] = c.slotTurns[k] = c.slotCost[k] = c.slotMove[k] = 0; continue; }
      c.slotStrength[k] = st(t, S.STRENGTH) & 0xff;               // ext+0x44
      c.slotTurns[k] = st(t, S.TURNS) & 0xff;                     // ext+0x40
      c.slotCost[k] = (st(t, S.COST) << 24) >> 24;                // ext+0x4C (signed byte)
      c.slotMove[k] = st(t, S.MOVE) & 0xff;                       // ext+0x48
    }
    // FUN_100496c8: stable insertion sort of the filled slots by |stat 4|; the stats travel along
    let n = 0;
    while (n < 4 && c.slots[n]! >= 0) n++;
    const order = Array.from({ length: n }, (_, k) => k);
    for (let k = 1; k < n; k++) {
      const key = order[k]!, kc = Math.abs(st(c.slots[key]!, S.PRICE));
      let j = k - 1;
      while (j >= 0 && Math.abs(st(c.slots[order[j]!]!, S.PRICE)) > kc) { order[j + 1] = order[j]!; j--; }
      order[j + 1] = key;
    }
    const perm = <T>(a: T[]): T[] => [...order.map(k => a[k]!), ...a.slice(n)];
    c.slots = perm(c.slots); c.slotStrength = perm(c.slotStrength); c.slotTurns = perm(c.slotTurns);
    c.slotCost = perm(c.slotCost); c.slotMove = perm(c.slotMove);
  }
  // JitterCitySlotStats (FUN_1003b9f8's last pass; R = Dice(1,100))
  const d100 = () => dice(s, 1, 100, 0);
  for (let ci = 0; ci < s.cityCount; ci++) {
    const c = s.cities[ci]!;
    for (let k = 0; k < 4; k++) {
      if (c.slots[k]! < 0) break;
      let v: number;
      if (d100() < 10) {
        v = c.slotStrength[k]!;
        if (d100() < 60) { v++; if (v > 9) v = 9; } else { v--; if (v < 2) v = 1; }
        c.slotStrength[k] = v;
      }
      if (d100() < 20) {
        const r = d100();
        v = c.slotMove[k]!;
        if (r < 10) v += 4;
        else if (r < 60) v += 2;
        else if (r < 95) { v -= 2; if (v < 3) v = 2; }
        else { v -= 4; if (v < 3) v = 2; }
        c.slotMove[k] = v;
      }
      if (c.slotMove[k]! < 6) c.slotMove[k] = 6;
      if (d100() < 10) {
        const cost = c.slotCost[k]!;
        c.slotCost[k] = (((d100() < 60) ? cost - Math.trunc(cost / 4) : cost + Math.trunc(cost / 4)) << 24) >> 24;
      }
      if (d100() < 10) {
        v = c.slotTurns[k]!;
        if (d100() < 60) { v--; if (v < 2) v = 1; } else v++;
        c.slotTurns[k] = v;
      }
    }
  }
}

/** main.c BestCitySlotTypeW (PPC FUN_1001e794, 68k CODE_117 FUN_00000db4), weight set `set`
 *  (data+0xadd0/0xade0/0xadf0), over the city's OWN slot values (city+0x161a types, +0x161e turns,
 *  +0x1622 strength, +0x1626 moves), which at a new game are the army set's stats after
 *  FUN_1003b9f8's sort and jitter: str' = min(str + 2 with the current side's flag gs+0xF0, 9),
 *  +2 more when the type's stat 15 is 1; turns' = turns+1 below strength 3 (not for set 6), capped
 *  at 10; score = str'*sW + tW*(10 - turns') + move*mW/2; set 4 needs the flying flag (stat 16);
 *  slots 3..0, strict '>' (ties keep the later slot). Set 3 = 10/5/1. -1: none. (It read the
 *  SCN's own slot stats, which picked Light Cav. for Starfire where the original has Dwarves: the
 *  C remake's chooser, verified 8/8 on an original Erythea turn-1 save, reads the city's.) */
function bestCitySlotTypeW(s: GameState, w: World, ci: number, set: number): number {
  const kMoveW = [0, 1, 1, 1, 1, 1, 10, 0], kStrW = [0, 4, 10, 10, 10, 10, 1, 0], kTurnW = [0, 10, 10, 5, 5, 5, 10, 0];
  if (set < 0 || set > 7) return -1;
  const c = s.cities[ci]!, tech = techFlag(w, s.current & 7);
  let best = 0, type = -1;
  for (let k = 3; k >= 0; k--) {
    const t = c.slots[k]!;
    if (t < 0 || t >= 29) continue;
    let turns = (c.slotTurns[k]! << 24) >> 24, str = ((c.slotStrength[k]! << 24) >> 24) + (tech ? 2 : 0);
    const move = (c.slotMove[k]! << 24) >> 24;
    if (str > 9) str = 9;
    if ((typeStat(w, t, S.SPECIAL) & 0xff) === 1) str += 2;
    if (set !== 6 && str < 3) turns++;
    if (turns > 10) turns = 10;
    if (set === 4 && (typeStat(w, t, S.FLY) & 0xff) === 0) continue;
    const score = ((str * kStrW[set]! + kTurnW[set]! * (10 - turns) + Math.trunc((move * kMoveW[set]!) / 2)) << 16) >> 16;
    if (score > best) { best = score; type = t; }
  }
  return type;
}

/** One record of `count` units of `type` on the city's anchor tile, with the stats the original's
 *  FUN_1004a5f0 gives (main.c SpawnCityUnits + RefreshInitialArmyStats + StartingUnitsFromSlots):
 *  the slot's strength (+2, cap 9, with the current side's flag gs+0xf0) and moves, the slot upkeep.
 *  A side's units start with 0 current moves (FUN_1002cae8); neutral ones with their moves,
 *  fortified (+0x2D = 3). */
function spawnCityUnits(s: GameState, w: World, ci: number, owner: number, type: number, count: number): void {
  if (s.armies.length >= 100) return;
  const c = s.cities[ci]!, a = newArmy();
  count = Math.max(1, Math.min(4, count));
  a.x = c.x; a.y = c.y;
  a.owner = owner; a.originOwner = owner;                        // +0x15, +0x2F
  a.sprite = w.units[type]?.id ?? type;                          // +0x14
  let str = citySlotStat(s, w, ci, type, 0);
  if (techFlag(w, s.current)) { str += 2; if (str > 9) str = 9; }
  const mv = citySlotStat(s, w, ci, type, 3);
  for (let k = 0; k < count; k++) {
    a.types[k] = type;
    a.baseMove[k] = mv;
    a.strength[k] = str;
    a.upkeep[k] = slotUpkeep(s, w, ci, type);
  }
  recalcArmyStrength(a);
  if (owner === NEUTRAL) { a.mp = typeStat(w, type, 3); a.fortify = 3; }   // RefreshInitialArmyStats: min type moves
  else a.mp = 0;
  s.armies.push(a);
}

/** The starting units and garrisons: PPC FUN_1002cbbc (main.c GameInit, 68k FUN_00000be0), ONE
 *  pass over the cities from the last to the first. For each city with no army on it:
 *    neutral: Neutral Cities (gs+0x11A) 0 -> the standard 0x0B garrison, no roll; else
 *      k = min(Dice(1,4, ns-2), 3);
 *    owned: k = 3, no roll;
 *  then n = Dice(1,4,0) units with Quick Start (gs+0x128), else 1, of the city's best slot under
 *  weight set {1,6,2,3}[k] (FUN_1001e794); no scoring slot -> the 0x0B garrison instead.
 *  Stats as RefreshInitialArmyStats and StartingUnitsFromSlots leave them once the slots are final. */
function startingArmies(s: GameState, w: World): void {
  const kWeightSet = [1, 6, 2, 3];
  const ns = s.options.neutral;                                  // gs+0x11A
  for (let ci = Math.min(s.cityCount, 139) - 1; ci >= 0 && s.armies.length < 100; ci--) {
    const c = s.cities[ci]!;
    if (c.sType !== 0) continue;
    if (s.armies.some(a => a.x === c.x && a.y === c.y)) continue;
    let o = c.owner, k = 3, garrison = false;
    if (o < 0 || o >= 8) {
      o = NEUTRAL;
      if (ns === 0) garrison = true;
      else { k = dice(s, 1, 4, ns - 2); if (k > 3) k = 3; }
    }
    if (!garrison) {
      const n = s.options.quickStart ? dice(s, 1, 4, 0) : 1;
      const t = k >= 0 && k < 4 ? bestCitySlotTypeW(s, w, ci, kWeightSet[k]!) : -1;
      if (t < 0) garrison = true;
      else spawnCityUnits(s, w, ci, o, t, n);
    }
    if (garrison) {
      // FUN_10021434: one strength-1 unit of standard type 0x0B, neutral, fortified
      const a = newArmy();
      a.x = c.x; a.y = c.y;
      a.owner = NEUTRAL; a.originOwner = NEUTRAL;
      a.sprite = w.units[SCOUTS]?.id ?? SCOUTS;
      a.types[0] = SCOUTS;
      a.baseMove[0] = typeStat(w, SCOUTS, 3) || 10;
      a.strength[0] = typeStat(w, SCOUTS, 0) || 3;
      recalcArmyStrength(a);
      a.mp = a.baseMove[0]!;    // SpawnCityUnits' 20, overwritten by RefreshInitialArmyStats (min moves)
      a.fortify = 3;            // +0x2D: garrisons are fortified
      s.armies.push(a);
    }
  }
}

/** main.c GameInit's map passes: the MAP owner byte and RD byte with the army (0x10), tower
 *  (0x20) and city-defended (RD 0x40) bits cleared; every city and site's tiles stamped with its
 *  owner nibble; every army's tile with its owner and 0x10. (FUN_1003956c also clears byte+1 0x40
 *  on each site tile.) */
function mapFlags(s: GameState, w: World): void {
  for (let y = 0; y < MAP_H; y++)
    for (let x = 0; x < MAP_W; x++) {
      s.tileFlags[y * MAP_W + x] = tileByte1(w.scenario, x, y) & 0xcf;
      s.roadFlags[y * MAP_W + x] = w.scenario.roads[y * MAP_W + x]! & 0xbf;
    }
  for (const c of s.cities) {
    const nib = c.owner >= 0 && c.owner < 8 ? c.owner : 0x0f;
    const n = c.sType < 2 ? 2 : 1;
    for (let dy = 0; dy < n; dy++)
      for (let dx = 0; dx < n; dx++) {
        const tx = c.x + dx, ty = c.y + dy;
        if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) continue;
        const o = ty * MAP_W + tx;
        s.tileFlags[o] = (s.tileFlags[o]! & 0xf0) | nib;
        if (c.sType >= 2) s.tileFlags[o] = s.tileFlags[o]! & ~0x40;
      }
  }
  for (const a of s.armies) {
    if (a.types[0] === EMPTY) continue;
    if (a.x < 0 || a.y < 0 || a.x >= MAP_W || a.y >= MAP_H) continue;
    const o = a.y * MAP_W + a.x;
    s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (a.owner < 8 ? a.owner : 0x0f);
  }
}
