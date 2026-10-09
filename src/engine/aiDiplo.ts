// The computer's diplomacy (main.c AIHomeCity / AISetProposed / AIPickTargetPlayer /
// AIStepDiplomacy; PPC FUN_1000df58, FUN_10011804). The proposals sit in the diplomacy byte's
// bits 2-3 (DIPLO_SET_STATE); the effective state (bits 0-1) converges at turn start.
import type { World } from '../data/world';
import type { GameState } from './state';
import { dice } from './rng';
import { cityAt } from './armies';
import { AI_CITIES, aiClaimOrphan, aiMayAllyHuman, realCity } from './ai';
import { aiNeighbours } from './aiNb';
import { aiCityOwner } from './aiMove';
import { aiFrontReset } from './aiFront';

const alive = (s: GameState, p: number) => p >= 0 && p < 8 && s.players[p]!.alive;
const human = (s: GameState, p: number) => p >= 0 && p < 8 && s.players[p]!.human;
/** the proposed state of a toward b (bits 2-3) */
const proposed = (s: GameState, a: number, b: number) => (s.diplomacy[a * 8 + b]! >> 2) & 3;
/** the effective state (bits 0-1) */
const effective = (s: GameState, a: number, b: number) => s.diplomacy[a * 8 + b]! & 3;

/** main.c AISetProposed: my proposal toward p (DIPLO_SET_STATE: bits 2-3). */
export function aiSetProposed(s: GameState, me: number, p: number, state: number): void {
  if (p < 0 || p > 7 || p === me) return;
  const i = me * 8 + p;
  s.diplomacy[i] = (s.diplomacy[i]! & 0xf3) | ((state & 3) << 2);
}

/** main.c AIHomeCity: the city on side p's home tile (pstat +0x0E / +0x10). */
export function aiHomeCity(s: GameState, p: number): number {
  const h = s.players[p]!.home;
  return cityAt(s, h.x, h.y);
}

/** main.c AIPickTargetPlayer (PPC FUN_1000df58): the side to go to war with (-1 none). Each side
 *  scores the battles it fought against us, the border cities and the cities it took from us,
 *  our capital in its hands, a 1d10 (rolled for all eight first) and a level bias, plus a
 *  notoriety and size difference; then the vetoes (an ally of an allied human, peace while at war,
 *  unexplored, too early with no battle, enough fronts on it already). The holder of our capital,
 *  untargeted, wins; an unexplored pick is none. */
