// The AI's stack movement (main.c AIMoveStack; PPC FUN_10018180 -> FUN_10017cb4
// -> FUN_10043e60 / FUN_10017844 / FUN_100171d4): the order-to-path translation.
// The PPC FUN_10018180 is a thin wrapper: the lead record global's ground-item
// pickup (FUN_100169c0), the path (FUN_10017cb4 -> FUN_10043e60 = the web's
// wavefront), the executor (FUN_10017844 = the web's executePathSteps), then the
// lead-on-target check (unit[0]/[1] vs unit[9]/[10]: the AI dest clears to -1/-1
// and the result is 4). The battle / attack gate (FUN_10017ddc, PathAttack,
// FUN_100180d0) stays out: results 3 and 5 come back to the caller, which fights
// — that is a later task. Rolls nothing. Not called from aiTurn.
import type { World } from '../data/world';
import { MAP_W, MAP_H } from '../data/scenario';
import type { GameState } from './state';
import type { GameEvent } from './commands';
import { pathBuildStack, moversMinMP, wavefrontPath, executeAIPathSteps } from './move';
import { aiStackLead, aiGroundPickup } from './ai';

/** The stack's side (main.c sAIMe, set from the moving records): the first
 *  listed record's owner, 0x0F when none is alive. */
function aiStackSide(s: GameState, recs: number[]): number {
  for (const r of recs) {
    const a = s.armies[r];
    if (a && (a.types[0] ?? 0xff) !== 0xff) return a.owner;
  }
  return 0x0f;
}

/** main.c AIMoveStack (PPC FUN_10018180(destX, destY)): path and move the
 *  stack toward (dx, dy) once. The pickup runs at the lead's tile (main.c
 *  28314-28318: the stack's first hero record; the PPC passes the lead's
 *  coordinates and FUN_100169c0 ignores a record without a hero). The path
 *  is computed from the lead's tile; `len < 0` (no path) is 1 (FUN_10017cb4
 *  PPC_0001.c:12348-12353). The executor walks as many steps as the stack's
 *  MP allows and pays their cumulative cost from every mover. On the lead's
 *  arrival the AI dest of every record still listed is cleared (main.c
 *  28360-28361; PPC 12528-12531) and the result is 4. main.c 28360 clears
 *  the orders of s->rec, the list the caller holds, so this port writes the
 *  caller's list. Returns 0 with an empty stack, a bad destination, no MP,
 *  or a move that never started (main.c 28306-28307 and the PPC's FUN_
 *  10017cb4 spend result: the stack cannot move this turn); 1 no path; 4
 *  arrived; else the executor's result (3 blocked by an army, 5 blocked by
 *  a foreign city, 2 spent on the way). No dice. Not called from aiTurn. */
export function aiMoveStack(
  s: GameState, w: World, recs: number[], dx: number, dy: number, ev: GameEvent[],
): number {
  if (recs.length === 0) return 0;
  if (dx < 0 || dy < 0 || dx >= MAP_W || dy >= MAP_H) return 0;
  const leadRec = aiStackLead(s, aiStackSide(s, recs), recs);
  const lead = s.armies[leadRec];
  if (!lead) return 0;
  // FUN_100169c0 at the lead's tile (main.c 28314-28318): the first hero
  // record of the list picks up; a record without a hero writes nothing.
  for (const r of recs) if (aiGroundPickup(s, r)) break;
  const x = lead.x, y = lead.y;
  if (x === dx && y === dy) {
    // PPC 12528: the lead already stands on its target; the AI dest clears
    // (the PPC's unit[9]/[10] = -1) and the result is 4.
    for (const k of recs) {
      const o = s.aiOrders[k];
      if (o) { o.destX = -1; o.destY = -1; }
    }
    return 4;
  }               // PPC 12528: arrival before the path
  const m = pathBuildStack(s, w, recs);
  if (m.movers.length === 0) return 0;
  if (moversMinMP(s, m) <= 0) return 0;             // nothing moves this turn
  const dirs = wavefrontPath(s, w, m, { x, y }, { x: dx, y: dy });
  if (dirs === null) return 1;                      // FUN_10017cb4: no path
  const r = executeAIPathSteps(s, w, m, dirs, { x: dx, y: dy }, ev);
  const after = s.armies[leadRec]!;
if (after.x === dx && after.y === dy) {
    // main.c 28360-28361 / PPC 12528-12531: the lead on its target clears
    // the AI dest of the caller's records and the result is 4.
    for (const k of recs) {
      const o = s.aiOrders[k];
      if (o) { o.destX = -1; o.destY = -1; }
    }
    return 4;
  }
  return r.result;
}
