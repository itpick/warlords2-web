// The one way to change the game (spec "Commands"): apply() clones the state, runs the
// command's handler on the clone and returns it with the events the UI plays.
import type { World } from '../data/world';
import type { Find } from './search';
import type { Army, GameState, Point, HeroOffer } from './state';
import type { AiTraceSnapshot } from './aiTrace';
import { handlers } from './registry';
// the modules whose handlers register themselves with handle()
import './heroes';
import './production';
import './cityraze';
import './move';
import './turn';
import './attack';
import './victory';
import './save';
import './search';
import './orders';
import './heroact';
import './quests';
import './diplomacy';
import './endgame';
import './gamesettings';

export type Command =
  | { type: 'answerHero'; hire: boolean; name: string; female: boolean }
  | { type: 'setProduction'; city: number; unitType: number }      // -1 = stop (STOP + Done)
  | { type: 'buySlot'; city: number; slot: number; unitType: number }   // Build Production (View 3310)
  | { type: 'doneBuying'; city: number }                            // its Done: slots re-sorted
  | { type: 'raze'; city: number }                                  // Build > Raze (FUN_1004f388)
  | { type: 'select'; armies: number[] }                           // marks them visited
  | { type: 'move'; armies: number[]; to: Point }                  // set orders and run (click / drag release)
  | { type: 'setPath'; armies: number[]; to: Point }               // Command-click: orders only
  | { type: 'runOrders'; armies: number[] }                        // a plain click with a pending path; Move Group
  | { type: 'cancelPath'; armies: number[] }
  | { type: 'step'; armies: number[]; dir: number }                // MoveSelectedArmyBy, dir 0..7 = N, NE, E, SE, S, SW, W, NW
  | { type: 'defend'; armies: number[] }                          // Defend 0x57F, then Next Group
  | { type: 'disband'; armies: number[] }                         // Disband Group, confirmed
  | { type: 'fightOrder'; order: number[] }                       // the Fight Order window's Done: 29 places by unit type
  | { type: 'signpost'; army: number; line1: string; line2: string }  // Change Signpost's OK
  | { type: 'resign' }
  | { type: 'leaveGroup'; armies: number[] }                       // Leave Group 0x57E: the turn's skip bit, MP kept
  | { type: 'nextGroup' }
  | { type: 'setGroups'; slots: { army: number; group: number; selected?: boolean }[] }   // StackCommitGroups: group tags
  | { type: 'moveAll'; armies: number[] }                          // Move All Armies; armies = the selection
  | { type: 'endTurn' }
  | { type: 'answerTreaty'; yes: boolean }
  | { type: 'answerVictory'; choice: number }          // Task 6 registers it; the union is added here
  | { type: 'search'; armies: number[]; sage?: { choice: 'money' } | { choice: 'maps'; at: Point } | { choice: 'items'; site: number } }  // Heroes > Search… / the "?" slot (FUN_1005447c): the selection, lead first
  | { type: 'leaveItem'; item: number }                            // View 4100's Done on a found item
  | { type: 'takeItem'; army: number; item: number }             // Inspect Heroes: pick up (item index)
  | { type: 'dropItem'; army: number; item: number }
  | { type: 'plantFlag'; army: number }                            // Heroes > Plant Flag
  | { type: 'takeQuest'; armies: number[] }                        // View 4110's Quest: the stack's hero
  | { type: 'checkItemQuest' }                                     // Inspect Heroes closed / an item taken
  | { type: 'propose'; side: number; state: number }   // Diplomatic Action (View 4302)
  | { type: 'answerPeace'; accept: boolean }           // the computer sides' Offer of Peace
  | { type: 'gameSettings'; players: { human: boolean; enhanced: boolean; observe: boolean }[] }   // Game Settings' OK
  | { type: 'save' };

/** A notice line: a DAT index, and the name or number a `%s` in it takes. */
export type Line = { dat: number; name?: string; n?: number };

/** FUN_1002f194's award: the six DAT indices of the medal window, already rolled for a human. */
export type MedalAward = {
  type: number; medals: number; oldStr: number; newStr: number; moveUp: boolean;
  lines: [number, number, number, number, number, number];   // the six DAT indices, already rolled
};

