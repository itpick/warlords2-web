// The game's music and voice-advisor choices, as the engine makes them: both roll on the game's
// Random() stream (PPC FUN_10092484 picks a tune with FUN_1005f6b0(group, -1) = Dice(1, n, -1);
// FUN_10092c5c is the helmet), so they are part of the game whether or not anything is heard.
// The audio layer only plays what the 'music' and 'voice' events name.
import type { GameEvent } from './commands';
import type { GameState } from './state';
import { dice } from './rng';
import { HERO } from '../data/units';

/** The music states (main.c MUSIC_STATE_*, the audio layer's MUSIC). */
export const MUSIC_STATE = {
  title: 0, turn: 1, aiTurn: 2, victory: 3, hero: 4, temple: 5, sage: 6, promote: 7, medal: 8, peace: 9, peaceNo: 10,
} as const;

const RINT = 1000;
/** The DAT 1002 tune groups FUN_10092484 picks from (main.c LoadAndPlayMusic). */
const TURN_TUNES = [0, 4, 6, 9, 10, 16, 17, 23];   // group 10
const AI_TUNES = [2, 3, 5, 7, 13];                 // group 11

/** main.c LoadAndPlayMusic / PPC FUN_10092484 for the states the engine reaches: the same state
 *  as the last one keeps its tune and rolls nothing; a new one picks its tune with the game's
 *  dice. A human turn: one of eight (Dice(1,8,-1)); a computer turn: one of five (Dice(1,5,-1)),
 *  or with no living human Dice(1,100,0) first (< 6: the hero tune, its one-line group still
 *  rolling Dice(1,1,-1); < 53: a computer tune; else a turn tune); the hero offer: RINT11, no
 *  roll. Pushes { type: 'music' } for the audio layer. */
export function engineMusic(s: GameState, state: number, ev: GameEvent[]): void {
  if (s.music && s.music.state === state) return;
  let tune: number;
  switch (state) {
    case MUSIC_STATE.turn: tune = RINT + TURN_TUNES[dice(s, 1, 8, -1)]!; break;
    case MUSIC_STATE.aiTurn: {
      const noHuman = !s.players.some(p => p.alive && p.human);
      if (!noHuman) { tune = RINT + AI_TUNES[dice(s, 1, 5, -1)]!; break; }
      const r = dice(s, 1, 100, 0);
      if (r < 6) { dice(s, 1, 1, -1); tune = RINT + 11; }
      else if (r < 53) tune = RINT + AI_TUNES[dice(s, 1, 5, -1)]!;
      else tune = RINT + TURN_TUNES[dice(s, 1, 8, -1)]!;
      break;
    }
    case MUSIC_STATE.hero: tune = RINT + 11; break;
    default: return;
  }
  s.music = { state, tune };
  ev.push({ type: 'music', state, tune });
}

/** The voice lines (main.c SND_V*, the snd resource ids). */
const SND_VGOLD00 = 1009, SND_VGOLD01 = 1010, SND_VGOLD01A = 1011, SND_VHERO00 = 1013, SND_VHERO01 = 1014;
const SND_VMESS00 = 1021, SND_VWIN05 = 1027, SND_VWIN05A = 1028;
const LOSE = [1015, 1016, 1017, 1018, 1019, 1019, 1020];          // vlose05, 10, 15, 20, 25, 25, 35
const WIN = [0, 0, 1029, 1030, 1031, 1032, 1033, 1034];          // -, -, vwin10 .. vwin35

/** PPC FUN_10092c5c mode 5 (main.c ShowVoiceAdvisor, 68k CODE_125 FUN_00000fe4), after the human's
 *  turn banner, with the voice on: the city count V (cities below index 99) against the last
 *  level L (gs+0x108+p): V < L: L = V/5*5 and a losing line (its one-line group rolls
 *  Dice(1,1,-1)); V >= L+5: L = V/5*5 and a winning line (vwin10..35: Dice(1,1,-1); else vwin05
 *  or vwin05a: Dice(1,2,-1)); otherwise, on turns divisible by 7 only: gold < 100, > 2800, no
 *  hero, five or more heroes (one line each; the gold line of two rolls Dice(1,2,-1), the others
 *  Dice(1,1,-1)), else one in five (Dice(1,5,0) == 1) a vmess line (Dice(1,4,-1)). Nothing at 40+
 *  cities. On turn 1 the level moves but nothing is said; a spoken line opens the helmet
 *  (HelmetVoice: its blink counter Dice(1,30,10)). Pushes { type: 'voice' } with the line. */
export function helmetComment(s: GameState, p: number, ev: GameEvent[]): void {
  if (s.voice === false) return;
  const level = (s.voiceLevel ??= Array<number>(8).fill(0));
  const mood = (s.voiceMood ??= Array<number>(8).fill(0));
  const turn = s.turn < 1 ? 1 : s.turn;
  let V = 0;
  for (let ci = 0; ci < s.cityCount && ci < 99; ci++) {
    const c = s.cities[ci]!;
    if (c.sType < 2 && c.owner === p) V++;
  }
  if (V >= 40) return;
  const L = ((level[p] ?? 0) << 24) >> 24;                     // a signed byte
  let snd: number;
  if (V < L) {
    const nl = Math.trunc(V / 5) * 5;
    level[p] = nl & 0xff; mood[p] = 2;
    snd = LOSE[Math.min(6, nl / 5)]!;
    dice(s, 1, 1, -1);                                         // FUN_1005f6b0(0x28..0x2e, -1)
  } else if (V >= L + 5) {
    const nl = Math.trunc(V / 5) * 5;
    level[p] = nl & 0xff; mood[p] = 1;
    if (nl >= 10 && nl <= 35) { dice(s, 1, 1, -1); snd = WIN[nl / 5]!; }
    else snd = dice(s, 1, 2, -1) ? SND_VWIN05A : SND_VWIN05;
  } else {
    if (turn % 7 !== 0) return;
    const gold = s.players[p]!.gold;
    let heroes = 0;
    for (const a of s.armies.slice(0, 100)) {
      if (a.owner !== p) continue;
      for (let k = 0; k < 4; k++) if (a.types[k] === HERO) heroes++;
    }
    if (gold < 100) { dice(s, 1, 1, -1); snd = SND_VGOLD00; }
    else if (gold > 2800) snd = dice(s, 1, 2, -1) ? SND_VGOLD01A : SND_VGOLD01;
    else if (heroes === 0) { dice(s, 1, 1, -1); snd = SND_VHERO00; }
    else if (heroes >= 5) { dice(s, 1, 1, -1); snd = SND_VHERO01; }
    else if (dice(s, 1, 5, 0) === 1) snd = SND_VMESS00 + dice(s, 1, 4, -1);
    else return;
  }
  if (turn === 1) return;                                      // the level moved, nothing said
  dice(s, 1, 30, 10);                                          // HelmetVoice: the blink counter
  ev.push({ type: 'voice', player: p, snd });
}
