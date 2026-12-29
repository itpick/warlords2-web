// The attack (PPC FUN_1002da54 DirectAttackStep, FUN_1002d93c the human's fight, FUN_1002f97c
// the result lines, main.c CaptureCityAt) and the treaty question (FUN_100300e8). The attackers
// fight standing on their own tile; only a win advances them (FUN_1002d3ac).
import type { World } from '../data/world';
import { MAP_W } from '../data/scenario';
import { HERO, S } from '../data/units';
import type { GameEvent, Line, MedalAward } from './commands';
import type { Decision, GameState, Point } from './state';
import { MAX_ARMIES } from './state';
import { EMPTY, NEUTRAL, cityAt, removeArmy } from './armies';
import { handle } from './registry';
import { dice } from './rng';
import { addHistoryLine } from './history';
import { terrainAt, tileAt } from './terrain';
import { applyBattle, awardMedal, battleRounds, battleValues, gatherBattle, shownType, type Battle, type BattleUnit } from './battle';
import {
  PMODE_FLYING, TERRAIN_COST, armyHasFlightItem, moveStackTo, moversMinMP, pathBuildStack, roadAt, unitFlies, unitNaval,
} from './move';
import { QUEST_RAZE, QUEST_STEAL_GOLD, questActive, questCheck, questHeroAttacked, questHeroOf, questNoteBattle, questRec } from './quests';
import { aiQuestAfterBattle } from './aiHeroes';

/** The owner of the army standing on the tile, else the city's, else 15 (no one). */
function tileOwner(s: GameState, to: Point): number {
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.x === to.x && a.y === to.y && a.types[0] !== EMPTY) return a.owner;
  }
  const ci = cityAt(s, to.x, to.y);
  if (ci >= 0) return s.cities[ci]!.owner;
  return NEUTRAL;
}

/** The city whose 2x2 holds the tile, or -1 (main.c PathCityIndexAt). */
const cityIndexAt = (s: GameState, to: Point): number => cityAt(s, to.x, to.y);

/** A record with a unit stands on the tile. */
function armyOn(s: GameState, to: Point): boolean {
  const n = Math.min(s.armies.length, MAX_ARMIES);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.x === to.x && a.y === to.y && a.types[0] !== EMPTY) return true;
  }
  return false;
}

/** The first attacking hero still alive, named off the surviving stack (Review Focus 13). */
function survivingHeroName(s: GameState, b: Battle): string | null {
  for (const u of b.att) {
    if (u.hp < 0 || u.type !== HERO) continue;
    const a = s.armies[u.rec];
    if (a && a.types[u.slot] === HERO) return a.name;
  }
  return null;
}

/** Display order: the dead first, in the order they fell, then the survivors in fight order. */
function sprites(s: GameState, side: BattleUnit[], deadSide: 0 | 1, kills: Battle['kills']): number[] {
  const dead = kills.filter(k => k.side === deadSide).map(k => k.type);
  const live = side.filter(u => u.hp >= 0).map(u => shownType(s, u));
  return [...dead, ...live];
}

const line = (dat: number, extra?: { name?: string; n?: number }): Line => ({ dat, ...extra });

/** FUN_1002f97c, the human's two result lines. `lines[i] === null` is a blank line. */
function resultLines(s: GameState, b: Battle, won: boolean, loot: number, hero: string | null): [Line | null, Line | null] {
  if (!won) return [line(752), null];
  if (b.city >= 0) {
    const city = hero !== null ? line(747, { name: hero }) : line(748);
    if (b.def.length === 0) return [line(743 + dice(s, 1, 4, -1)), city];
    return [city, loot > 0 ? line(753, { n: loot }) : null];
  }
  return hero !== null ? [line(749, { name: hero }), line(750)] : [line(751), null];
}

/** main.c CaptureCityAt, only when the previous owner is not the capturer. The previous owner's
 *  cities are counted before the owner changes. */
