// Game > Shortcuts (View 2000, PPC FUN_100a1c28): choose a slot of the control window, then the
// menu item it gives. OK keeps the four choices, Cancel drops them.
import type { Assets } from '../../data/assets';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DCluster, drawT3DRadio } from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import type { KeyEv } from '../events';
import { drawT3DIconButton, SHORTCUT_COMMANDS } from './controlwin';
import type { GameController } from './controller';
import { drawMarble } from './dialogs';
import { setShortcutSlots, shortcutSlots } from './shortcuts';
import { Buttons, edges } from './sitewins';

const W = 520, H = 364;
const OK = rect(432, 319, 504, 348), CANCEL = rect(359, 324, 423, 344);
const SLOTS = [171, 219, 267, 315].map(x => rect(x, 87, x + 35, 122));
/** 'sho1'..'shoJ' in order: shortcut 0..25. */
const RADIO_IDS = '123456789:;<=>?@ABCDEFGHIJ';

/** The cluster 'shor' and its radios, from View 2000 (the radios are its subviews). */
function layout(a: Assets): { cluster: Rect; radios: Rect[] } {
  const view = a.views['2000'] ?? [];
  const box = (id: string, dx = 0, dy = 0): Rect => {
    const r = view.find(v => v.id === id);
    return r ? rect(r.h + dx, r.v + dy, r.h + dx + r.width, r.v + dy + r.height) : rect(0, 0, 0, 0);
  };
  const cluster = box('shor');
  return { cluster, radios: [...RADIO_IDS].map(c => box(`sho${c}`, cluster.left, cluster.top)) };
}

export class ShortcutsWindow extends Buttons<void> {
  readonly name = 'shortcuts';
  private slot = 0;
  private readonly chosen = [...shortcutSlots()];
  private readonly at: ReturnType<typeof layout>;

  constructor(a: Assets, private readonly ctl: GameController) { super(a, W, H); this.at = layout(a); }

  protected buttons(): Record<string, Rect> {
    const b: Record<string, Rect> = { ok: OK, cancel: CANCEL };
    SLOTS.forEach((r, i) => { b[`slot:${i}`] = r; });
    this.at.radios.forEach((r, i) => { b[`item:${i}`] = r; });
    return b;
  }

  protected press(id: string): void {
    const [kind, n] = id.split(':');
    if (kind === 'ok') { setShortcutSlots(this.chosen); this.finish(); }
    else if (kind === 'cancel') this.finish();
    else if (kind === 'slot') this.slot = +n!;
    else this.chosen[this.slot] = +n!;
    this.ctl.onChange();
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'Escape') { this.press('cancel'); return true; }
    if (e.key === 'Enter' || e.key === 'Return') { this.press('ok'); return true; }
    return !e.mods.command;
  }

  private label(i: number): string { return this.str(2001, i + 3, `0x${SHORTCUT_COMMANDS[i]!.toString(16)}`); }

  protected paint(p: Port): void {
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    this.text(p, 7, 15, 506, this.str(2001, 1, 'Menu Shortcuts'), 36, 1);
    this.text(p, 7, 61, 506, this.str(2001, 2, ''), 17, 1);
    SLOTS.forEach((r, i) => {
      drawT3DIconButton(p, r, 2000 + this.chosen[i]!, true);
      if (i === this.slot) drawDefaultRing(p, insetRect(r, -5, -5));
    });
    drawT3DCluster(p, this.at.cluster, '');
    this.at.radios.forEach((r, i) => {
      drawT3DRadio(p, r.left, r.top + 7, i === this.chosen[this.slot]);
      const icon = p.cicons(2000 + i);
      drawT3DIconButton(p, rect(r.left + 17, r.top, r.left + 17 + icon.width + 3, r.top + icon.height + 3), 2000 + i, true);
      const lines = this.label(i).split('\r');
      lines.forEach((s, k) =>
        drawSunkenText(p, rect(r.left + 49, r.top + 8 - 7 * (lines.length - 1) + 14 * k, r.right + 6, r.top + 27 - 7 * (lines.length - 1) + 14 * k), s, 'Geneva', 9, -2));
    });
    drawDefaultRing(p, insetRect(OK, -4, -4));
    drawT3DButton(p, OK, this.str(1000, 2, 'OK'));
    drawT3DButton(p, CANCEL, this.str(1000, 1, 'Cancel'));
  }
}
