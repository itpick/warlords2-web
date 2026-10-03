// Pull-down menu tracking as Mac OS 8.6 does it (MenuSelect with the Appearance Manager):
// a press on a title opens its menu and dragging highlights enabled items; releasing on an
// enabled item chooses it. A click on a title (press and release on the title that opened)
// leaves the menu open ("sticky"): it follows the pointer with the button up, and the next press
// chooses an item, switches menus, or closes it (on its own title or outside). Command-key
// equivalents follow MenuKey: ⌘ plus the item's key, ⇧ as well when its CMNU style has
// bit 64, only for enabled items in enabled menus. The Help menu (Mac OS's) has no items in the
// replica: its title highlights and nothing drops down.
//
// Items are the app's MBAR 128 menus (assets/data/menus.json, MacApp CMNUs); whether an item
// is enabled comes from the app (`enabled(command)`; MacApp DoSetupMenus, main.c:31518
// AdjustGameMenus), and from its menu's enabled state.
import type { Port } from '../gfx/port';
import type { Rect } from '../gfx/bitmap';
import { MENU_ITEM_H, drawPulldown, pulldownRect, type PulldownItem } from '../gfx/platinum';
import { MBAR_HEIGHT, type MenuBar } from './menubar';
import type { KeyEv, MouseEv } from './events';

/** CMNU item style bit: the key equivalent needs Shift as well (menus.json `style`). */
const STYLE_SHIFT = 64;
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class MenuTracker {
  private state: { menuId: number; item: number | null } | null = null;
  /** The menu stays open with the button up (a click on its title). */
  private sticky = false;
  /** The button is down in a press the tracker owns. */
  private pressed = false;
  /** The press was on the title of the menu already open sticky: releasing there closes it. */
  private closeOnRelease = false;

  constructor(private readonly bar: MenuBar, private readonly enabled: (command: number) => boolean) {}

  get open(): { menuId: number; item: number | null } | null { return this.state; }
  /** true while the tracker owns a press (its mouseUp is due). */
  get tracking(): boolean { return this.pressed; }

  /** true when the tracker takes the press: in the bar, or anywhere while a menu is open. */
  mouseDown(e: MouseEv): boolean {
    if (this.state && this.sticky) {
      this.pressed = true;
      if (e.y < MBAR_HEIGHT) {
        const id = this.bar.hitTitle(e.x);
        if (id === this.state.menuId) { this.closeOnRelease = true; return true; }
        if (id !== null) { this.openMenu(id); this.sticky = false; return true; }
        this.close(); return true;
      }
      if (inside(this.pulldown(), e.x, e.y)) { this.state.item = this.row(e); return true; }
      this.close();            // a press outside closes the menu and is used up
      return true;
    }
    if (e.y >= MBAR_HEIGHT) return false;
    this.pressed = true;
    const id = this.bar.hitTitle(e.x);
    if (id !== null) this.openMenu(id);
    return true;
  }

  mouseMove(e: MouseEv): void {
    if (!this.state) return;
    if (e.y < MBAR_HEIGHT) {
      const id = this.bar.hitTitle(e.x);
      if (id !== null && id !== this.state.menuId) { this.openMenu(id); this.closeOnRelease = false; }
      else this.state.item = null;
      return;
    }
    this.state.item = this.row(e);
  }

  /** The chosen command, or null. */
  mouseUp(e: MouseEv): number | null {
    if (!this.pressed) return null;
    this.pressed = false;
    if (!this.state) return null;
    const row = this.row(e);
    if (row !== null) {
      const cmd = this.bar.menu(this.state.menuId).items[row]!.command!;   // enabled rows have one
      this.close();
      return cmd;
    }
    const onTitle = e.y < MBAR_HEIGHT && this.bar.hitTitle(e.x) === this.state.menuId;
    if (onTitle && this.closeOnRelease) { this.close(); return null; }
    if (onTitle) { this.sticky = true; this.state.item = null; return null; }
    // released on a disabled item, a separator or outside: a sticky menu stays, a dragged one closes
    if (this.sticky && inside(this.pulldown(), e.x, e.y)) { this.state.item = null; return null; }
    this.close();
    return null;
  }

  /** The pointer was cancelled (WindowManager.cancelDrag, pointercancel): close, choose nothing. */
  cancel(): void { this.close(); }

  /** Mac OS MenuKey: the command of the enabled item whose key equivalent is `e`, or null. */
  keyEquivalent(e: KeyEv): number | null {
    if (!e.mods.command || e.mods.option || e.key.length !== 1) return null;
    const k = e.key.toUpperCase();
    for (const id of this.bar.menuIds()) {
      if (!this.bar.isEnabled(id)) continue;
      for (const it of this.bar.menu(id).items) {
        if (!it.key || it.key.toUpperCase() !== k) continue;
        if (((it.style & STYLE_SHIFT) !== 0) !== e.mods.shift) continue;
        if (it.command !== undefined && this.enabled(it.command)) return it.command;
      }
    }
    return null;
  }

  draw(p: Port): void {
    if (!this.state) return;
    const id = this.state.menuId;
    this.bar.drawHilitedTitle(p, id);
    const items = this.items(id);
    if (items.length) drawPulldown(p, this.bar.titleRect(id).left, MBAR_HEIGHT - 1, items, this.state.item);
  }

  private openMenu(id: number) { this.state = { menuId: id, item: null }; }
  private close() { this.state = null; this.sticky = false; this.pressed = false; this.closeOnRelease = false; }

  private items(id: number): PulldownItem[] {
    const on = this.bar.isEnabled(id);
    return this.bar.menu(id).items.map(it => ({
      text: it.text, key: it.key, shift: (it.style & STYLE_SHIFT) !== 0,
      separator: it.text === '-',
      enabled: it.text !== '-' && on && it.command !== undefined && this.enabled(it.command),
    }));
  }
  private pulldown(): Rect {
    const id = this.state!.menuId, items = this.items(id);
    return pulldownRect(this.bar.titleRect(id).left, MBAR_HEIGHT - 1, items, s => this.bar.stringWidth(s));
  }
  /** The enabled item under the pointer, or null (disabled rows and separators do not highlight). */
  private row(e: MouseEv): number | null {
    if (!this.state) return null;
    const items = this.items(this.state.menuId);
    if (!items.length) return null;
    const r = this.pulldown();
    if (e.x <= r.left || e.x >= r.right - 1) return null;
    const i = Math.floor((e.y - (r.top + 1)) / MENU_ITEM_H);
    if (e.y < r.top + 1 || i < 0 || i >= items.length) return null;
    return items[i]!.enabled ? i : null;
  }
}