function capture(s: GameState, w: World, ci: number, capturer: number): number {
  const c = s.cities[ci]!;
  const prev = c.owner;
  if (prev === capturer) return 0;
  let prevCities = 0;
  for (let i = 0; i < s.cities.length; i++) if (s.cities[i]!.sType < 2 && s.cities[i]!.owner === prev) prevCities++;
  let loot = 0;
  if (prev !== NEUTRAL && prev >= 0 && prev < 8) {
    const gold = s.players[prev]!.gold;
    loot = Math.trunc((prevCities < 2 ? gold : Math.trunc(gold / prevCities)) / 2);
    if (loot < 0) loot = 0;
    const gain = s.players[capturer]!.gold + loot;
    s.players[capturer]!.gold = gain > 30000 ? 30000 : gain;
    const left = s.players[prev]!.gold - 2 * loot;
    s.players[prev]!.gold = left < 0 ? 0 : left;
    // city+0x0A, only when the previous owner is a side
    c.origin = c.origin === capturer ? 0x0f : prev;
  }
  c.owner = capturer;
  const ax = c.x, ay = c.y;
  for (let dy = 0; dy < 2; dy++)
    for (let dx = 0; dx < 2; dx++) {
      const o = (ay + dy) * MAP_W + (ax + dx);
      s.tileFlags[o] = (s.tileFlags[o]! & 0xf0) | (capturer & 0x0f);
    }
  c.production = -1;
  c.progress = -1;
  for (const a of s.armies) if (a.x === ax && a.y === ay) a.fortify = 0;
  // PPC FUN_1002e7d4 (PPC_0001.c:23458-23468): the old owner's units in transit (x == -1) whose
  // order word is type 1 with this city as the target are destroyed; a unit in vectoring transit
  // carries its destination there (main.c: stage 'e' / 'f' with this destination, the computer's
  // order type 1)
  if (prev >= 0 && prev < 8)
    for (let i = Math.min(s.armies.length, MAX_ARMIES) - 1; i >= 0; i--) {
      const a = s.armies[i]!;
      if (a.owner !== prev || a.x !== -1 || !a.transit || a.transit.dst !== ci) continue;
      if ((s.aiOrders[i]?.type ?? 0) !== 1) continue;
      removeArmy(s, w, i);
    }
  // 68k CODE_133: the vectors aimed at the captured city clear (production stays); no history line
  if (prev >= 0 && prev < 8) for (const o of s.cities) if (o.vector === ci) o.vector = -1;
  c.vector = -1;
  return loot;
}

/** After the advance: a flying or already embarked stack stays; on water or shore a record
 *  boards when it carries a unit that is not a ship, not a flier and not a hero with a flight
 *  item. Boarding sets status 0x10 and MP 0, after the cost was charged. */
function boardAfterBattle(s: GameState, w: World, movers: number[], to: Point, mode: number): void {
  if (mode === PMODE_FLYING) return;
  const type = terrainAt(s, w, to.x, to.y);
  if (type !== 2 && type !== 3) return;
  for (const i of movers) {
    const a = s.armies[i];
    if (!a || (a.status & 0x10) !== 0) continue;
    let boards = false;
    for (let k = 0; k < 4; k++) {
      const t = a.types[k]!;
      if (t === EMPTY || unitNaval(w, t) || unitFlies(w, t)) continue;
      if (t === HERO && armyHasFlightItem(s, i)) continue;
      boards = true;
    }
    if (boards) { a.status |= 0x10; a.mp = 0; }
  }
}

/** FUN_1002f97c's computer side (main.c CheckAndResolveCombat, `!humanAtt`): the attacker's
 *  line only — "%s has won the battle!" (747) for a surviving hero, else "%s, you are victorious!"
 *  / "%s, you have lost!" (756 / 758) with the side's name, "Neutrals are victorious!" / "have
 *  lost!" (757 / 759) for a neutral attacker. No dice. */
function computerLines(s: GameState, attSide: number, won: boolean, hero: string | null): [Line | null, Line | null] {
  if (won && hero !== null) return [line(747, { name: hero }), null];
  if (attSide >= 0 && attSide < 8) return [line(won ? 756 : 758, { name: s.players[attSide]!.name }), null];
  return [line(won ? 757 : 759), null];
}

/** main.c BreakTreaty (PPC FUN_100300e8): the attacker's treachery score grows by
 *  Dice(1,100)+100 from Peace, Dice(1,15)+10 from Hostile, and both directions become War. */
