// View > Items (View 3610, PPC FUN_1003a230): the scenario's items (all but the eight Standards,
// whoever holds them), sorted by kind and strength, each with what it does; names set right,
// bonuses left, as the view's text views are. 'Bonus' (FUN_1003a760) shows the help picture
// HELP\HITEM.GFX; the help pictures are not part of this replica, so it is dimmed.
import type { Assets } from '../../data/assets';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawT3DButton, drawT3DButtonDisabled } from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import type { GameController } from './controller';
import { drawMarble } from './dialogs';
import { Buttons, edges } from './sitewins';

const W = 414, H = 364;
const DONE = rect(324, 327, 396, 356), BONUS = rect(20, 331, 84, 352);
const FIRST_ITEM = 8, LAST_ITEM = 22;
/** DAT 823..828 (STR# 168): a heading, then what each kind does. */
const TEXTS = 823;
const KIND: Record<number, number> = { 1: 1, 2: 2, 5: 3, 6: 4, 7: 5 };

export function itemLines(items: readonly { name: string; type: number; value: number }[], dat: readonly string[]): [string, string][] {
  return items.slice(FIRST_ITEM, LAST_ITEM)
    .slice().sort((x, y) => x.type - y.type || x.value - y.value)
    .map(it => {
      const k = KIND[it.type] ?? 0;
      return [it.name, k ? (dat[TEXTS + k] ?? '').replace('%d', String(it.value)) : ''];
    });
}

export class ItemsWindow extends Buttons<void> {
  readonly name = 'items';
  constructor(a: Assets, private readonly ctl: GameController) { super(a, W, H); }
  protected buttons(): Record<string, Rect> { return { done: DONE }; }
  protected press(): void { this.finish(); }
  protected paint(p: Port): void {
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    this.text(p, 7, 10, 400, this.str(3600, 2, 'Items'), 36, 1);
    itemLines(this.ctl.state.items, this.a.dat).forEach(([name, what], i) => {
      this.text(p, 7, 44 + 20 * i, 185, name, 17, -1);
      this.text(p, 222, 44 + 20 * i, 185, what);
    });
    this.text(p, 88, 335, 236, this.str(3200, 8, 'Items in this scenario'), 17, 1);
    drawT3DButtonDisabled(p, BONUS, this.str(3300, 12, 'Bonus'));
    drawDefaultRing(p, insetRect(DONE, -4, -4));
    drawT3DButton(p, DONE, this.str(3300, 1, 'OK'));
  }
}
