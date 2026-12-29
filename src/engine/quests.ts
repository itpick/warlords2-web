// Quests (PPC 1.0.7; main.c's "Quests" block, docs/2026-10-03-quest-spec-disassembly.md in $DEC).
// The record is gs+0x1142 + p*0xC: active, type, hero, target, need, have. Nothing generates a
// quest at turn start or from a menu: a hero takes one at a temple (FUN_1004b11c), the human's
// with the Quest button of View 4110 (FUN_1004bc90: questGenerate, command takeQuest), a
// computer's after its temple blessing (FUN_10013a10 -> FUN_1004b11c(1): questGenerateAI). One
// quest a side. FUN_1004e384 checks the current side's quest after an event: -1 its turn start,
// 0 a battle it started, 1 a pillage / sack (the gold), 2 a raze, 3 an item (Inspect Heroes
// closed, a ruin's item taken: command checkItemQuest), 4 an occupation; a done quest rolls its
// reward (FUN_1004dc94) and applies it (FUN_1004e0f4: an item, a hidden site shown, gold or
// allies, +10 XP). A human side gets the events questFailed (the two "Alas!" lines) and
// questCompleted (View 4200); a computer's quest is silent. Its side of it: the quest temple
// (FUN_100159c8), the quest city (FUN_100164e4's head), the quest hero's march (FUN_10015324)
// and the check after each of its battles (FUN_10012a8c, the forced raze).
// Not modelled: gs+0x15c (the game won) re-rolls types 3 to 5; the web's game ends when won.
import type { World } from '../data/world';
import type { Army, GameState } from './state';
import type { GameEvent } from './commands';
import type { Battle } from './battle';
import { HERO, S } from '../data/units';
import { MAX_ARMIES } from './state';
import { dice } from './rng';
import { handle } from './registry';
import { fogRevealUnit } from './fog';
import { siteAt, templeUnder } from './search';
import { terrainAt } from './terrain';
import { aiDist } from './move';
import { ITEM_ST_CARRIED, ITEM_ST_GROUND, ITEM_ST_NONE, ITEM_ST_RUIN, addAlliesToStack, heroAllyType } from './heroes';
import { syncAIOrders } from './ai';
import { isSpecialItem } from './init';
import { addHistoryLine } from './history';

export const QUEST_SLAY_HERO = 0, QUEST_FIND_ITEM = 1, QUEST_KILL_TYPE = 2, QUEST_SLAUGHTER = 3,
  QUEST_OCCUPY = 4, QUEST_RAZE = 5, QUEST_STEAL_GOLD = 6;

/** gs+0x1142 + p*0xC: [0] active, [1] type, [2] the hero's record, [3] the target (a record, an
 *  item, a unit type, a side or a city), [4] the count needed, [5] the count so far. */
export interface QuestRec { active: number; type: number; hero: number; target: number; need: number; have: number }

const blankQuest = (): QuestRec => ({ active: 0, type: 0, hero: -1, target: 0, need: 0, have: 0 });
const NO_QUEST: Readonly<QuestRec> = Object.freeze(blankQuest());

/** Side p's quest record (an inactive one when the state has none yet: older saves). */
export function questRec(s: GameState, p: number): Readonly<QuestRec> {
  return (p >= 0 && p < 8 && s.quests?.[p]) || NO_QUEST;
}
function questRecW(s: GameState, p: number): QuestRec {
  if (!s.quests || s.quests.length !== 8) s.quests = Array.from({ length: 8 }, blankQuest);
  return s.quests[p]!;
}
/** The side holds a quest (gs+0x1142 + p*0xC != 0). */
export const questActive = (s: GameState, p: number): boolean => questRec(s, p).active !== 0;

// ---- the last battle (FUN_100ac0cc's ATT_P list and DEF_ALIVE, kept until the next battle;
// main.c sQAttRec / sQDefOwner / sQDefDeadType / sQTargetSlain). Transient, as in the original.
const last: { att: Army[]; defOwner: number; defDead: number[]; targetSlain: boolean } = {
  att: [], defOwner: 0x0f, defDead: [], targetSlain: false,
};

