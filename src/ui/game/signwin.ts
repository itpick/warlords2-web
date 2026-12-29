// Orders > Change Signpost… (View 3900; PPC FUN_1005bdb8): "A Signpost!", the signpost's two
// lines in edit fields, OK and Cancel. `closed` resolves with the two lines, or null.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DFrame } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import { SIGN_EDIT } from '../../engine/signposts';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { TextField } from '../textfield';
import { drawMarble, placeDialog, type MarbleEdge } from './dialogs';

const W = 334, H = 214;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
export const SIGN_BUTTONS = { cancel: rect(173, 173, 237, 193), ok: rect(246, 169, 318, 198) } as const;
export const SIGN_FIELDS = [rect(47, 107, 287, 129), rect(47, 132, 287, 154)] as const;
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class SignpostWindow implements Win {
  readonly name = 'signpost';
  readonly layer = 'modal' as const;
  readonly closed: Promise<[string, string] | null>;
  readonly content: Rect;
  readonly fields: [TextField, TextField];
  /** The field with the keyboard. */
  focus = 0;
  private settle!: (lines: [string, string] | null) => void;
  private settled = false;

  constructor(private readonly a: Assets, lines: [string, string], private readonly changed: () => void = () => {}) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
    // a line already longer than the field's limit is shown whole, not cut
    const field = (i: 0 | 1) => new TextField(SIGN_FIELDS[i], lines[i], Math.max(SIGN_EDIT, [...lines[i]].length));
    this.fields = [field(0), field(1)];
    this.fields[0].selectAll();
  }

  frame(): Rect { return softShadowFrame(this.content); }
  takesText(): boolean { return true; }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    const str = this.a.strings['3900'] ?? [];
    drawSunkenText(p, rect(7, 11, 327, 50), str[0] ?? 'A Signpost!', 'Illuria', 36, 1);
    drawSunkenText(p, rect(7, 57, 327, 76), str[1] ?? 'Type a new message for', 'Illuria', 17, 1);
    drawSunkenText(p, rect(7, 76, 327, 95), str[2] ?? 'this signpost.', 'Illuria', 17, 1);
    this.fields.forEach((f, i) => {
      drawT3DFrame(p, f.r);
      p.rgbForeColor(0xffff, 0xffff, 0xffff);
      p.frameRect(rect(f.r.left + 2, f.r.top + 2, f.r.right - 2, f.r.bottom - 2));
      f.draw(p, i === this.focus);
    });
    drawT3DButton(p, SIGN_BUTTONS.cancel, 'Cancel');
    const ok = SIGN_BUTTONS.ok;
    drawDefaultRing(p, rect(ok.left - 4, ok.top - 4, ok.right + 4, ok.bottom + 4));
    drawT3DButton(p, ok, 'OK');
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(ok: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(ok ? [this.fields[0].text, this.fields[1].text] : null);
  }

  mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    const i = this.fields.findIndex(f => inside(f.r, x, y));
    if (i >= 0) { this.focus = i; this.fields[i]!.mouseDown(x, y); }
    else if (inside(SIGN_BUTTONS.ok, x, y)) this.finish(true);
    else if (inside(SIGN_BUTTONS.cancel, x, y)) this.finish(false);
    this.changed();
  }

  key(e: KeyEv): boolean {
    if (e.key === 'Enter' || e.key === 'Return') this.finish(true);
    else if (e.key === 'Escape') this.finish(false);
    else if (e.key === 'Tab') {
      this.focus = 1 - this.focus;
      this.fields[this.focus]!.selectAll();
    } else this.fields[this.focus]!.key(e);
    this.changed();
    return true;
  }
}
