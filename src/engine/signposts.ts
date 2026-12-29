// The signposts: the scenario's 'SGN ' 10000 resource (the random generator writes the same
// layout), a little-endian count then 0x68-byte records {x, y shorts, line 1 [50], line 2 [50]},
// one for each tile of terrain type 9. Orders > Change Signpost edits a record's two lines
// (PPC FUN_1005bdb8) and the original writes the resource back into the saved game; here the
// game state carries the list once a sign has been changed.
import type { World } from '../data/world';
import { cstr, le16 } from '../data/bytes';
import type { GameState } from './state';

export type Sign = { x: number; y: number; line1: string; line2: string };

/** The terrain type of a signpost tile (gs+0x711 table value 9). */
export const SIGN_TERRAIN = 9;
/** The 50-byte record fields hold 49 characters and the NUL. */
export const SIGN_LINE = 49;
/** What the dialog's edit fields take: the fMaxChars of View 3900's 'lin1' / 'lin2' (30). */
export const SIGN_EDIT = 30;
const REC = 0x68;

export function parseSigns(sgn: Uint8Array | undefined): Sign[] {
  if (!sgn || sgn.length < 2) return [];
  const n = Math.min(le16(sgn, 0), Math.floor((sgn.length - 2) / REC));
  return Array.from({ length: Math.max(0, n) }, (_, i) => {
    const o = 2 + i * REC;
    return { x: le16(sgn, o), y: le16(sgn, o + 2), line1: cstr(sgn, o + 4, 50), line2: cstr(sgn, o + 0x36, 50) };
  });
}

export const signsOf = (s: Pick<GameState, 'signs'>, w: World): Sign[] => s.signs ?? parseSigns(w.scenario.sgn);

/** PPC FUN_1005ba1c: the two lines of the signpost on (x, y); a tile with no record, or a blank
 *  one, reads "x, y" on the first line. */
export function signLines(s: Pick<GameState, 'signs'>, w: World, x: number, y: number): [string, string] {
  const r = signsOf(s, w).find(g => g.x === x && g.y === y);
  return r && (r.line1 || r.line2) ? [r.line1, r.line2] : [`${x}, ${y}`, ''];
}
