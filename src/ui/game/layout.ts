// The in-game windows at 1024x768 (main.c:35700-35790 creates them; 36019 LayoutMapScrollBars).
import { rect } from '../../gfx/bitmap';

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
