// "Side Setup" (View 3022, PPC FUN_1005b62c): a computer side's name and its character, one of
// the nine DESC cards of its level. The original reads the matching CARD when the game starts
// and uses none of it (FUN_10020640 reads it into a local buffer), so a character changes the
// side's setup icon and nothing in play.
import type { Assets } from '../data/assets';
import { rect, insetRect, type Rect } from '../gfx/bitmap';
import { drawScrollBar } from '../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DClusterColor, drawT3DFrame } from '../gfx/controls';
import type { Port } from '../gfx/port';
import type { Level } from '../engine/setup';
import type { KeyEv, MouseEv } from './events';
import { drawMarble } from './game/dialogs';
import { Buttons, edges, inside } from './game/sitewins';
import { SIDE_RGB } from './setupmore';
import { TextField } from './textfield';

const W = 367, H = 364, ROW_H = 16;
const OK = rect(279, 320, 351, 349), CANCEL = rect(206, 324, 270, 344);
/** 'name' inside the 'side' cluster (56,16). */
const NAME = rect(80, 87, 287, 109);
/** The list's scroller and its bar inside the 'desc' cluster (146,16). */
const LIST = rect(33, 170, 187, 298), BAR = rect(186, 168, 202, 298);
const CARDS = 9;

export interface SideSetupResult { character: number; name: string }

export class SideSetupWindow extends Buttons<SideSetupResult | null> {
  readonly name = 'sidesetup';
  private readonly field: TextField;
  private character = 0;
  private scroll = 0;
  private readonly first: number;

  constructor(a: Assets, private readonly side: number, level: Level, sideName: string) {
    super(a, W, H);
    this.field = new TextField(NAME, sideName, 19);
    this.first = level === 'warlord' ? 3000 : level === 'lord' ? 2000 : 1000;
  }

  takesText(): boolean { return true; }

  private card(i: number): string[] { return this.a.characters[String(this.first + i)] ?? []; }

  protected buttons(): Record<string, Rect> { return { ok: OK, cancel: CANCEL }; }

  protected press(id: string): void {
    this.finish(id === 'ok' ? { character: this.character, name: this.field.text } : null);
  }

  private get max(): number { return CARDS * ROW_H - (LIST.bottom - LIST.top); }
  private setScroll(v: number): void { this.scroll = Math.max(0, Math.min(this.max, v)); }

  private select(i: number): void {
    this.character = Math.max(0, Math.min(CARDS - 1, i));
    const top = this.character * ROW_H;
    this.setScroll(Math.min(top, Math.max(this.scroll, top + ROW_H - (LIST.bottom - LIST.top))));
  }

  override mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    if (inside(NAME, x, y)) { this.field.mouseDown(x, y); return; }
    if (inside(LIST, x, y)) {
      const i = Math.floor((y - LIST.top + this.scroll) / ROW_H);
      if (i < CARDS) this.select(i);
      return;
    }
    if (inside(BAR, x, y)) {
      const up = y < (BAR.top + BAR.bottom) / 2;
      this.setScroll(this.scroll + (up ? -ROW_H : ROW_H));
      return;
    }
    super.mouseDown(e);
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'Escape') { this.press('cancel'); return true; }
    if (e.key === 'Enter' || e.key === 'Return') { this.press('ok'); return true; }
    if (e.key === 'ArrowUp') { this.select(this.character - 1); return true; }
    if (e.key === 'ArrowDown') { this.select(this.character + 1); return true; }
    this.field.key(e);
    return !e.mods.command;
  }

  /** TSideSymbol: the side's 40x40 plate of PICT 30024's top row. */
  private symbol(p: Port, x: number, y: number): void {
    p.copyBits(this.a.pict(30024), rect(this.side * 40, 0, this.side * 40 + 40, 40), rect(x, y, x + 40, y + 40), 'copy');
  }

  protected paint(p: Port): void {
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    const colour = SIDE_RGB[this.side]!;
    this.text(p, 7, 12, 353, this.str(3022, 1, 'Side Setup'), 36, 1);

    drawT3DClusterColor(p, rect(16, 56, 349, 131), this.str(3022, 2, 'Side Name'), colour);
    this.symbol(p, 31, 78);
    this.symbol(p, 296, 78);
    drawT3DFrame(p, NAME);
    this.field.draw(p, true);
    p.clip = rect(0, 0, W, H);

    drawT3DClusterColor(p, rect(16, 146, 349, 313), this.str(3022, 4, 'Leader'), colour);
    drawT3DFrame(p, rect(LIST.left - 2, LIST.top - 2, BAR.right + 1, LIST.bottom + 2));
    p.clip = LIST;
    for (let i = 0; i < CARDS; i++) {
      const y = LIST.top + i * ROW_H - this.scroll;
      if (i === this.character) {
        p.rgbForeColor(0x3333, 0x3333, 0x3333);
        p.paintRect(rect(LIST.left, y, LIST.right - 1, y + ROW_H));
      }
      drawSunkenText(p, rect(LIST.left + 2, y - 1, LIST.right, y + 18), this.card(i)[0] ?? '', 'Illuria', 17, -2);
    }
    p.clip = rect(0, 0, W, H);
    drawScrollBar(p, BAR, true, { value: this.scroll, max: this.max, page: LIST.bottom - LIST.top });

    this.text(p, 210, 180, 84, this.str(3022, 5, 'Description'), 17, 1);
    p.rgbForeColor(0xffff, 0xffff, 0xcccc);
    p.paintRect(rect(216, 194, 292, 195));
    this.symbol(p, 296, 168);
    const lines = this.card(this.character).slice(1, 7);
    lines.forEach((s, k) => this.text(p, 210, 208 + 17 * k, 131, s, 17, 1));

    drawDefaultRing(p, insetRect(OK, -4, -4));
    drawT3DButton(p, OK, this.str(1000, 2, 'OK'));
    drawT3DButton(p, CANCEL, this.str(1000, 1, 'Cancel'));
  }
}