export function breakTreaty(s: GameState, me: number, them: number): void {
  if (me < 0 || me > 7 || them < 0 || them > 7 || me === them) return;
  const st = s.diplomacy[me * 8 + them]! & 3;
  if (st === 0) s.players[me]!.notoriety += dice(s, 1, 100, 0) + 100;
  else if (st === 1) s.players[me]!.notoriety += dice(s, 1, 15, 0) + 10;
  const war = (b: number) => (b & 0xf0) | (2 << 2) | 2;
  s.diplomacy[me * 8 + them] = war(s.diplomacy[me * 8 + them]!);
  s.diplomacy[them * 8 + me] = war(s.diplomacy[them * 8 + me]!);
  addHistoryLine(s, me, 8, me, them, '');                 // FUN_100300e8 -> FUN_10038c60
}

/** main.c AIBattleMemory (PPC FUN_1000dc4c), after every battle: the defending side's AI block
 *  (when inited) counts, per attacker, the heroes and units the attacker kept, the battle, a
 *  win without losses, and the same two for a city battle. No dice. */
export function aiBattleMemory(
  s: GameState, defOwner: number, attOwner: number, heroesLeft: number, unitsLeft: number,
  attUnits: number, cityBattle: boolean,
): void {
  if (defOwner < 0 || defOwner > 7 || attOwner < 0 || attOwner > 7) return;
  const b = s.ai[defOwner];
  if (!b || !b.inited) return;
  b.battleMem[0]![attOwner]! += heroesLeft;
  b.battleMem[1]![attOwner]! += unitsLeft;
  b.battleMem[2]![attOwner]! += 1;
  if (unitsLeft === attUnits) b.battleMem[3]![attOwner]! += 1;
  if (cityBattle) {
    b.battleMem[4]![attOwner]! += 1;
    if (unitsLeft === attUnits) b.battleMem[5]![attOwner]! += 1;
  }
}

/** The fight (FUN_1002d93c for a human mover, FUN_10030490 for a computer one: main.c
 *  CheckAndResolveCombat). Both: the attacked-by bit, the rounds, the dead removed, the defending
 *  AI's battle memory, the tower bit, the capture, the medal, the advance on a win. The human's
 *  result lines roll the fled-garrison line and the Victory choice; the computer's battle at a
 *  foreign city below War breaks the treaty before the rounds (with Diplomacy on), its lines roll nothing,
 *  and the city is simply taken (CaptureCityFinish shows View 3800 only to a human).
 *  Returns whether the attacker won. */