export function aiPickTargetPlayer(s: GameState, w: World, me: number): number {
  const g = s.ai[me]!;
  const cities = Array<number>(8).fill(0), explored = Array<number>(8).fill(0), capHeld = Array<number>(8).fill(0);
  const taken = Array<number>(8).fill(0), border = Array<number>(8).fill(0), frontTgt = Array<number>(8).fill(0);
  const score = Array<number>(8).fill(0), rnd = Array<number>(8).fill(0);
  const home = aiHomeCity(s, me), myNot = s.players[me]!.notoriety;
  for (let p = 7; p >= 0; p--) rnd[p] = dice(s, 1, 10, 0);
  const cc = Math.min(s.cityCount, AI_CITIES);
  for (let ci = cc - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) continue;
    const o = aiCityOwner(s, ci);
    if (o === 0x0f) continue;
    cities[o]!++;
    if (!(g.cflags[ci]! & 1)) explored[o]!++;
    if (o === me) {
      const orig = s.aiOrig[ci] ?? 0x0f;
      if (orig !== 0x0f) taken[orig]!++;
      const nb = aiNeighbours(s, ci).idx;
      for (let k = 5; k >= 0; k--)
        if (nb[k] !== 0xff && aiCityOwner(s, nb[k]!) !== me && (s.aiOrig[nb[k]!] ?? 0x0f) === me) border[o]!++;   // (the original credits the city's own owner)
    }
  }
  let nFronts = 0, others = 0, holder = -1;
  for (let f = g.frontCount - 1; f >= 0; f--) {
    const fr = g.fronts[f]!;
    if (fr.active) { if (fr.targetPlayer >= 0) frontTgt[fr.targetPlayer]!++; nFronts++; }
  }
  if (home >= 0) { holder = aiCityOwner(s, home); if (holder !== 0x0f && holder !== me) score[holder]! += 20; }
  for (let p = 7; p >= 0; p--) {
    if (cities[p] === 0) continue;
    if (p !== me) others++;
    const hc = aiHomeCity(s, p);
    if (hc >= 0 && aiCityOwner(s, hc) === me) capHeld[p] = 1;
  }
  const level = s.players[me]!.level;
  for (let p = 7; p >= 0; p--) {
    const m = g.battleMem;
    let v = m[5]![p]! * 2 + m[4]![p]! * 2 + m[3]![p]! * 2 + m[2]![p]! + m[1]![p]! + m[0]![p]! * 4 +
      border[p]! * 6 + taken[p]! * 4 + capHeld[p]! * 15 + score[p]! + rnd[p]!;
    if (human(s, me)) v += g.biasA;
    else if (level === 2) v += g.biasD;
    else if (level === 1) v += g.biasB;
    else if (level === 0) v += g.biasC;
    const d1 = Math.abs(myNot - s.players[p]!.notoriety), d2 = Math.abs(cities[me]! - cities[p]!);
    score[p] = v + Math.trunc(d1 / 8) + Math.trunc(d2 / 4);
  }
  let atWar = false;
  for (let p = 7; p >= 0; p--) if (alive(s, p) && p !== me && proposed(s, me, p) === 2) atWar = true;
  if (s.greatest && !human(s, me)) {
    const warH = Array<number>(8).fill(0);
    for (let p = 7; p >= 0; p--) {
      if (!alive(s, p) || human(s, p)) continue;
      for (let q = 7; q >= 0; q--) if (alive(s, q) && human(s, q) && effective(s, p, q) === 2) warH[p] = 1;
    }
    for (let p = 7; p >= 0; p--) if (alive(s, p) && !human(s, p) && (warH[me] || warH[p])) score[p] = 0;
  }
  const turn = s.turn < 2 ? 1 : s.turn;
  for (let p = 7; p >= 0; p--) {
    const early = s.options.quickStart ? 4 : 8;
    if (aiMayAllyHuman(s, me, p)) score[p] = 0;
    if (atWar && proposed(s, me, p) === 0) score[p] = 0;
    if (nFronts === 0 && explored[p] === 0) score[p] = 0;
    if (turn < early && g.battleMem[2]![p]! + g.battleMem[4]![p]! === 0) score[p] = 0;
    if (others > 1 && Math.trunc(cities[p]! / 4) < frontTgt[p]!) score[p] = 0;
  }
  score[me] = 0;
  let best = -1, bestScore = 0;
  for (let p = 7; p >= 0; p--) if (cities[p] !== 0 && bestScore < score[p]!) { best = p; bestScore = score[p]!; }
  if (holder !== -1 && holder !== 0x0f && holder !== me) {
    // the original indexes its per-player front counts by the front number here (kept)
    let targeted = false;
    for (let f = g.frontCount - 1; f >= 0; f--) if (f < 8 && frontTgt[f] === holder) targeted = true;
    if (!targeted) best = holder;
  }
  if (best !== -1 && explored[best] === 0) best = -1;
  return best;
}

/** main.c AIStepDiplomacy (PPC FUN_10011804, step 1): the orphan claim, then (Diplomacy on) the
 *  proposals: Peace to all, Hostile toward a side that took 4 (+2 per its own stance) of our
 *  original cities, War at 8; Hostile/War by its battle record; War on the target and every
 *  front's target; against a dominant side (above 50 %, a human above dominancePct) War and
 *  Peace with the rest; the allying of humans; Peace with the unexplored; a front on a side we
 *  now propose Peace to is given up. */