/** main.c QuestNoteBattle: after the rounds, before the dead leave: the attacking records, the
 *  tile's owner, the defenders that fell and whether one was the mover's slay-hero target. */
export function questNoteBattle(s: GameState, b: Battle, mover: number): void {
  last.att = [];
  for (const u of b.att) { const a = s.armies[u.rec]; if (a && !last.att.includes(a)) last.att.push(a); }
  last.defOwner = b.tileOwner;
  last.defDead = [];
  last.targetSlain = false;
  const q = questRec(s, mover);
  for (const u of b.def) {
    if (u.hp >= 0) continue;
    last.defDead.push(u.type);
    if (q.active && q.type === QUEST_SLAY_HERO && u.type === HERO && u.rec === q.target) last.targetSlain = true;
  }
}

/** The quest hero's record took part in the last battle as an attacker (FUN_10012a8c's and
 *  FUN_1004e384's test over the ATT list). */
export function questHeroAttacked(s: GameState, p: number): boolean {
  const a = s.armies[questRec(s, p).hero];
  return !!a && last.att.includes(a);
}

/** main.c QuestRecRemoved (RemoveArmy): references to record idx die, later ones shift down. */
export function questRecRemoved(s: GameState, idx: number): void {
  if (!s.quests) return;
  for (const q of s.quests) {
    if (q.hero === idx) q.hero = -1; else if (q.hero > idx) q.hero--;
    if (q.type === QUEST_SLAY_HERO) { if (q.target === idx) q.target = -1; else if (q.target > idx) q.target--; }
  }
}

/** main.c QuestRefMask / QuestRefSet around a regroup: the quest heroes, and the heroes a
 *  slay-hero quest names, are followed by their record object while the records are rebuilt
 *  (questTrackBegin), the record holding the hero afterwards is written back (questTrackEnd). */
const track: (Army | null)[] = [];
export function questTrackBegin(s: GameState): void {
  track.length = 0;
  for (let p = 0; p < 8; p++) {
    const q = questRec(s, p);
    track.push(q.active && q.hero >= 0 ? s.armies[q.hero] ?? null : null);
    track.push(q.active && q.type === QUEST_SLAY_HERO && q.target >= 0 ? s.armies[q.target] ?? null : null);
  }
}
/** A hero unit moved from record object `from` to `to` (aiFillRecord). */
export function questTrackMoved(from: Army, to: Army): void {
  for (let i = 0; i < track.length; i++) if (track[i] === from) track[i] = to;
}
export function questTrackEnd(s: GameState): void {
  if (!s.quests || track.length !== 16) { track.length = 0; return; }
  for (let p = 0; p < 8; p++) {
    const hero = track[p * 2], target = track[p * 2 + 1];
    if (hero) s.quests[p]!.hero = s.armies.indexOf(hero);
    if (target) s.quests[p]!.target = s.armies.indexOf(target);
  }
  track.length = 0;
}

// ---- helpers (main.c QuestCityCount .. QuestAllyType)