function fight(
  s: GameState, w: World, m: ReturnType<typeof pathBuildStack>, to: Point, ci: number, cost: number,
  ev: GameEvent[], human: boolean,
): boolean {
  const lead = m.movers[0]!;
  const b = gatherBattle(s, w, lead, to);
  battleValues(s, w, b);                                   // FUN_100ac0cc before the rounds
  // FUN_10030490: a computer's battle at a city of another side below War breaks the treaty
  // (FUN_100300e8, its dice) right after FUN_100ac0cc, before the attacked-by bit and the rounds
  if (!human && b.city >= 0 && s.options.diplomacy && m.owner >= 0 && m.owner < 8) {
    const co = s.cities[b.city]!.owner;
    if (co >= 0 && co < 8 && co !== m.owner && (s.diplomacy[m.owner * 8 + co]! & 3) !== 2) breakTreaty(s, m.owner, co);
  }
  if (b.city >= 0 && m.owner >= 0 && m.owner < 8) s.cities[b.city]!.attackedBy |= 1 << m.owner;
  const won = battleRounds(s, w, b);                       // an empty defender list wins and rolls nothing
  questNoteBattle(s, b, m.owner);                          // main.c QuestNoteBattle: before the dead leave
  // applyBattle / capture remove dead records and slide the later ones down, so the battle
  // unit's rec is stale afterwards. The name has to be read while the stack is still there.
  const heroName = survivingHeroName(s, b);
  const heroesLeft = b.att.filter(u => u.hp >= 0 && u.type === HERO).length;
  const unitsLeft = b.att.filter(u => u.hp >= 0).length;
  let movers = applyBattle(s, w, b, m.movers);
  // FUN_1000dc4c: the defending side's AI remembers the attack
  aiBattleMemory(s, b.defOwner, m.owner, heroesLeft, unitsLeft, b.att.length, b.city >= 0 || b.terr === 10);
  if (won) {
    const anchor = b.city >= 0 ? b.anchor : to;
    if ((s.tileFlags[anchor.y * MAP_W + anchor.x]! & 0x20) !== 0)
      s.tileFlags[to.y * MAP_W + to.x] = s.tileFlags[to.y * MAP_W + to.x]! & ~0x20;
  }
  let loot = 0;
  if (won && b.city >= 0) loot = capture(s, w, b.city, m.owner);
  const lines = human ? resultLines(s, b, won, loot, heroName) : computerLines(s, m.owner, won, heroName);
  let medal: MedalAward | null = null;
  if (won) medal = awardMedal(s, w, b, human);
  if (medal && human) ev.push({ type: 'medal', award: medal });
  if (human && won && b.city >= 0) {
    const who = heroName ?? (m.owner >= 0 && m.owner < 8 ? s.players[m.owner]!.name : '');
    const pillage = pillageValue(s, w, b.city), sack = sackValue(s, w, b.city);
    s.decision = {
      kind: 'victory', city: b.city, who, def: 0,
      lines: [370 + dice(s, 1, 4, -1), 374 + dice(s, 1, 3, -1)],
      enabled: [true, pillage > 0, sack > 0, s.options.razing !== 'never'],
    };
  }
  if (won) {
    m.movers = movers;
    moveStackTo(s, w, m, to.x, to.y);
    for (const i of movers) {
      const a = s.armies[i];
      if (!a) continue;
      a.mp = Math.max(0, a.mp - cost);
      a.orders = 0;
      a.dest = { x: -1, y: -1 };
    }
    boardAfterBattle(s, w, movers, to, m.mode);
  }
  ev.push({
    type: 'battle', at: { ...to }, city: b.city, won, defSide: b.defOwner === NEUTRAL ? 8 : b.defOwner,
    attSide: m.owner, defSprites: sprites(s, b.def, 0, b.kills), attSprites: sprites(s, b.att, 1, b.kills),
    kills: b.kills, lines, loot,
  });
  // the end of the battle (FUN_1002fd74 for a human, FUN_10030490 for a computer, where the stack
  // already stands on the tile): the mover's quest (FUN_1004e384(0)), then the computer's
  // FUN_10012a8c with the battle tile
  if (m.owner === s.current && questActive(s, m.owner)) questCheck(s, w, m.owner, 0, 0, ev);
  if (human && s.decision?.kind === 'victory') questVictory(s, w, s.decision, movers);
  if (!human) aiQuestAfterBattle(s, w, m.owner, to.x, to.y, ev);
  return won;
}

/** FUN_100472f4's quest part: whether the quest hero attacked (FUN_1004e384's test after
 *  Occupy, Pillage, Sack and Raze), and the default button when that hero is the stack's: Raze for
 *  a raze quest's city, Sack or else Pillage for a gold quest. */
function questVictory(s: GameState, w: World, d: Extract<Decision, { kind: 'victory' }>, movers: number[]): void {
  if (!s.options.quests || !questActive(s, s.current)) return;
  if (questHeroAttacked(s, s.current)) d.questIn = true;
  const q = questRec(s, s.current);
  if (q.hero !== questHeroOf(s, movers)) return;
  if (q.type === QUEST_RAZE && q.target === d.city) d.def = 3;
  else if (q.type === QUEST_STEAL_GOLD) {
    if (sackValue(s, w, d.city) > 0) d.def = 2;
    else if (pillageValue(s, w, d.city) > 0) d.def = 1;
  }
}

/** The computer's path attack (main.c PathAttack from AIMoveStack, PPC FUN_100180d0 /
 *  FUN_10017ddc -> FUN_10030490): the stack fights what holds (to); the cost of the attack is
 *  the human's max(2, terrain cost) (main.c reads a stale sAttackCost here; the PPC's
 *  FUN_1002d3ac charges the step). As for the human, the attackers fight from their own tile and
 *  only a win advances them (FUN_1002d3ac). No MP: no battle. Returns whether it won. */
