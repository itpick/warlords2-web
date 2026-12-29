// The menu bar during a game: which titles are enabled in each phase, and which commands are.
// Titles: from the original's shots (banner_t1_full.png / banner_t3_full.png: File, Help;
// hero_t1_full.png: Edit, Help (File greyed); city_t1_full.png: Help only; map_t1_full.png /
// select_t1_full.png: all but Edit and History on turn 1, Edit too with a stack selected;
// t2_full.png / hover_t2_full.png: History from turn 2; ai_t3s_full.png: File, Game, Help). The
// remake's main.c:32728 AdjustGameMenus (PPC FUN_1003f6e8) covers only End Turn (enabled while
// the game is not won, gs+0x15c; nothing wins before milestone 3).
// Commands enabled in M2 (the others wait for their milestone): End Turn 1900, Next Group 1405,
// Move All Armies 1403 on the own turn; Move Group 1402 and Cancel Path 1404 for a selected stack
// with a pending path (PPC FUN_1003d734's 'move' / 'dele' rules); Deselect Group 1408 with a
// selection; Heroes > Search… 1603 by the original's DoSetupMenus rule (engine searchEnabled).
import { HELP_MENU_ID } from '../menubar';
import { hasDestination, pathStepsRemain } from '../../engine/stack';
import { searchEnabled } from '../../engine/search';
import { flagBearer, heroRecords } from '../../engine/heroact';
import type { GameController } from './controller';

export const CMD = {
  undo: 101,
  newGame: 10,
  open: 20, save: 30, saveAs: 32, revert: 34,
  exportSaveFile: 3611, importSaveFile: 3612,
  moveGroup: 1402, moveAll: 1403, cancelPath: 1404, nextGroup: 1405, leaveGroup: 1406, deselect: 1408,
  inspectHeroes: 1600, plantFlag: 1601, heroLevels: 1602,
  search: 1603, endTurn: 1900, saveAndEndTurn: 1907,
} as const;

const FILE = 2, EDIT = 3, ORDERS = 4, REPORTS = 5, HEROES = 6, VIEW = 7, HISTORY = 8, GAME = 9;
const ALL = [FILE, EDIT, ORDERS, REPORTS, HEROES, VIEW, HISTORY, GAME, HELP_MENU_ID];

/** The own turn with the controls live (no window, no AI side, no step animation). */
export function ownTurn(ctl: GameController): boolean {
  const p = ctl.state.players[ctl.state.current];
  return ctl.phase === 'play' && ctl.controlsLive && !!p?.human;
}

/** The selected stack's lead record (the current side's), or undefined. */
function selectedLead(ctl: GameController) {
  const sel = ctl.selection, a = sel ? ctl.state.armies[sel.lead] : undefined;
  return a && a.owner === ctl.state.current && a.x >= 0 ? a : undefined;
}

/** Each menu id (2..9 and Help) -> enabled, for the controller's phase. */
export function menuTitles(ctl: GameController): Record<number, boolean> {
  let on: number[];
  // File is always there for New; its other commands have their own rule (commandEnabled)
  switch (ctl.phase) {
    case 'banner': case 'over': on = [FILE, HELP_MENU_ID]; break;
    case 'city': case 'battle': case 'dialog': on = [FILE, HELP_MENU_ID]; break;
    case 'hero': on = [FILE, EDIT, HELP_MENU_ID]; break;
    case 'ai': case 'remote': on = [FILE, GAME, HELP_MENU_ID]; break;   // a remote human's turn greys the commands like a computer's
    default:
      on = [FILE, ORDERS, REPORTS, HEROES, VIEW, GAME, HELP_MENU_ID];
      if (ctl.state.turn >= 2) on.push(HISTORY);
      if (ctl.selection || ctl.canUndo()) on.push(EDIT);
  }
  return Object.fromEntries(ALL.map(id => [id, on.includes(id)]));
}

/** Whether menu command `cmd` (menus.json command number) is enabled now. */
export function commandEnabled(ctl: GameController, cmd: number): boolean {
  // File menu: Open / Save / Save As when the File title is on and no battle/dialog is up;
  // Revert also needs a current save slot. Save and End Turn is the own turn with nothing waiting.
  const fileOn = !['city', 'hero', 'battle', 'dialog'].includes(ctl.phase);
  if (cmd === CMD.newGame) return true;
  if (cmd === CMD.open || cmd === CMD.save || cmd === CMD.saveAs) return fileOn;
  if (cmd === CMD.revert) return fileOn && ctl.saveName !== null;
  // Export / Import Save File (web-only): in-game, with the File title on — export needs the
  // live state, import replaces it (no store slot), so both wait for no modal flow
  if (cmd === CMD.exportSaveFile || cmd === CMD.importSaveFile) return fileOn;
  if (cmd === CMD.saveAndEndTurn)
    return ownTurn(ctl) && ctl.anim === null && !ctl.state.pending && !ctl.state.decision;
  if (!ownTurn(ctl) || ctl.anim !== null) return false;
  const lead = selectedLead(ctl);
  switch (cmd) {
    case CMD.endTurn: case CMD.nextGroup: case CMD.moveAll: return true;
    case CMD.moveGroup: return !!lead && pathStepsRemain(lead);
    case CMD.cancelPath: return !!lead && hasDestination(lead);
    case CMD.undo: return ctl.canUndo();
    case CMD.deselect: return ctl.selection !== null;
    // PPC FUN_1003f6e8: Inspect Heroes and Hero Levels with any hero; Plant Flag engine flagBearer
    case CMD.inspectHeroes: case CMD.heroLevels: return heroRecords(ctl.state, ctl.state.current).length > 0;
    case CMD.plantFlag: return flagBearer(ctl.state, ctl.w, ctl.selectedArmies().slice(0, 1)) >= 0;
    case CMD.search: return searchEnabled(ctl.state, ctl.w, ctl.selectedArmies());
    default: return false;
  }
}
