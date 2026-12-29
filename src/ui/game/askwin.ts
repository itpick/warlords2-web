// Views 3410 and 3400. Yes / No, and the name field the hero offer already uses.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText, drawT3DButton } from '../../gfx/controls';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, placeDialog, type MarbleEdge } from './dialogs';
import { TextField } from '../textfield';

const W = 334, H = 214;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
const NO = rect(173, 173, 237, 193);
const YES = rect(246, 169, 318, 198);
/** The third choice's button, at the left. */
const OTHER = rect(16, 173, 112, 193);
const BODY = [58, 82, 104, 127];
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export type AskAnswer = { yes: boolean; text?: string; other?: boolean };
/** A three-way question's buttons; `yes` is Return's, `no` Escape's. */
export type AskLabels = { yes: string; no: string; other: string };

export class AskWindow implements Win {
  readonly name = 'ask';
  readonly layer = 'modal' as const;
  readonly closed: Promise<AskAnswer>;
  readonly content: Rect;
  readonly field: TextField | null;
  private settle!: (a: AskAnswer) => void;
  private settled = false;

  constructor(private readonly lines: readonly string[], name?: string, private readonly labels?: AskLabels) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
    this.field = name === undefined ? null : new TextField(rect(31, 114, 31 + 256, 114 + 22), name);
  }

  frame(): Rect { return softShadowFrame(this.content); }
  /** The Save As name field owns the keyboard, so F types an F rather than toggling full screen. */
  takesText(): boolean { return this.field !== null; }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    if (this.lines[0]) drawSunkenText(p, rect(7, 11, 7 + 320, 11 + 39), this.lines[0], 'Illuria', 36, 1);
    BODY.forEach((y, i) => {
      const s = this.lines[i + 1];
      if (s) drawSunkenText(p, rect(7, y, 7 + 320, y + 19), s, 'Illuria', 17, 1);
    });
    if (this.field) {
      p.rgbForeColor(0, 0, 0);
      p.frameRect(this.field.r);
      this.field.draw(p, true);
    }
    if (this.labels) drawT3DButton(p, OTHER, this.labels.other);
    drawT3DButton(p, NO, this.labels?.no ?? (this.field ? 'Cancel' : 'No'));
    drawT3DButton(p, YES, this.labels?.yes ?? (this.field ? 'OK' : 'Yes'));
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  /** The buttons' rects in the window (`other` only on a three-way question). */
  get buttons(): { yes: Rect; no: Rect; other?: Rect } { return { yes: YES, no: NO, ...(this.labels ? { other: OTHER } : {}) }; }

  private finish(yes: boolean, other = false): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(this.field ? { yes, text: this.field.text } : other ? { yes, other } : { yes });
  }

  private local(e: MouseEv): [number, number] {
    const c = this.content;
    if (e.x >= c.left && e.y >= c.top && e.x < c.right && e.y < c.bottom) return [e.x - c.left, e.y - c.top];
    return [e.x, e.y];
  }

  mouseDown(e: MouseEv): void {
    const [x, y] = this.local(e);
    if (this.field && inside(this.field.r, x, y)) { this.field.mouseDown(x, y); return; }
    if (inside(YES, x, y)) this.finish(true);
    else if (inside(NO, x, y)) this.finish(false);
    else if (this.labels && inside(OTHER, x, y)) this.finish(false, true);
  }

  key(e: KeyEv): boolean {
    const named = this.field !== null;
    if (e.key === 'Enter' || e.key === 'Return' || (!named && e.key.toLowerCase() === 'y')) { this.finish(true); return true; }
    if (e.key === 'Escape' || (!named && e.key.toLowerCase() === 'n')) { this.finish(false); return true; }
    if (this.field) return this.field.key(e);
    return true;
  }
}
