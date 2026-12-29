// Use Random Map ends here until the random map generator is built: a plain window saying so,
// back to the picker on a click or a key. Not a screen of the original.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import { MBAR_HEIGHT } from './menubar';
import type { Win } from './wm';

const W = 360, H = 200;

export class PlaceholderScreen implements Win {
  readonly name = 'placeholder';
  readonly layer = 'modal' as const;
  readonly origin = { x: Math.trunc((1024 - W) / 2), y: MBAR_HEIGHT + Math.trunc((768 - MBAR_HEIGHT - H) / 2) };
  lines(): string[] {
    return ['Random maps are not built yet', '', 'Click to choose a scenario'];
  }

  /** The window and its 1-px frame. */
  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return rect(ox - 1, oy - 1, ox + W + 1, oy + H + 1);
  }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin;
    p.origin = { x: 0, y: 0 }; p.clip = null;
    p.rgbForeColor(0, 0, 0); p.penSize(1, 1);
    p.frameRect(rect(ox - 1, oy - 1, ox + W + 1, oy + H + 1));
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, W, H);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(rect(0, 0, W, H));
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    p.rgbForeColor(0, 0, 0);
    this.lines().forEach((s, i) => {
      p.textFace(i === 0 ? 1 : 0);
      p.moveTo(Math.trunc((W - p.stringWidth(s)) / 2), 30 + i * 20);
      p.drawString(s);
    });
    p.textFace(0);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }
  private close!: () => void;
  readonly done: Promise<void> = new Promise(res => { this.close = res; });
  mouseDown(): void { this.close(); }
  key(e: { key: string }): boolean {
    if (e.key !== 'Enter' && e.key !== 'Escape' && e.key !== ' ') return false;
    this.close();
    return true;
  }
}