export type GameEvent =
  | { type: 'turnBegins'; player: number; turn: number; trace?: AiTraceSnapshot }  // banner; the UI centres on the capital first; trace = the Phase 2 dump at the human's turn start
  | { type: 'heroOffer'; offer: HeroOffer }                        // waits for answerHero
  | { type: 'heroHired'; army: number; allies: number }
  | { type: 'heroPromoted'; army: number; name: string; female: boolean; level: number; str: number; strGain: number; move: number }   // View 4020
  | { type: 'cityProduction'; city: number }                       // turn-1 production windows, one per owned city
  | { type: 'aiTurn'; player: number }                             // a computer side's turn starts (ExecuteAITurn)
  | { type: 'aiProgress'; player: number; progress: number }       // AISetProgress: the info strip's percentage
  | { type: 'aiShow'; player: number; lead: number; armies: Army[]; owners: number[] }   // AIShowStack: the stack selected (halo), view on it; the armies / city owners as they stand now
  | { type: 'aiStep'; player: number; armies: number[]; at: Point } // AIAnimateStep: the shown stack (indices of the last aiShow) one step on, 1 tick
  | { type: 'aiTurnEnd'; player: number; trace?: AiTraceSnapshot }  // FUN_1000d808: the computer side's turn is over; trace = the Phase 2 dump (before the closing stance-drop)
  | { type: 'moved'; armies: number[]; path: Point[] }             // committed steps, for animation
  | { type: 'moveRefused'; reason: 'noPath' | 'noMoves' }          // noPath beeps SND_CHORD
  | { type: 'stoppedShort'; armies: number[] }                     // moved, stopped before the target, orders kept
  | { type: 'battle'; at: Point; city: number; won: boolean; defSide: number; attSide: number;
      defSprites: number[]; attSprites: number[]; kills: { side: 0 | 1; type: number }[];
      lines: [Line | null, Line | null]; loot: number }
  | { type: 'treaty' }                                  // the question is state.decision
  | { type: 'medal'; award: MedalAward }
  | { type: 'nextGroupSelected'; armies: number[] }
  | { type: 'moveAllGroup'; armies: number[]; from: Point }        // Move All selects this group (on `from`), its moves follow
  | { type: 'nothingToSelect' }
  | { type: 'sideEliminated'; player: number; line: number }     // View 1020: DAT `line` (206..210) with the side's name
  | { type: 'noHumanLeft' }                                       // View 1020 two lines: DAT 215, 216
  | { type: 'occupy'; city: number }
  | { type: 'pillageReport'; sack: boolean; city: number; gold: number; types: number[]; kept: number }
  | { type: 'razed'; city: number }
  | { type: 'blessed'; site: number; count: number }              // FUN_10052900: View 1020, DAT 334 / 335 / 336 by the count
  | { type: 'searched'; site: number; hero: string; guardian: number; slain: boolean; found: Find }  // View 4100
  | { type: 'questFailed'; player: number; lines: [number, number] }   // View 1020: the two "Alas!" DAT lines
  | { type: 'questCompleted'; player: number; kind: number; arg: number; ally: number; hero: string; at: Point }  // View 4200; kind 0 item, 1 site, 2 gold, 3 allies
  | { type: 'diplomacy'; player: number; other: number; war: boolean }   // DAT 581 / 580, during a computer's turn
  | { type: 'peaceOffer' }                                        // View 4500; waits for answerPeace
  | { type: 'gameWon'; player: number }                           // View 4510
  | { type: 'saved' };

export type Applied = { state: GameState; events: GameEvent[] };

/** Runs command `c` on a copy of `state`; the input is never changed. A command type with no
 *  registered handler throws. */
export function apply(state: GameState, c: Command, w: World): Applied {
  const h = handlers[c.type];
  if (!h) throw new Error(`unknown command ${(c as { type: string }).type}`);
  const s = structuredClone(state), events: GameEvent[] = [];
  h(s, c as never, w, events);
  return { state: s, events };
}

export { applySetup, type SetupCommand } from './setup';
