// The game's event -> sound mapping (the only place that knows both the game events and
// the sound file names). Sound names follow main.c's SND_ ids: assets/sounds/<id>-<name>.wav.
import type { GameEvent } from '../engine/commands';

/** assets/sounds file stems (the numeric prefix is the original's snd resource id). */
export const SND = {
  army: '1000-army',           // SND_ARMY 1000
  army2: '1001-army2',         // SND_ARMY2 1001
  chord: '1002-chord',         // SND_CHORD 1002
  ding: '1003-ding',           // SND_DING 1003
  dramatic: '1004-dramatic',   // SND_DRAMATIC 1004
  orch: '1005-orch',           // SND_ORCH 1005
  splash: '1006-splash',       // SND_SPLASH 1006
  turn: '1007-turn',           // SND_TURN 1007
  war: '1035-war',             // SND_WAR 1035
} as const;

export type SndName = typeof SND[keyof typeof SND];

/** One sound to fire: the name and its gain (1 = the original's effect volume). */
export type SoundHit = { name: SndName; volume?: number };

/** The battle's opening WAR cry, for a human attacker at original speed (main.c
 *  FUN_1002d93c: "snd WAR, played synchronously (~2 s), only for a human mover";
 *  ShowBattle: PlaySound(SND_WAR) then BattleWait(123)). The caller passes `human` —
 *  the attacker's side — because the engine event does not carry it. Fast speed skips
 *  the hold (warIntro), so the sound goes with it. */
export function soundForWarIntro(human: boolean): SoundHit | null {
  return human ? { name: SND.war } : null;
}

/** One recorded battle kill: ARMY when an attacking unit died, ARMY2 when a defending
 *  one did (main.c ShowBattle's kill loop:
 *  `PlaySound(attDied ? SND_ARMY : SND_ARMY2)`, and the FUN_100313d8 comment:
 *  "snd ARMY (attacker unit died) / ARMY2 (defender unit died), 25 ticks").
 *  battle.kills[].side is 1 for the attacker's slot, 0 for the defender's
 *  (engine/battle.ts, in ShowBattle's order). */
export function soundForKill(side: 0 | 1): SoundHit {
  return { name: side === 1 ? SND.army : SND.army2 };
}

/** The invalid-move / error chord (main.c DirectAttackStep:
 *  `PlaySound(SND_CHORD)` on an impassable tile, main.c:16078; the no-path beep
 *  FUN_10017cb4, main.c:37965). */
export function soundForMoveRefused(): SoundHit {
  return { name: SND.chord };
}

/** The turn banner's bong, played as the splash appears (ShowTurnSplash:
 *  "Play turn bong immediately when splash appears (68k CODE_080:1547)", main.c:32190). */
export function soundForTurnBegin(): SoundHit {
  return { name: SND.turn };
}

/** The UI's error beep: main.c maps the invalid-move and no-path feedback to SND_CHORD
 *  (define comment 192: "invalid move / error"), so the flow's SysBeep placeholder
 *  becomes the chord. */
export function soundForBeep(): SoundHit {
  return { name: SND.chord };
}

/** The city-capture notice chord (ShowCityCaptureNotification's first statement:
 *  `PlaySound(SND_CHORD)`, main.c:17039). */
export function soundForCityCaptured(): SoundHit {
  return { name: SND.chord };
}

/** Sounds for one GameEvent (the flow's event loop uses this; the battle's war/kill
 *  sounds have their own calls because they fire at their animation steps, not with the
 *  event). sideEliminated / noHumanLeft stay silent: View 1020's
 *  ShowEliminationNotification has no PlaySound. occupy: the capture notice's chord
 *  (soundForCityCaptured). medal: none (no SND_ in AwardMedal / FUN_1002f194). */
export function soundsForEvent(e: GameEvent): SoundHit[] {
  switch (e.type) {
    case 'turnBegins': return [soundForTurnBegin()];
    case 'moveRefused': return e.reason === 'noPath' ? [soundForMoveRefused()] : [];
    case 'occupy': return [soundForCityCaptured()];
    default: return [];
  }
}