export function computerAttack(s: GameState, w: World, movers: number[], to: Point, ev: GameEvent[]): boolean {
  const m = pathBuildStack(s, w, movers);
  if (m.movers.length === 0) return false;
  if (moversMinMP(s, m) <= 0) return false;
  const type = terrainAt(s, w, to.x, to.y);
  const cost = Math.max(2, TERRAIN_COST[type]!);
  return fight(s, w, m, to, cityIndexAt(s, to), cost, ev, false);
}

/** FUN_1002da54: the chord beep, the treaty question, then the fight. Nothing beeps for no MP. */
export function directAttack(s: GameState, w: World, movers: number[], to: Point, ev: GameEvent[]): void {
  const m = pathBuildStack(s, w, movers);
  if (m.movers.length === 0) return;
  const type = terrainAt(s, w, to.x, to.y);
  // the written test sets the raw terrain byte (6 = mountains); the map stores a tile index
  const raw = tileAt(s, to.x, to.y);
  const blocked = (TERRAIN_COST[type]! < 1 || (raw <= 11 && TERRAIN_COST[raw]! < 1));
  if (m.mode !== PMODE_FLYING && blocked && !roadAt(w, to.x, to.y)) {
    ev.push({ type: 'moveRefused', reason: 'noPath' });     // FUN_10093928, a non-flying stack, no road
    return;
  }
  const owner = tileOwner(s, to);                           // the army on the tile, else the city, else 15
  const ci = cityIndexAt(s, to);
  if (s.options.diplomacy && owner !== 15 && owner !== m.owner && m.owner >= 0 && m.owner < 8) {
    const st = s.diplomacy[m.owner * 8 + owner]! & 3;
    if (st === 0 || (ci > 0 && st === 1)) {                 // Peace, or Hostile on a city other than city 0
      s.decision = { kind: 'treaty', armies: [...m.movers], to: { ...to }, owner };
      ev.push({ type: 'treaty' });
      return;                                               // Yes attacks again; no dice yet
    }
  }
  if (moversMinMP(s, m) <= 0) return;                       // no beep
  if (owner === m.owner) return;
  if (type !== 10 && !armyOn(s, to)) return;
  const cost = Math.max(2, TERRAIN_COST[type]!);           // no road overlay
  fight(s, w, m, to, ci, cost, ev, true);
}

/** The two Victory-button sums (Task 6 owns them; duplicated here so the buttons can be enabled). */
function filledSlots(s: GameState, ci: number): number[] {
  const out: number[] = [];
  for (const t of s.cities[ci]!.slots) { if (t < 0) break; out.push(t); }
  return out;
}
const priceHalf = (w: World, type: number): number => Math.trunc(Math.abs(w.units[type]!.stats[S.PRICE]!) / 2);
function pillageValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  return n.length > 0 ? priceHalf(w, n[n.length - 1]!) : 0;
}
function sackValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  if (n.length < 2) return 0;
  let g = 0;
  for (let i = 1; i < n.length; i++) g += priceHalf(w, n[i]!);
  return g;
}

/** FUN_100300e8: No clears the question; Yes pays the notoriety, sets War and fights. */
handle('answerTreaty', (s, c, w, ev) => {
  const d = s.decision;
  if (!d || d.kind !== 'treaty') throw new Error('answerTreaty: no treaty question waits');
  if (!c.yes) { s.decision = null; return; }
  const lead = s.armies[d.armies[0] ?? -1];
  const me = lead ? lead.owner : s.current;
  if (me >= 0 && me < 8) {
    const st = s.diplomacy[me * 8 + d.owner]! & 3;
    s.players[me]!.notoriety += st === 0 ? dice(s, 1, 100, 0) + 100 : dice(s, 1, 15, 0) + 10;
    const war = (b: number) => (b & 0xf0) | (2 << 2) | 2;
    s.diplomacy[me * 8 + d.owner] = war(s.diplomacy[me * 8 + d.owner]!);
    s.diplomacy[d.owner * 8 + me] = war(s.diplomacy[d.owner * 8 + me]!);
  }
  s.decision = null;
  const m = pathBuildStack(s, w, d.armies);
  if (moversMinMP(s, m) <= 0) return;                     // a spent stack does not beep and does not fight
  const type = terrainAt(s, w, d.to.x, d.to.y);
  const cost = Math.max(2, TERRAIN_COST[type]!);
  fight(s, w, m, d.to, cityIndexAt(s, d.to), cost, ev, true);
});
