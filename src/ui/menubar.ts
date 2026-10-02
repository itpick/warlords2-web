// The game's menu bar, drawn as Mac OS 8.6 (Appearance, Platinum) draws it at the top of the
// 1024x768 screen, without the Mac OS parts: the Apple menu, the clock and the application
// menu are left as plain bar. Menus come from the app's MBAR 128 (assets/data/menus.json);
// Mac OS adds its Help menu after them. Enabled state: main.c:35132 (the picker disables
// menus 3-8) and main.c:14742 ModalMenus.
//
// All measurements are from tests/golden/picker_full.png (= $DEC/.devloop/shots/3200/
// screens_fixorig_02_picker.png); colours are given as the pltt 1000 entry whose presented
// value matches the shot.
import type { Port } from '../gfx/port';
import { rect } from '../gfx/bitmap';
import type { MenuDef } from '../data/assets';

/** Bar height: rows 0-19; row 20 is the desktop (picker_full.png (500,20) = 140,183,220). */
export const MBAR_HEIGHT = 20;
/** Row 0: white highlight, picker_full.png (500,0) = 255. */
const TOP_ROW = [0xffff, 0xffff, 0xffff] as const;
/** Rows 1-17: the bar face 0xDDDD, picker_full.png (500,1..17) = 231. */
const FACE = [0xdddd, 0xdddd, 0xdddd] as const;
/** Row 18: the bar's lower shade, picker_full.png (500,18) = 174 = pltt entry 56 (147,147,147). */
const SHADE = [0x9393, 0x9393, 0x9393] as const;
/** Row 19: the 1-px black bottom line, picker_full.png (500,19) = 0. */
const BOTTOM = [0, 0, 0] as const;
/** Enabled title ink: black, picker_full.png "File" stem (44,5) = 0. */
const TITLE_ON = [0, 0, 0] as const;
/** Disabled title ink: 0x7777, picker_full.png "Edit" stem (79,5) = 150 (the 7777 entry). */
const TITLE_OFF = [0x7777, 0x7777, 0x7777] as const;
/** Baseline: cap tops at row 5 (picker_full.png "File" 'F' (44,5)), Charcoal 12 caps are 9 high. */
const BASELINE = 14;
/** Pen x of the first title ("File"): its 'F' ink starts at picker_full.png (44,5), 'F' dx = 1. */
const FIRST_TITLE_X = 43;
/** Pen-to-pen gap after each title's StringWidth: picker_full.png title inks at x = 44 File,
 *  79 Edit, 116 Orders, 172 Reports, 234 Heroes, 291 View, 336 History, 394 Game, 443 Help
 *  (less each first glyph's dx) are each previous pen + StringWidth + 13. */
const TITLE_GAP = 13;
/** Mac OS 8.6's Help menu (kHMHelpMenuID), inserted by the system after the app's menus;
 *  enabled at the picker (picker_full.png "Help" ink at x = 443 in black). */
export const HELP_MENU_ID = -16490;
const HELP_MENU: MenuDef = { id: HELP_MENU_ID, title: 'Help', enabled: true, items: [] };

type Title = { menu: MenuDef; enabled: boolean; x: number; width: number };

export class MenuBar {
  private readonly titles: Title[];
  private laidOut = false;

  constructor(menus: MenuDef[]) {
    this.titles = [...menus, HELP_MENU].map(menu => ({ menu, enabled: menu.enabled, x: 0, width: 0 }));
  }

  setEnabled(menuId: number, enabled: boolean): void {
    for (const t of this.titles) if (t.menu.id === menuId) t.enabled = enabled;
  }

  /** The menu id whose title is under screen x (title rects split the gap between titles);
   *  null over the blank Apple-menu and system areas. Needs layout() (draw() calls it). */
  hitTitle(x: number): number | null {
    if (!this.laidOut) throw new Error('MenuBar.hitTitle before layout(port): title positions need StringWidth');
    for (const t of this.titles) {
      if (x >= t.x - (TITLE_GAP >> 1) && x < t.x + t.width + TITLE_GAP - (TITLE_GAP >> 1)) return t.menu.id;
    }
    return null;
  }

  /** Title positions from Charcoal 12 StringWidth; draw() calls it when needed. */
  layout(p: Port): void {
    p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
    let x = FIRST_TITLE_X;
    for (const t of this.titles) { t.x = x; t.width = p.stringWidth(t.menu.title); x += t.width + TITLE_GAP; }
    this.laidOut = true;
  }

  draw(p: Port): void {
    const w = p.width;
    p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
    if (!this.laidOut) this.layout(p);
    const band = (c: readonly number[], top: number, bottom: number) => {
      p.rgbForeColor(c[0]!, c[1]!, c[2]!); p.paintRect(rect(0, top, w, bottom));
    };
    band(TOP_ROW, 0, 1);
    band(FACE, 1, MBAR_HEIGHT - 2);
    band(SHADE, MBAR_HEIGHT - 2, MBAR_HEIGHT - 1);
    band(BOTTOM, MBAR_HEIGHT - 1, MBAR_HEIGHT);
    for (const t of this.titles) {
      const c = t.enabled ? TITLE_ON : TITLE_OFF;
      p.rgbForeColor(c[0], c[1], c[2]);
      p.moveTo(t.x, BASELINE);
      p.drawString(t.menu.title);
    }
    p.rgbForeColor(0, 0, 0);
  }
}
