// Load Game: a 334×214 marble list of save names with OK / Cancel (the original's Open is the
// Mac file dialog; there is no shot of it). Double-click is OK.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText, drawT3DButton } from '../../gfx/controls';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, placeDialog, type MarbleEdge } from './dialogs';
import { formatSavedAt } from '../saves';

const W = 334, H = 214;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
const CANCEL = rect(173, 173, 237, 193);
const OK = rect(246, 169, 318, 198);
const LIST = rect(20, 55, 314, 160);
const ROW = 18;
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class LoadWindow implements Win {
  readonly name = 'load';
  readonly layer = 'modal' as const;
  readonly closed: Promise<string | null>;
  readonly content: Rect;
  selected = -1;
  private settle!: (n: string | null) => void;
  private settled = false;
  private lastClick = -1;
  private lastClickAt = 0;

  /** `times[i]` is when `names[i]` was saved (drawn at the row's right); undefined draws none. */
  constructor(readonly names: readonly string[], private readonly title = 'Load Game',
    readonly times: readonly (number | undefined)[] = []) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    drawSunkenText(p, rect(7, 11, 7 + 320, 11 + 39), this.title, 'Illuria', 36, 1);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(LIST);
    p.rgbForeColor(0, 0, 0); p.frameRect(LIST);
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    const visible = Math.trunc((LIST.bottom - LIST.top) / ROW);
    for (let i = 0; i < visible && i < this.names.length; i++) {
      const y = LIST.top + i * ROW;
      const row = rect(LIST.left + 1, y, LIST.right - 1, y + ROW);
      if (i === this.selected) {
        p.rgbForeColor(0, 0, 0x8888); p.paintRect(row);
        p.rgbForeColor(0xffff, 0xffff, 0xffff);
      } else p.rgbForeColor(0, 0, 0);
      const t = this.times[i];
      const when = t === undefined ? '' : formatSavedAt(t);
      let tx = row.right - 4;
      if (when) {
        p.textFont('Geneva'); p.textSize(9);
        tx -= p.stringWidth(when);
        p.moveTo(tx, row.top + 13);
        p.drawString(when);
        p.textFont('Chicago'); p.textSize(12);
        tx -= 8;
      }
      // the name is clipped short of the time so a long name never runs under it
      const saved: Rect | null = p.clip;
      p.clip = rect(row.left, row.top, tx, row.bottom);
      p.moveTo(row.left + 4, row.top + 13);
      p.drawString(this.names[i]!);
      p.clip = saved;
    }
    drawT3DButton(p, CANCEL, 'Cancel');
    drawT3DButton(p, OK, 'OK');
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(name: string | null): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(name);
  }

  private local(e: MouseEv): [number, number] {
    const c = this.content;
    return [e.x - c.left, e.y - c.top];
  }

  private rowAt(y: number): number {
    if (y < LIST.top || y >= LIST.bottom) return -1;
    const i = Math.trunc((y - LIST.top) / ROW);
    return i >= 0 && i < this.names.length ? i : -1;
  }

  mouseDown(e: MouseEv): void {
    const [x, y] = this.local(e);
    if (inside(OK, x, y)) {
      this.finish(this.selected >= 0 ? this.names[this.selected]! : null);
      return;
    }
    if (inside(CANCEL, x, y)) { this.finish(null); return; }
    const row = this.rowAt(y);
    if (row < 0 || !inside(LIST, x, y)) return;
    const now = e.when;
    if (row === this.lastClick && now - this.lastClickAt < 500) {
      this.selected = row;
      this.finish(this.names[row]!);
      return;
    }
    this.selected = row;
    this.lastClick = row;
    this.lastClickAt = now;
  }

  key(e: KeyEv): boolean {
    if (e.key === 'Enter' || e.key === 'Return') {
      this.finish(this.selected >= 0 ? this.names[this.selected]! : null);
      return true;
    }
    if (e.key === 'Escape') { this.finish(null); return true; }
    if (e.key === 'ArrowDown' && this.names.length) {
      this.selected = Math.min(this.names.length - 1, Math.max(0, this.selected) + 1);
      return true;
    }
    if (e.key === 'ArrowUp' && this.names.length) {
      this.selected = Math.max(0, (this.selected < 0 ? 0 : this.selected) - 1);
      return true;
    }
    return true;
  }
}
