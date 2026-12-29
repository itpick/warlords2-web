// The View menu and the Game menu's windows: which commands are enabled (PPC FUN_1003f6e8), and
// which city or ruin the View menu's city window opens on (PPC FUN_10025758: the one nearest the
// centre of the map view).
import { MAP_H, MAP_W, TILE } from '../../data/scenario';
import { fogBit } from '../../engine/fog';
import type { Point } from '../../engine/state';
import type { GameController } from './controller';

/** The City window's tabs as the View menu names them (1702 + tab). */
export const TAB_RUINS = 4;

/** The tile in the middle of the map view (gs+0x17E / 0x180). */
export function viewCentre(ctl: GameController): Point {
  const sc = ctl.tile(), v = ctl.view, L = ctl.layout;
  return { x: Math.trunc((v.x + Math.trunc(L.mapViewW / 2)) / sc / TILE), y: Math.trunc((v.y + Math.trunc(L.mapViewH / 2)) / sc / TILE) };
}

/** Hidden Map: any of the 2x2 tiles seen. */
function explored(ctl: GameController, x: number, y: number): boolean {
  const s = ctl.state;
  if (!s.options.hiddenMap) return true;
  return [[0, 0], [1, 0], [0, 1], [1, 1]].some(([dx, dy]) =>
    x + dx! < MAP_W && y + dy! < MAP_H && fogBit(s.fogExplored, s.current, x + dx!, y + dy!));
}

/** FUN_1000a884: the whole-number distance; the first of equals wins. */
function nearest(ctl: GameController, from: Point, lo: number, hi: number, ok: (i: number) => boolean): number {
  let best = -1, bd = Infinity;
  for (let i = lo; i < hi; i++) {
    if (!ok(i)) continue;
    const c = ctl.state.cities[i]!;
    const d = Math.trunc(Math.sqrt((c.x - from.x) ** 2 + (c.y - from.y) ** 2));
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

/** The nearest explored city of any owner (the Info / Cities pane), or -1. */
export function nearestCity(ctl: GameController, from: Point): number {
  return nearest(ctl, from, 0, ctl.state.cityCount, i => {
    const c = ctl.state.cities[i]!;
    return c.sType < 2 && explored(ctl, c.x, c.y);
  });
}

/** The nearest of the current side's cities (Build, Production, Vectoring), or -1. */
export function nearestOwnCity(ctl: GameController, from: Point): number {
  return nearest(ctl, from, 0, ctl.state.cityCount, i => {
    const c = ctl.state.cities[i]!;
    return c.sType < 2 && c.owner === ctl.state.current;
  });
}

/** The nearest ruin or temple the side knows of and has explored (FUN_1002c200), or -1. */
export function nearestSite(ctl: GameController, from: Point): number {
  const s = ctl.state;
  return nearest(ctl, from, s.cityCount, s.cities.length, i => {
    const c = s.cities[i]!;
    return c.sType >= 2 && ((c.site.known ?? 0) & (1 << s.current)) !== 0 && explored(ctl, c.x, c.y);
  });
}

export function hasOwnCity(ctl: GameController): boolean {
  return nearestOwnCity(ctl, { x: 0, y: 0 }) >= 0;
}
