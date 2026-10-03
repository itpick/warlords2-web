// A MacApp TEditText on TextEdit (main.c ShowHeroHire's 'name' field: TENew over the field inset
// (4,3), TESetSelect(0, 32767), TEActivate, TEKey, TEClick, TEIdle): the system font 12 black on
// a white field (main.c's ChicagoFont() is font 0, which Mac OS 8.5+ makes Charcoal: the shot's
// "Sir Gregor" is Charcoal 12, 0 px off; Chicago 12 misses 203 px), at most `maxLen` characters, the selection highlighted in the hilite colour
// (0xCCCC,0xCCCC,0xFFFF, as the picker's list) and the insertion caret drawn only when the
// selection is empty. Coordinates are local to the field's window.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import { toMacRoman } from '../gfx/macroman';
import type { KeyEv } from './events';

/** TextEdit's text rect inside the field (destRect = viewRect = field inset (4,3)). */
const INSET_X = 4, INSET_Y = 3;
/** Charcoal 12: TextEdit's line height 16 (the hilite rows 244..259 of hero_t1_full.png's field). */
const LINE_H = 16;
/** GetCaretTime: the Mac's default insertion-point blink, 32 ticks. */
export const CARET_TICKS = 32;

/** One Mac Roman printable character (TEKey inserts it); null for anything else. */
function printable(k: string): string | null {
  if ([...k].length !== 1) return null;
  const b = toMacRoman(k)[0]!;
  if (b < 0x20 || b === 0x7f) return null;
  if (b === 0x3f && k !== '?') return null;   // no Mac Roman byte
  return k;
}

export class TextField {
  selStart: number;
  selEnd: number;
  private measure: ((s: string) => number) | null = null;

  constructor(readonly r: Rect, public text: string, readonly maxLen = 19) {
    this.text = [...text].slice(0, maxLen).join('');
    this.selStart = this.selEnd = this.text.length;
  }

  /** TESetSelect(0, 32767). */
  selectAll(): void { this.selStart = 0; this.selEnd = this.text.length; }

  private get len(): number { return this.text.length; }
  private replace(s: string): void {
    this.text = this.text.slice(0, this.selStart) + s + this.text.slice(this.selEnd);
    this.selStart = this.selEnd = this.selStart + s.length;
  }

  /** TEKey: true = the field used the key. Command keys never reach the field (MacApp sends them to
   *  the menus), nor Return / Enter / Escape / Tab (the dialog's keys). The 19-character limit is
   *  MacApp's TEditText fMaxChars: the text without the selection plus the new character. */
  key(e: KeyEv): boolean {
    if (e.mods.command) return false;
    switch (e.key) {
      case 'Backspace':
        if (this.selStart !== this.selEnd) this.replace('');
        else if (this.selStart > 0) { this.selStart--; this.replace(''); }
        return true;
      case 'ArrowLeft':
        if (this.selStart !== this.selEnd) this.selEnd = this.selStart;
        else if (this.selStart > 0) this.selStart = this.selEnd = this.selStart - 1;
        return true;
      case 'ArrowRight':
        if (this.selStart !== this.selEnd) this.selStart = this.selEnd;
        else if (this.selEnd < this.len) this.selStart = this.selEnd = this.selEnd + 1;
        return true;
    }
    const c = printable(e.key);
    if (c === null) return false;
    if (this.len - (this.selEnd - this.selStart) + 1 > this.maxLen) return true;   // full: swallowed
    this.replace(c);
    return true;
  }

  /** TEClick: the caret at the character boundary nearest the press (needs one draw first for the
   *  font metrics; before that, the end of the text). */
  mouseDown(lx: number, _ly: number): void {
    let at = this.len;
    if (this.measure) {
      const x0 = this.r.left + INSET_X;
      let best = Infinity;
      for (let i = 0; i <= this.len; i++) {
        const d = Math.abs(x0 + this.measure(this.text.slice(0, i)) - lx);
        if (d < best) { best = d; at = i; }
      }
    }
    this.selStart = this.selEnd = at;
  }

  /** TEUpdate on the white field, then the selection's hilite (or the caret when `caretOn`).
   *  The hilite of a selection from the line's start or to its end reaches one pixel past the
   *  text rect (measured on hero_t1_full.png: x 526..729 for the text rect 527..728). */
  draw(p: Port, caretOn: boolean): void {
    const te = rect(this.r.left + INSET_X, this.r.top + INSET_Y, this.r.right - INSET_X, this.r.bottom - INSET_Y);
    const savedClip = p.clip;
    p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
    this.measure = s => p.stringWidth(s);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.rgbForeColor(0xffff, 0xffff, 0xffff);
    p.paintRect(rect(te.left - 1, te.top, te.right + 1, te.top + LINE_H));
    p.clip = rect(te.left - 1, te.top, te.right + 1, te.bottom);
    p.rgbForeColor(0, 0, 0);
    p.moveTo(te.left, te.top + p.fontInfo().ascent);
    p.drawString(this.text);
    const xAt = (i: number) => te.left + p.stringWidth(this.text.slice(0, i));
    if (this.selStart !== this.selEnd) {
      const l = this.selStart === 0 ? te.left - 1 : xAt(this.selStart);
      const r = this.selEnd === this.len ? te.right + 1 : xAt(this.selEnd);
      p.hiliteRect(rect(l, te.top, r, te.top + LINE_H), p.clut.color2Index([0xcc, 0xcc, 0xff]));
    } else if (caretOn) {
      const x = xAt(this.selStart) - 1;
      p.rgbForeColor(0, 0, 0);
      p.paintRect(rect(x, te.top, x + 1, te.top + LINE_H));
    }
    p.clip = savedClip;
  }
}
