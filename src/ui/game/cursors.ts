// The map cursor: what a click on a tile would do, as the original decides it before every click
// (PPC FUN_1003b4a4(x, y, 1); 68k CODE_046 FUN_00000436's switch dispatches on it). The view
// shows crsr 1000 + type, set only when the id changes (PPC FUN_10083144; main.c SetCrsrId).
import { MAP_H, MAP_W, T } from '../../data/scenario';
import { isRazed, terrainAt } from '../../engine/terrain';
import { EMPTY } from '../../engine/armies';
import { fogBit } from '../../engine/fog';
import { ARMY_EMBARKED_BIT, PMODE_FLYING, PMODE_GROUND, pathBuildStack } from '../../engine/move';
import type { Point } from '../../engine/state';
import { MAX_ARMIES } from '../../engine/state';
import type { Mods } from '../events';
import type { GameController } from './controller';

/** The cursor types (main.c MapCursorType). */
export const Cur = { None: 0, Boat: 2, City: 3, Option: 4, Select: 5, Move: 6, Ruin: 7, Attack: 8, Advisor: 9, AttackTreaty: 10, SetPath: 11 } as const;

const DIPLO_PEACE = 0, DIPLO_WAR = 2;   // gs+0x1582 bits 0-1

/** main.c PathCityOwnerAt: the owner of the city (not site) whose 2x2 holds (x,y); -2 when none. */
function cityOwnerAt(ctl: GameController, x: number, y: number): number {
  const s = ctl.state, n = Math.min(s.cities.length, 139);
  for (let i = 0; i < n; i++) {
    const c = s.cities[i]!;
    if (c.sType >= 2 || x - c.x < 0 || x - c.x > 1 || y - c.y < 0 || y - c.y > 1) continue;
    return isRazed(s, ctl.w, c) ? -2 : c.owner;
  }
  return -2;
}

/** main.c MapCursorType (PPC FUN_1003b4a4): 0 none, 2 move by sea, 3 city info, 4 Option (pan),
 *  5 select own stack, 6 move by land, 7 ruin, 8 attack, 9 Military Advisor (Shift), 10 attack
 *  breaking a treaty, 11 Command: set the path. The keys are the original's GetKeys tests: 0x38
 *  Shift, 0x3A Option, 0x37 Command. */
export function mapCursorType(ctl: GameController, tile: Point, mods: Mods): number {
  const s = ctl.state, w = ctl.w, cur = s.current, tx = tile.x, ty = tile.y;
  if (cur < 0 || cur > 7 || !s.players[cur]!.human || ctl.remote) return Cur.None;
  if (tx < 0 || tx >= MAP_W || ty < 0 || ty >= MAP_H) return Cur.None;
  const terr = terrainAt(s, w, tx, ty), isCity = terr === T.CITY;
  const n = Math.min(s.armies.length, MAX_ARMIES);
  let armyBit = false, owner = 15;
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.types[0] === EMPTY) continue;
    if (a.x === tx && a.y === ty) { armyBit = true; owner = a.owner; break; }
  }
  if (!armyBit && isCity) {
    const co = cityOwnerAt(ctl, tx, ty);
    owner = co >= 0 && co < 8 ? co : 15;
  }
  if (owner > 15) owner = 15;
  const leadIdx = ctl.selection?.lead ?? -1;
  let sel = leadIdx >= 0 && leadIdx < n ? s.armies[leadIdx] : undefined;
  if (sel && sel.owner !== cur) sel = undefined;
  let dist = 0, selTerr: number = T.PLAINS, embarked = false, mode: number = PMODE_GROUND;
  if (sel) {
    const d2 = (tx - sel.x) * (tx - sel.x) + (ty - sel.y) * (ty - sel.y);
    let r = 0;
    while ((r + 1) * (r + 1) <= d2) r++;            // FUN_1000a884: (int)sqrt
    dist = r;
    selTerr = terrainAt(s, w, sel.x, sel.y);
    embarked = (sel.status & ARMY_EMBARKED_BIT) !== 0;
    mode = pathBuildStack(s, w, ctl.selectedArmies()).mode;
  }
  const shift = mods.shift;
  if (mods.option) return Cur.Option;
  if (s.options.hiddenMap && !fogBit(s.fogExplored, cur, tx, ty)) return Cur.None;
  if (sel) {
    if (dist < 2 && owner !== cur && (isCity || armyBit)) {
      const landish = (t: number) => t === T.SHORE || t === T.WATER || t === T.CITY || t === T.BRIDGE;
      const attack = embarked
        ? !(mode === PMODE_GROUND && selTerr === T.SHORE && !landish(terr))
        : !(mode === PMODE_GROUND && terr === T.SHORE && !landish(selTerr));
      if (attack) {
        let t: number = Cur.Attack;
        if (s.options.diplomacy && owner !== 15) {
          const shown = s.diplomacy[cur * 8 + owner]! & 3;
          if (isCity) t = shown === DIPLO_WAR ? Cur.Attack : Cur.AttackTreaty;
          else t = shown === DIPLO_PEACE ? Cur.AttackTreaty : Cur.Attack;
        }
        return shift && s.options.militaryAdvisor ? Cur.Advisor : t;
      }
    }
    if (mods.command) return (isCity || armyBit) && owner !== cur ? Cur.None : Cur.SetPath;
  }
  if (isCity && owner !== cur) return shift ? Cur.None : Cur.City;
  if (!sel || dist < 1) {
    if (!armyBit || owner !== cur) {
      if (terr === T.RUIN) return shift ? Cur.None : Cur.Ruin;
      if (isCity) return shift ? Cur.None : Cur.City;
      return Cur.None;
    }
    return shift ? Cur.None : Cur.Select;
  }
  if (!shift) {
    if (mode === PMODE_FLYING) return Cur.Move;
    return terr === T.WATER || terr === T.SHORE ? Cur.Boat : Cur.Move;
  }
  if (!armyBit || owner !== cur) {
    if (terr === T.RUIN) return Cur.Ruin;
    if (isCity) return Cur.City;
    return Cur.None;
  }
  return Cur.Select;
}
