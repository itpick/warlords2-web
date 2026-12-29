// The in-game windows at 1024x768 (main.c:35700-35790 creates them; 36019 LayoutMapScrollBars).
//
// The wide screen mode (docs/superpowers/plans/2026-10-10-wide-mode.md) turns these constants
// into the layout function at the bottom: the classic constants stay for the golden tests and
// every wide-off screen, and gameLayout on the classic viewport reproduces them exactly — the
// wide geometry is the same formulas evaluated on the real viewport size.
import { rect, type Rect } from '../../gfx/bitmap';
import type { ZoomLevel } from './wide';
import { ZOOM_SCALES } from './wide';

/** "untitled", the map document window's content: (10,40)-(W-223,H-3). */
export const MAP_CONTENT = rect(10, 40, 801, 765);
/** The scroll bars' width (main.c SCROLLBAR_W/H: the map area ends 15 px before the content's edge). */
export const SCROLLBAR = 15;
/** TTurnView's width: the h scroll bar starts at window x 195 (screen 205) in the original's
 *  shots (M2 Task 5; main.c TURN_VIEW_W, which said 199 when the plan was written). */
export const TURN_VIEW_W = 195;
/** The map view: the content minus the scroll bars (main.c DrawMapInWindow winRect). */
export const MAP_VIEW_W = 776, MAP_VIEW_H = 710;
/** The floating windows' contents. */
export const OVERVIEW = rect(797, 34, 1021, 346), CONTROL = rect(797, 362, 1021, 476), INFO = rect(797, 492, 1021, 621);

const CW = MAP_CONTENT.right - MAP_CONTENT.left, CH = MAP_CONTENT.bottom - MAP_CONTENT.top;   // 791 x 725
/** The window scroll bars and the grow box (screen coordinates; the bars overlap the frame by 1 px). */
export const VBAR = rect(MAP_CONTENT.left + CW - SCROLLBAR, MAP_CONTENT.top - 1, MAP_CONTENT.left + CW + 1, MAP_CONTENT.top + CH - SCROLLBAR + 1);
export const HBAR = rect(MAP_CONTENT.left + TURN_VIEW_W, MAP_CONTENT.top + CH - SCROLLBAR, MAP_CONTENT.left + CW - SCROLLBAR + 1, MAP_CONTENT.top + CH + 1);
export const GROW = rect(MAP_CONTENT.right - SCROLLBAR, MAP_CONTENT.bottom - SCROLLBAR, MAP_CONTENT.right, MAP_CONTENT.bottom);

/** The viewport the game desktop fills (the browser window's client area in CSS px; the canvas
 *  and the Port are this size in wide mode, 1024x768 classic). */
export type Viewport = { width: number; height: number };
/** The classic screen: gameLayout on it is the constants above (the golden geometry). */
export const CLASSIC: Viewport = { width: 1024, height: 768 };

/** The zoom's tile scale: level 1 = 40 px tiles (the original), 2 = 30, 3 = 20. */
export function tileScale(zoom: ZoomLevel): number {
  return zoom === 0 ? 1.25 : zoom === -1 ? 1.75 : ZOOM_SCALES[zoom - 1]!;
}

export interface Layout {
  /** The map document window's content (title bar, scroll bars, turn strip live on it). */
  readonly mapContent: Rect;
  /** The map view inside the content, the scroll bars taken off (main.c DrawMapInWindow winRect). */
  readonly mapViewW: number;
  readonly mapViewH: number;
  /** TTurnView's width (the h bar starts here): window chrome, the same at every viewport. */
  readonly turnViewW: number;
  /** The floating windows' contents: the classic sizes, right-pinned in wide mode. */
  readonly overview: Rect;
  readonly control: Rect;
  readonly info: Rect;
  /** The scroll bars and the grow box (screen coordinates). */
  readonly vbar: Rect;
  readonly hbar: Rect;
  readonly grow: Rect;
  /** The touch view's fixed right-hand column behind the floaters (absent elsewhere). */
  readonly dock?: Rect;
  /** The touch view: where each panel is shown enlarged, and where the page's buttons go. */
  readonly places?: { readonly overview: Rect; readonly control: Rect; readonly info: Rect };
  readonly buttons?: Rect;
  /** The map's and the game's names, over the buttons. */
  readonly title?: Rect;
}

/** The classic layout: one frozen object with the constants' values (L === gameLayout(CLASSIC)). */
export const CLASSIC_LAYOUT: Layout = Object.freeze({
  mapContent: MAP_CONTENT, mapViewW: MAP_VIEW_W, mapViewH: MAP_VIEW_H, turnViewW: TURN_VIEW_W,
  overview: OVERVIEW, control: CONTROL, info: INFO, vbar: VBAR, hbar: HBAR, grow: GROW,
});

// The classic margins the wide formulas keep: the content's edges at 10/40/3 in from the
// screen, the floaters' right edge 3 px in (1024 - 1021), and the map window sliding 4 px
// under the floaters (801 - 797: the bevel and shadow hide under the windoids, as drawn).
const CONTENT_LEFT = MAP_CONTENT.left, CONTENT_TOP = MAP_CONTENT.top;
const CONTENT_BOTTOM_INSET = CLASSIC.height - MAP_CONTENT.bottom;
const FLOATER_RIGHT_INSET = CLASSIC.width - OVERVIEW.right;
const MAP_OVER_FLOATERS = MAP_CONTENT.right - OVERVIEW.left;

/** The touch view shows the info panel in this much of its height (infowin.ts closes up its
 *  margins to fit). */
export const INFO_SHOWN = 3 / 4;