/** QuestCityOwner: the city's owner, 0x0F for no side. */
function cityOwner(s: GameState, c: number): number {
  const o = s.cities[c]?.owner ?? 0x0f;
  return o >= 0 && o < 8 ? o : 0x0f;
}
/** QuestCityTile (isCityTile): a city slot whose anchor tile is still a city (not razed). */
function cityTile(s: GameState, w: World, c: number): boolean {
  const ct = s.cities[c];
  return c >= 0 && c < s.cityCount && !!ct && terrainAt(s, w, ct.x, ct.y) === 10;
}
/** FUN_1002be50: the city whose 2x2 holds (x,y), razed or not; -1 none. */
function cityAtAny(s: GameState, x: number, y: number): number {
  for (let c = 0; c < s.cityCount; c++) {
    const ct = s.cities[c]!;
    if (x >= ct.x && x <= ct.x + 1 && y >= ct.y && y <= ct.y + 1) return c;
  }
  return -1;
}
const heroSlot = (s: GameState, r: number): number => (r >= 0 && r < s.armies.length ? s.armies[r]!.types.indexOf(HERO) : -1);
/** The quest hero's record while it holds p's hero, else -1 (the hero is dead). */
function questHeroRec(s: GameState, p: number): number {
  const r = questRec(s, p).hero;
  return heroSlot(s, r) >= 0 && s.armies[r]!.owner === p ? r : -1;
}
const stat = (w: World, t: number, k: number) => {
  const v = (w.units[t]?.stats[k] ?? 0) & 0xff;
  return v > 127 ? v - 256 : v;                             // (signed char)
};
/** FUN_100357ec: a type whose flag 4 (stat 13) is 2, uniformly; 0x19 when none. */
function questAllyType(s: GameState, w: World): number {
  let n = 0;
  for (let t = 0; t < 0x1c; t++) if (stat(w, t, 13) === 2) n++;
  const k = dice(s, 1, n, -1);
  let i = 0;
  for (let t = 0; t < 0x1c; t++) {
    if (stat(w, t, 13) !== 2) continue;
    if (i === k) return t;
    i++;
  }
  return 0x19;
}
/** FUN_1004dbbc: a hidden site that p does not know and could still reward. */
function hiddenSite(s: GameState, c: number, p: number): boolean {
  const ct = s.cities[c]!;
  if (ct.sType < 2 || !ct.site.hard) return false;
  if ((ct.site.known ?? 0) & (1 << p)) return false;
  const kind = ct.site.kind ?? 0;
  if (kind === 0 || kind === 1) return false;               // SITE_EMPTY, SITE_TEMPLE
  return (ct.site.searchable ?? 0) !== 0;
}

/** FUN_1004dc94: the reward, in this roll order: an item (1 in 3 when one is left), else a hidden
 *  site (1 in 3), else allies (gold >= 600 or 1 in 2; none off a city when some ally type cannot
 *  fly) 3-5, else 1002-3000 gold. 0 item, 1 site, 2 gold, 3 allies. */
function rewardRoll(s: GameState, w: World, me: number): { kind: number; arg: number } {
  const hr = questRec(s, me).hero, h = s.armies[hr]!;
  let allyOK = true;
  if (terrainAt(s, w, h.x, h.y) !== 10)
    for (let t = 0; t < 0x1c; t++) if (stat(w, t, 13) === 2 && stat(w, t, S.FLY) === 0) allyOK = false;
  const free = (i: number) => {
    const it = s.items[i]!;
    return it.status === ITEM_ST_NONE && isSpecialItem(it.type, it.value) && (i > 7 || i === me);
  };
  let nItems = 0, nSites = 0;
  for (let i = 0; i < s.items.length; i++) if (free(i)) nItems++;
  const cc = Math.min(s.cities.length, 139);
  for (let i = 0; i < cc; i++) if (hiddenSite(s, i, me)) nSites++;
  if (nItems > 0) {
    if (dice(s, 1, 3, 0) === 1) {
      const k = dice(s, 1, nItems, 0);
      let m = 0, i = 0;
      for (; i < s.items.length; i++) if (free(i) && ++m === k) break;
      return { kind: 0, arg: i };
    }
  } else if (nSites > 0 && dice(s, 1, 3, 0) === 1) {
    let best = 10000, bestS = 0;
    for (let i = 0; i < cc; i++) {
      if (!hiddenSite(s, i, me)) continue;
      const ct = s.cities[i]!;
      const d = Math.max(Math.abs(ct.x - h.x), Math.abs(ct.y - h.y));
      if (d < best) { best = d; bestS = i; }
    }
    return { kind: 1, arg: bestS };
  }
  if (allyOK && (s.players[me]!.gold > 599 || dice(s, 1, 2, -1) !== 0)) return { kind: 3, arg: dice(s, 1, 3, 2) };
  return { kind: 2, arg: dice(s, 2, 1000, 1000) };
}

/** FUN_1004e0f4: the reward, the history line (kind 2, the hero's name: "%s completes quest",
 *  FUN_10038c60), then +10 XP for the quest hero. */
