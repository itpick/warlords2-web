// This replica's save document, version 1 JSON. Not a Mac save file. encodeSave / decodeSave are
// pure. The save command itself only clears the path cache (FUN_1001e3ec -> FUN_1004248c).
import type { World } from '../data/world';
import { handle } from './registry';
import { newPathCache } from './move';
import type { GameState } from './state';
import { blankAIAllyFlag, blankAIBlocks, blankAIOrig } from './ai';
import { blankNbDist, blankNbIdx } from './aiNb';
import { blankHistoryLines } from './history';
import { HERO } from '../data/units';
import { unitTableSync } from './unitTable';

/** JSON has no typed arrays: a Uint8Array rides as `{ u8: base64 }`. */
function encodeValue(_k: string, val: unknown): unknown {
  if (val instanceof Uint8Array)
    return { u8: btoa(Array.from(val, b => String.fromCharCode(b)).join('')) };
  return val;
}

export function encodeSave(s: GameState): string {
  return JSON.stringify({ v: 1, state: s }, encodeValue);
}

function revive(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(revive);
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.u8 === 'string' && Object.keys(o).length === 1) {
      const bin = atob(o.u8);
      const u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      return u;
    }
    for (const k of Object.keys(o)) o[k] = revive(o[k]);
    return o;
  }
  return v;
}

export function decodeSave(text: string, w: World): GameState {
  const doc = JSON.parse(text) as { v?: number; state?: GameState };
  if (doc.v !== 1 || !doc.state) throw new Error('save: unknown version');
  const s = revive(doc.state) as GameState;
  if (!Array.isArray(s.ai) || s.ai.length !== 8) s.ai = blankAIBlocks();
  if (!Array.isArray(s.aiOrders)) s.aiOrders = [];
  if (!Array.isArray(s.aiOrig) || s.aiOrig.length !== 140) {
    s.aiOrig = blankAIOrig();
    s.aiOrigValid = false;
  } else if (typeof s.aiOrigValid !== 'boolean') s.aiOrigValid = false;
  if (!Array.isArray(s.aiAllyFlag) || s.aiAllyFlag.length !== 8) s.aiAllyFlag = blankAIAllyFlag();
  if (!Array.isArray(s.nbIdx) || s.nbIdx.length !== 840) s.nbIdx = blankNbIdx();
  if (!Array.isArray(s.nbDist) || s.nbDist.length !== 840) s.nbDist = blankNbDist();
  if (typeof s.nbValid !== 'boolean') s.nbValid = false;
  if (!Array.isArray(s.historyLines) || s.historyLines.length !== 8) s.historyLines = blankHistoryLines();
  if (!Array.isArray(s.history)) s.history = [];
  // saves from before the fix drew a female hero with sprite 0x1D (the side's Standard)
  for (const a of s.armies) if (a.types[0] === HERO && a.sprite === 0x1d) a.sprite = HERO;
  // saves from before the unit-table indices: every unit takes one in record and slot order
  // (main.c LoadGameFromFile: UidReset + UidSync)
  if (s.armies.some(a => !Array.isArray(a.uid) || a.uid.length !== 4)) {
    for (const a of s.armies) a.uid = [-1, -1, -1, -1];
  }
  unitTableSync(s);
  s.pathCache = newPathCache();
  if (s.scenario !== w.scenario.file) throw new Error('save: different scenario');
  return s;
}

handle('save', (s, _c, _w, ev) => {
  if (s.over) throw new Error('save: the game is over');
  if (s.pending) throw new Error('save: a decision waits');
  if (s.decision) throw new Error('save: a decision waits');
  s.pathCache = newPathCache();
  ev.push({ type: 'saved' });
});