/** The wide-mode geometry of a viewport and zoom: the formulas of the constants evaluated on
 *  the real size. gameLayout(CLASSIC, 1) equals the constants exactly (checked in widemode). */
export function gameLayout(vp: Viewport, zoom: ZoomLevel = 1, docked = false): Layout {
  if (!docked && vp.width === CLASSIC.width && vp.height === CLASSIC.height && zoom === 1) return CLASSIC_LAYOUT;
  const right = vp.width - FLOATER_RIGHT_INSET;                        // the floaters' right edge
  // docked, the panels have no title bars: they stack from the top, a 5 px
  // line between them
  const up = docked ? OVERVIEW.top : 0;
  const overview = rect(right - (OVERVIEW.right - OVERVIEW.left), OVERVIEW.top - up, right, OVERVIEW.bottom - up);
  const control = rect(right - (CONTROL.right - CONTROL.left), docked ? overview.bottom + 5 : CONTROL.top, right,
    docked ? overview.bottom + 5 + (CONTROL.bottom - CONTROL.top) : CONTROL.bottom);
  const info = rect(right - (INFO.right - INFO.left), docked ? control.bottom + 5 : INFO.top, right,
    docked ? control.bottom + 5 + (INFO.bottom - INFO.top) : INFO.bottom);
  // the map content fills the space between the menu bar, the left edge and the floaters
  // docked, the map stops short of the column instead of sliding under it
  // docked, the control and info panels are shown at twice their size; the minimap keeps what
  // height is left, the page's buttons beside it
  const PW = OVERVIEW.right - OVERVIEW.left, GAP = 5;
  const colLeft = vp.width - 2 * PW;
  const ch2 = 2 * (CONTROL.bottom - CONTROL.top), ih2 = Math.round(2 * INFO_SHOWN * (INFO.bottom - INFO.top));
  const mini = Math.min(4 / 3, (vp.height - ch2 - ih2 - 2 * GAP) / (OVERVIEW.bottom - OVERVIEW.top));
  const miniW = Math.round(PW * mini), miniH = Math.round((OVERVIEW.bottom - OVERVIEW.top) * mini);
  const places = {
    overview: rect(colLeft, 0, colLeft + miniW, miniH),
    control: rect(colLeft, miniH + GAP, vp.width, miniH + GAP + ch2),
    info: rect(colLeft, miniH + 2 * GAP + ch2, vp.width, miniH + 2 * GAP + ch2 + ih2),
  };
  // upright, rows instead of a column: the minimap and the page's buttons along the top, the
  // control and info panels side by side across the bottom, the map between
  const upright = docked && vp.height > vp.width;
  const half = Math.trunc((vp.width - GAP) / 2), k = half / PW;
  const ctlH = Math.round((CONTROL.bottom - CONTROL.top) * k), infoH = Math.round((INFO.bottom - INFO.top) * INFO_SHOWN * k);
  const rowTop = vp.height - Math.max(ctlH, infoH);
  const upW = Math.round(1.75 * PW), upH = Math.round(1.75 * (OVERVIEW.bottom - OVERVIEW.top));
  const upPlaces = {
    overview: rect(0, 0, upW, upH),
    control: rect(0, vp.height - ctlH, half, vp.height),
    info: rect(vp.width - half, vp.height - infoH, vp.width, vp.height),
  };
  const mapRight = upright ? vp.width : docked ? colLeft - GAP : overview.left + MAP_OVER_FLOATERS;
  // docked, no title bar or scroll bars either: no menu bar (the ⋯ button's sheet has the menus): the whole height to the screen's edges, the
  // turn strip alone along the bottom
  const mapContent = docked ? rect(0, upright ? upH + GAP : 0, mapRight, upright ? rowTop - GAP : vp.height) : rect(CONTENT_LEFT, CONTENT_TOP, mapRight, vp.height - CONTENT_BOTTOM_INSET);
  const cw = mapContent.right - mapContent.left, ch = mapContent.bottom - mapContent.top;
  // at least one tile of view either way, so a tiny window still scrolls
  const min = tileScale(zoom) * 40;
  const none = rect(0, 0, 0, 0);
  const vbar = docked ? none : rect(mapContent.left + cw - SCROLLBAR, mapContent.top - 1, mapContent.left + cw + 1, mapContent.top + ch - SCROLLBAR + 1);
  const hbar = docked ? none : rect(mapContent.left + TURN_VIEW_W, mapContent.top + ch - SCROLLBAR, mapContent.left + cw - SCROLLBAR + 1, mapContent.top + ch + 1);
  const grow = docked ? none : rect(mapContent.right - SCROLLBAR, mapContent.bottom - SCROLLBAR, mapContent.right, mapContent.bottom);
  // beside the minimap: the names on top, the page's buttons below
  const beside = (left: number, height: number) => ({
    title: rect(left, 0, vp.width, Math.round(height / 2)), buttons: rect(left, Math.round(height / 2), vp.width, height),
  });
  return {
    mapContent,
    mapViewW: Math.max(min, docked ? cw : cw - SCROLLBAR), mapViewH: Math.max(min, docked ? ch : ch - SCROLLBAR), turnViewW: TURN_VIEW_W,
    overview, control, info, vbar, hbar, grow,
    ...(!docked ? {} : upright
      ? { dock: rect(0, rowTop - GAP, vp.width, vp.height), places: upPlaces, ...beside(upW + GAP, upH) }
      : { dock: rect(colLeft - 1, 0, vp.width, vp.height), places, ...beside(colLeft + miniW + GAP, miniH) }),
  };
}