function rewardApply(s: GameState, w: World, me: number, kind: number, arg: number): number {
  const hr = questRec(s, me).hero, h = s.armies[hr]!;
  let ally = -1;
  switch (kind) {
    case 0: {                                               // GiveItemToHero(hr, arg + 1)
      const it = s.items[arg];
      if (it) {
        it.status = ITEM_ST_CARRIED; it.carrier = hr;
        const k = h.items.indexOf(0);
        if (k >= 0 && !h.items.includes(arg + 1)) h.items[k] = arg + 1;
      }
      break;
    }
    case 1: {                                               // the site becomes known to me
      const site = s.cities[arg]!;
      site.site.known = (site.site.known ?? 0) | (1 << me);
      if (s.players[me]!.human) fogRevealUnit(s, w, me, site.x, site.y, false);
      break;
    }
    case 2: s.players[me]!.gold = Math.min(30000, s.players[me]!.gold + arg); break;
    case 3: {
      ally = questAllyType(s, w);
      if (arg > 0) addAlliesToStack(s, w, hr, ally, arg);
      syncAIOrders(s);           // a computer's reward can land mid-turn: each ally needs its order
      break;
    }
  }
  addHistoryLine(s, me, 2, 0, 0, s.armies[hr]?.name ?? '');
  const k = heroSlot(s, hr);                                // AddHeroXP(+10), cap 60
  if (k >= 0) s.armies[hr]!.xp[k] = Math.min(60, s.armies[hr]!.xp[k]! + 10);
  return ally;
}

/** A human side's "Alas!" notice: the two DAT lines from `line` on. */
function alas(s: GameState, me: number, line: number, ev: GameEvent[]): void {
  if (s.players[me]?.human) ev.push({ type: 'questFailed', player: me, lines: [line, line + 1] });
}
/** main.c QuestCancel(g): the two lines of DAT group g (0x21..0x2b, from 279 on) to a human,
 *  then the quest ends. */
function cancel(s: GameState, me: number, g: number, ev: GameEvent[]): number {
  alas(s, me, 279 + (g - 0x21) * 2, ev);
  questRecW(s, me).active = 0;
  return 0;
}

/** FUN_1004e384: side me's quest after an event (the caller tests that a quest is active).
 *  Returns 1 when the quest was completed (rewarded). */
export function questCheck(
  s: GameState, w: World, me: number, code: number, gold: number, ev: GameEvent[], inStack = questHeroAttacked(s, me),
): number {
  if (me < 0 || me > 7) return 0;
  const q = questRecW(s, me), qt = q.type, t = q.target;
  if (questHeroRec(s, me) < 0) return cancel(s, me, 0x21, ev);              // thy hero is dead
  if (code < -1 || code > 4) return 0;
  let done = false;
  switch (code) {
    case -1:
      if ((qt === QUEST_OCCUPY || qt === QUEST_RAZE) && !cityTile(s, w, t)) return cancel(s, me, 0x22, ev);
      if ((qt === QUEST_RAZE || qt === QUEST_OCCUPY) && cityOwner(s, t) === me) return cancel(s, me, 0x2b, ev);
      if (qt === QUEST_SLAY_HERO && heroSlot(s, t) < 0) return cancel(s, me, 0x2a, ev);
      if (qt === QUEST_SLAUGHTER && (t < 0 || t > 7 || !s.players[t]!.alive)) return cancel(s, me, 0x28, ev);
      if (qt === QUEST_FIND_ITEM && (s.items[t]?.status ?? ITEM_ST_NONE) === ITEM_ST_NONE) return cancel(s, me, 0x29, ev);
      break;
    case 0:
      if (!inStack) break;
      if (qt === QUEST_SLAUGHTER && last.defOwner === t) {
        q.have += last.defDead.length;
        if (q.have >= q.need) done = true;
        break;
      }
      if (qt === QUEST_KILL_TYPE) { if (last.defDead.includes(t)) done = true; break; }
      if (qt === QUEST_SLAY_HERO && last.targetSlain) done = true;
      break;
    case 1:
      if ((qt === QUEST_RAZE || qt === QUEST_OCCUPY) && cityOwner(s, t) === me && cityTile(s, w, t)) return cancel(s, me, 0x25, ev);
      if (!inStack) break;
      if (qt === QUEST_STEAL_GOLD) { q.have += gold; if (q.have >= q.need) done = true; }
      break;
    case 2: {
      const h = s.armies[q.hero]!;
      if (qt === QUEST_RAZE && cityOwner(s, t) === 0x0f && !cityTile(s, w, t) && cityAtAny(s, h.x, h.y) === t) {
        if (inStack) done = true;
        else { alas(s, me, 289, ev); q.active = 0; return 0; }
      }
      if (qt === QUEST_OCCUPY && !cityTile(s, w, t)) return cancel(s, me, 0x27, ev);
      break;
    }
    case 3: {
      const it = s.items[t];
      if (qt === QUEST_FIND_ITEM && it && it.status === ITEM_ST_CARRIED && it.carrier === q.hero) {
        it.status = ITEM_ST_NONE; it.carrier = -1;          // the item is consumed
        const h = s.armies[q.hero]!, k = h.items.indexOf(t + 1);
        if (k >= 0) h.items[k] = 0;
        done = true;
      }
      break;
    }
    case 4:
      if (qt === QUEST_OCCUPY && cityOwner(s, t) === me && cityTile(s, w, t)) {
        if (inStack) done = true;
        else { alas(s, me, 283, ev); q.active = 0; return 0; }
      }
      if (qt === QUEST_RAZE && cityOwner(s, t) === me && cityTile(s, w, t)) return cancel(s, me, 0x24, ev);
      break;
  }
  if (!done) return 0;
  q.active = 0;
  const r = rewardRoll(s, w, me);
  const ally = rewardApply(s, w, me, r.kind, r.arg);
  const h = s.armies[q.hero]!;
  if (s.players[me]!.human)
    ev.push({ type: 'questCompleted', player: me, kind: r.kind, arg: r.arg, ally, hero: h.name, at: { x: h.x, y: h.y } });
  return 1;
}