export function aiStepDiplomacy(s: GameState, w: World, me: number): void {
  const g = s.ai[me]!;
  aiClaimOrphan(s, w, me);
  if (!s.options.diplomacy) return;
  const target = aiPickTargetPlayer(s, w, me);
  const peace = Array<number>(8).fill(0), war = Array<number>(8).fill(0), cities = Array<number>(8).fill(0);
  const explored = Array<number>(8).fill(0), taken = Array<number>(8).fill(0);
  for (let p = 7; p >= 0; p--) {
    aiSetProposed(s, me, p, 0);
    if (p !== me) {
      if (proposed(s, p, me) === 0) peace[p] = 1;
      else if (proposed(s, p, me) === 2) war[p] = 1;
    }
  }
  let total = 0;
  for (let ci = Math.min(s.cityCount, AI_CITIES) - 1; ci >= 0; ci--) {
    if (!realCity(s, w, ci)) continue;
    total++;
    const o = aiCityOwner(s, ci);
    if (o === 0x0f) continue;
    cities[o]!++;
    if (!(g.cflags[ci]! & 1)) explored[o]!++;
    const orig = s.aiOrig[ci] ?? 0x0f;
    if (o === me) { if (orig !== 0x0f) taken[orig]!++; }
    else if (orig === me) taken[o]!++;
  }
  for (let p = 7; p >= 0; p--) {
    if (p === me || !alive(s, p)) continue;
    const k = (peace[p]! - war[p]!) * 2;
    if (taken[p]! < k + 4) { if (k + 8 <= taken[p]!) aiSetProposed(s, me, p, 2); }
    else aiSetProposed(s, me, p, 1);
  }
  for (let p = 7; p >= 0; p--) {
    if (p === me || !alive(s, p)) continue;
    const agg = g.battleMem[3]![p]! + g.battleMem[5]![p]! * 4 + g.battleMem[0]![p]! * 2;
    const k = (peace[p]! - war[p]!) * 2;
    if (agg < k + 5) { if (k + 10 <= agg) aiSetProposed(s, me, p, 2); }
    else { let cur = proposed(s, me, p); if (cur < 2) cur = 1; aiSetProposed(s, me, p, cur); }
  }
  if (target !== -1) aiSetProposed(s, me, target, 2);
  for (let f = 3; f >= 0; f--) if (g.fronts[f]!.active && g.fronts[f]!.targetPlayer >= 0) aiSetProposed(s, me, g.fronts[f]!.targetPlayer, 2);
  {
    let dom = -1, domCities = 0;
    for (let p = 7; p >= 0; p--) {
      if (!alive(s, p)) continue;
      const thr = human(s, p) ? g.dominancePct : 50;
      const pct = Math.trunc((cities[p]! * 100) / (total < 1 ? 1 : total));
      if (domCities < cities[p]! && thr < pct) { dom = p; domCities = cities[p]!; }
    }
    if (dom !== -1 && dom !== me)
      for (let p = 7; p >= 0; p--) {
        if (!alive(s, p)) continue;
        aiSetProposed(s, me, p, p === dom || p === target ? 2 : 0);
      }
  }
  if (g.allyHumans !== 0) {
    let humanWar = false;
    for (let p = 7; p >= 0; p--)
      if (alive(s, p) && !human(s, p) && p !== me && proposed(s, me, p) !== 0 && aiMayAllyHuman(s, me, p)) aiSetProposed(s, me, p, 0);
    // main.c tests the human flag word against 1 (a computer side): gs+0xD0 != 1 is a human
    for (let p = 7; p >= 0; p--) if (alive(s, p) && human(s, p) && effective(s, me, p) === 2) humanWar = true;
    if (humanWar)
      for (let p = 7; p >= 0; p--) if (alive(s, p) && !human(s, p) && s.aiAllyFlag[p] !== 0) aiSetProposed(s, me, p, 0);
  }
  if (s.greatest) {
    const warH = Array<number>(8).fill(0);
    for (let p = 7; p >= 0; p--) {
      if (!alive(s, p) || human(s, p)) continue;
      for (let q = 7; q >= 0; q--) if (alive(s, q) && human(s, q) && effective(s, p, q) === 2) warH[p] = 1;
    }
    for (let p = 7; p >= 0; p--) if (alive(s, p) && !human(s, p) && (warH[me] || warH[p])) aiSetProposed(s, me, p, 0);
  }
  for (let p = 7; p >= 0; p--) if (explored[p] === 0) aiSetProposed(s, me, p, 0);
  for (let f = 3; f >= 0; f--) {
    const fr = g.fronts[f]!;
    if (fr.active && fr.targetPlayer >= 0 && proposed(s, me, fr.targetPlayer) === 0) aiFrontReset(s, me, f);
  }
}
