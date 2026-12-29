// Orders > Resign… (View 3420; PPC FUN_1002b4e0): Resign Graciously, Keep Playing (the default)
// or Resign Ungraciously.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, placeDialog, type MarbleEdge } from './dialogs';

const W = 334, H = 214;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
export const RESIGN_BUTTONS = {
  gracious: rect(71, 122, 263, 142), ungracious: rect(71, 147, 263, 167), play: rect(67, 173, 267, 202),
} as const;
export type ResignChoice = 'gracious' | 'ungracious' | 'play';
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class ResignWindow implements Win {
  readonly name = 'resign';
  readonly layer = 'modal' as const;
  readonly closed: Promise<ResignChoice>;
  readonly content: Rect;
  private settle!: (c: ResignChoice) => void;
  private settled = false;

  constructor(private readonly a: Assets) {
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
    const str = this.a.strings['3420'] ?? [];
    drawSunkenText(p, rect(7, 11, 327, 50), str[0] ?? 'Resign!', 'Illuria', 36, 1);
    [57, 77, 97].forEach((y, i) => drawSunkenText(p, rect(7, y, 327, y + 19), str[i + 1] ?? '', 'Illuria', 17, 1));
    drawT3DButton(p, RESIGN_BUTTONS.gracious, str[4] ?? 'Resign Graciously');
    drawT3DButton(p, RESIGN_BUTTONS.ungracious, str[6] ?? 'Resign Ungraciously');
    drawDefaultRing(p, rect(RESIGN_BUTTONS.play.left - 4, RESIGN_BUTTONS.play.top - 4, RESIGN_BUTTONS.play.right + 4, RESIGN_BUTTONS.play.bottom + 4));
    drawT3DButton(p, RESIGN_BUTTONS.play, str[5] ?? 'Keep Playing');
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(c: ResignChoice): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(c);
  }

  mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    for (const [c, r] of Object.entries(RESIGN_BUTTONS)) if (inside(r, x, y)) this.finish(c as ResignChoice);
  }

  key(e: KeyEv): boolean {
    if (e.key === 'Enter' || e.key === 'Return' || e.key === 'Escape') this.finish('play');
    return true;
  }
}