/** FUN_1004b11c(1): the computer's hero record heroRec takes a quest. Try 1: raze one time in five
 *  with razing on (gs+0x114), else occupy; try 2 slaughter; try 3 steal gold (always succeeds).
 *  A failed type is tried again; the record's active / hero / type are written on every try.
 *  (The human's types, T[1d11] over {0,1,2,3,4,5,6,4,4,5,6}, belong to the Quest button of View
 *  4110, which is not built.) The history line comes first (kind 3, the hero's name, FUN_10038c60). */
export function questGenerateAI(s: GameState, w: World, me: number, heroRec: number): void {
  if (me < 0 || me > 7 || heroSlot(s, heroRec) < 0) return;
  const q = questRecW(s, me);
  addHistoryLine(s, me, 3, 0, 0, s.armies[heroRec]!.name);
  const hx = s.armies[heroRec]!.x, hy = s.armies[heroRec]!.y;
  const nCity = s.cityCount, razing = s.options.razing !== 'never';
  for (let tries = 1; tries < 1000; tries++) {
    let type: number;
    if (tries === 1) type = dice(s, 1, 5, -1) === 0 && razing ? QUEST_RAZE : QUEST_OCCUPY;
    else if (tries === 2) type = QUEST_SLAUGHTER;
    else type = QUEST_STEAL_GOLD;
    q.active = 1; q.hero = heroRec; q.type = type;
    switch (type) {
      case QUEST_SLAUGHTER: {
        let att = 0, p = 0, found = false;
        do {
          p = dice(s, 1, 8, -1);
          if (p !== me && s.players[p]!.alive) found = true;
          att++;
        } while (!found && att < 200);
        if (!found || att >= 200) continue;
        const n = dice(s, 1, 12, 10);
        let live = 0;
        for (let r = Math.min(s.armies.length, MAX_ARMIES) - 1; r >= 0; r--) {
          const a = s.armies[r]!;
          if (a.owner !== p || a.x < 0 || a.y < 0) continue;
          for (const u of a.types) if (u !== 0xff) live++;
        }
        if (n > live) continue;
        q.target = p; q.need = n; q.have = 0;
        return;
      }
      case QUEST_OCCUPY: {
        let best = 0, bestC = -1;
        for (let c = nCity - 1; c >= 0; c--) {
          const o = cityOwner(s, c);
          if (o === me || !cityTile(s, w, c)) continue;
          let sc = dice(s, 1, 50, 0);
          const ct = s.cities[c]!;
          if (aiDist(hx, hy, ct.x, ct.y) < 40) sc += 50;
          if (s.options.diplomacy && o !== 0x0f && (s.diplomacy[me * 8 + o]! & 3) === 2) sc += dice(s, 1, 50, 0);
          if (sc > best) { best = sc; bestC = c; }
        }
        if (bestC === -1) continue;
        q.target = bestC;
        return;
      }
      case QUEST_RAZE: {
        if (!razing || nCity <= 0) continue;
        let att = 0, c = 0, found = false;
        do {
          c = dice(s, 1, nCity, -1);
          const ct = s.cities[c]!;
          if (cityOwner(s, c) !== me && cityTile(s, w, c) && (aiDist(hx, hy, ct.x, ct.y) <= 60 || att >= 100)) found = true;
          att++;
        } while (!found && att < 200);
        if (!found || att >= 200) continue;
        q.target = c;
        return;
      }
      default:                                              // QUEST_STEAL_GOLD
        q.target = 0; q.have = 0;
        q.need = dice(s, 3, 300, 500);
        return;
    }
  }
}

