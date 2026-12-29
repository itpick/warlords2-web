// PopUpMenuSelect for a T3DPopup: the menu opens over the popup box with the current item on
// it. Drag and release chooses; a click leaves it open for a second click (or tap).
import type { Port } from '../gfx/port';
import type { Rect } from '../gfx/bitmap';
import { MENU_ITEM_H, drawPulldown, pulldownRect, type PulldownItem } from '../gfx/platinum';

export class PopupMenu {
  private hilite: number | null = null;
  /** The item under the pointer at open; a release on it leaves the menu open. */
  private fresh = true;
  private area: Rect;

  /** `items`: '-' is a separator, a leading '(' a shown-but-dimmed item ("Custom"). `box` is the
   *  popup's box in the coordinates the events and draw() use. */
  constructor(private readonly items: string[], private readonly current: number, private readonly box: Rect) {
    this.area = pulldownRect(box.left, box.top - current * MENU_ITEM_H, this.list(), s => s.length * 8);
  }

  private list(): PulldownItem[] {
    return this.items.map(t => ({
      text: t.replace(/^\(/, ''), key: '', shift: false, separator: t === '-', enabled: t !== '-' && !t.startsWith('('),
    }));
  }

  private at(x: number, y: number): number | null {
    const r = this.area;
    if (x < r.left || x >= r.right || y < r.top + 1) return null;
    const i = Math.floor((y - r.top - 1) / MENU_ITEM_H);
    return this.list()[i]?.enabled ? i : null;
  }

  draw(p: Port): void {
    p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
    this.area = pulldownRect(this.box.left, this.box.top - this.current * MENU_ITEM_H, this.list(), s => p.stringWidth(s));
    drawPulldown(p, this.area.left, this.area.top, this.list(), this.hilite);
  }

  move(x: number, y: number): void {
    this.hilite = this.at(x, y);
    if (this.hilite !== this.current) this.fresh = false;
  }

  /** A release: the chosen item, 'close', or 'stay' (the opening click). */
  release(x: number, y: number): number | 'close' | 'stay' {
    const i = this.at(x, y);
    if (this.fresh) { this.fresh = false; return 'stay'; }
    return i ?? 'close';
  }
}