/** T[1d11] of the human's quest types (data+0xBE90). */
const HUMAN_TYPES = [QUEST_SLAY_HERO, QUEST_FIND_ITEM, QUEST_KILL_TYPE, QUEST_SLAUGHTER, QUEST_OCCUPY, QUEST_RAZE,
  QUEST_STEAL_GOLD, QUEST_OCCUPY, QUEST_OCCUPY, QUEST_RAZE, QUEST_STEAL_GOLD];

/** FUN_1003a0f4: where item i is (on the ground, in its ruin, with its carrier); null when gone,
 *  and the caller keeps the last position. */
export function questItemPos(s: GameState, i: number): { x: number; y: number } | null {
  const it = s.items[i];
  if (!it) return null;
  if (it.status === ITEM_ST_GROUND) return { x: it.x, y: it.y };
  const at = it.status === ITEM_ST_RUIN ? s.cities[it.carrier] : it.status === ITEM_ST_CARRIED ? s.armies[it.carrier] : undefined;
  return at ? { x: at.x, y: at.y } : null;
}

/** FUN_1004b11c(0): side me's hero record heroRec takes a quest. Each try rolls a type from
 *  HUMAN_TYPES; a type with nothing to aim at is rolled again. The history line comes first. */
export function questGenerate(s: GameState, w: World, me: number, heroRec: number): void {
  if (me < 0 || me > 7 || heroSlot(s, heroRec) < 0) return;
  const q = questRecW(s, me);
  addHistoryLine(s, me, 3, 0, 0, s.armies[heroRec]!.name);
  const hero = s.armies[heroRec]!, hx = hero.x, hy = hero.y;
  const near = (p: { x: number; y: number }) => Math.abs(hx - p.x) < 50 && Math.abs(hy - p.y) < 50;
  const plain = (i: number) => !isSpecialItem(s.items[i]!.type, s.items[i]!.value);
  for (let tries = 1; tries < 1000; tries++) {
    const type = HUMAN_TYPES[dice(s, 1, 11, -1)]!;
    q.active = 1; q.hero = heroRec; q.type = type;          // written on every try
    switch (type) {
      case QUEST_SLAY_HERO: {
        const heroes: number[] = [];                        // the last record's last unit first
        for (let r = s.armies.length - 1; r >= 0; r--) {
          const a = s.armies[r]!;
          for (let k = 3; k >= 0; k--) if (a.types[k] === HERO && a.owner !== me) heroes.push(r);
        }
        if (heroes.length === 0) continue;
        q.target = heroes[dice(s, 1, heroes.length, 0) - 1]!;
        return;
      }
      case QUEST_FIND_ITEM: {
        let pos = { x: hx, y: hy }, n = 0;
        for (let i = 0; i < s.items.length; i++) {
          pos = questItemPos(s, i) ?? pos;
          if (s.items[i]!.status === ITEM_ST_RUIN && plain(i) && near(pos)) n++;
        }
        if (n === 0) continue;
        const k = dice(s, 1, n, 0);
        let m = 0, i = 0;
        for (; i < s.items.length; i++) {
          pos = questItemPos(s, i) ?? pos;
          // the count takes items in ruins; the pick takes any that is not gone (the original's)
          if (s.items[i]!.status !== ITEM_ST_NONE && plain(i) && near(pos) && ++m === k) break;
        }
        q.target = Math.min(i, s.items.length - 1);
        const at = questItemPos(s, q.target);                // its place is shown
        if (at) {
          fogRevealUnit(s, w, me, at.x, at.y, false);
          const si = siteAt(s, at.x, at.y);
          if (si >= 0) { const c = s.cities[si]!; c.site.known = (c.site.known ?? 0) | (1 << me); }
        }
        return;
      }
      case QUEST_KILL_TYPE: {
        let t = 0x19, found = false;
        for (let att = 0; att < 5 && !found; att++) {
          t = heroAllyType(s, w);                            // FUN_10032d4c
          found = s.armies.some(a => a.owner !== me && a.x >= 0 && a.y >= 0 && a.types.includes(t));
        }
        if (!found) continue;
        q.target = t;
        return;
      }
      case QUEST_SLAUGHTER: {
        let att = 0, p = 0, found = false;
        do {
          p = dice(s, 1, 8, -1);
          if (p !== me && s.players[p]!.alive) found = true;
          att++;
        } while (!found && att < 200);
        if (!found || att >= 200) continue;
        const n = dice(s, 1, 12, 10);
        let live = 0;
        for (const a of s.armies)
          if (a.owner === p && a.x >= 0 && a.y >= 0) live += a.types.filter(t => t !== 0xff).length;
        if (n > live) continue;
        q.target = p; q.need = n; q.have = 0;
        return;
      }
      case QUEST_OCCUPY: {
        let best = 0, bestC = -1;
        for (let c = s.cityCount - 1; c >= 0; c--) {
          const o = cityOwner(s, c);
          if (o === me || !cityTile(s, w, c)) continue;
          let sc = dice(s, 1, 50, 0);
          const ct = s.cities[c]!;
          if (aiDist(hx, hy, ct.x, ct.y) < 60) sc += 50;
          if (s.options.diplomacy && o !== 0x0f && (s.diplomacy[me * 8 + o]! & 3) === 2) sc += dice(s, 1, 50, 0);
          if (sc > best) { best = sc; bestC = c; }
        }
        if (bestC === -1) continue;
        q.target = bestC;
        return;
      }
      case QUEST_RAZE: {
        if (s.options.razing === 'never' || s.cityCount <= 0) continue;
        let att = 0, c = 0, found = false;
        do {
          c = dice(s, 1, s.cityCount, -1);
          const ct = s.cities[c]!;
          if (cityOwner(s, c) !== me && cityTile(s, w, c) && (aiDist(hx, hy, ct.x, ct.y) <= 60 || att >= 100)) found = true;
          att++;
        } while (!found && att < 200);
        if (!found || att >= 200) continue;
        q.target = c;
        return;
      }
      default:                                              // QUEST_STEAL_GOLD
        q.target = 0; q.have = 0;
        q.need = dice(s, 3, 300, 500);
        return;
    }
  }
}

/** The first record of the stack that holds a hero (the selected hero, data+0x4A1BC), or -1. */
export function questHeroOf(s: GameState, armies: readonly number[]): number {
  return armies.find(i => heroSlot(s, i) >= 0) ?? -1;
}
/** View 4110's Quest button: quests on, none held, and a hero in the stack (FUN_1004bd0c). */
export function questOffered(s: GameState, armies: readonly number[]): boolean {
  return s.options.quests && !questActive(s, s.current) && questHeroOf(s, armies) >= 0;
}

handle('takeQuest', (s, c, w) => {
  if (templeUnder(s, w, c.armies) < 0 || !questOffered(s, c.armies)) return;
  questGenerate(s, w, s.current, questHeroOf(s, c.armies));
});

// FUN_10095330 (after Inspect Heroes) and FUN_10053330 (Take it): the check of code 3.
handle('checkItemQuest', (s, _c, w, ev) => {
  if (questActive(s, s.current)) questCheck(s, w, s.current, 3, 0, ev);
});
