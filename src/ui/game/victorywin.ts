// View 3800 (FUN_100472f4). The window reports the choice; it does not apply it.
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DBevel, drawT3DButton } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { Decision } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { placeDialog } from './dialogs';

const W = 396, H = 276;
const BTN: Rect[] = [
  rect(51, 204, 51 + 64, 204 + 21),
  rect(128, 205, 128 + 64, 205 + 20),
  rect(205, 204, 205 + 64, 204 + 20),
  rect(281, 204, 281 + 64, 204 + 20),
];
const KEYS = ['o', 'p', 's', 'r'];

const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class VictoryWindow implements Win {
  readonly name = 'victory';
  readonly layer = 'modal' as const;
  readonly closed: Promise<number>;
  readonly content: Rect;
  private settle!: (n: number) => void;
  private settled = false;

  constructor(
    private readonly a: Assets,
    private readonly decision: Extract<Decision, { kind: 'victory' }>,
    private readonly cityName: string,
  ) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    p.clip = rect(0, 0, W, H);
    p.drawPicture(1016, 0, 0);
    p.drawPicture(3800, 38, 38);
    const d = this.decision;
    drawSunkenText(p, rect(38, 42, 38 + 320, 42 + 39), this.a.dat[367] ?? 'Victory!', 'Illuria', 36, 1);
    const lines = [
      this.fmt(d.lines[0], d.who),
      this.fmt(d.lines[1], this.cityName),
      this.a.dat[368] ?? '',
      this.a.dat[369] ?? '',
    ];
    [88, 108, 128, 148].forEach((y, i) => {
      drawSunkenText(p, rect(38, y, 38 + 320, y + 19), lines[i]!, 'Illuria', 17, 1);
    });
    const labels = this.a.strings['3800'] ?? ['Occupy', 'Pillage', 'Sack', 'Raze'];
    BTN.forEach((b, i) => {
      const on = d.enabled[i] !== false;
      if (on && i === d.def) drawDefaultRing(p, insetRect(b, -4, -4));
      if (on) drawT3DButton(p, b, labels[i] ?? '');
      else drawDim(p, b, labels[i] ?? '');
    });
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private fmt(dat: number, name: string): string {
    const s = this.a.dat[dat] ?? '';
    const i = s.indexOf('%s');
    return i < 0 ? s : s.slice(0, i) + name + s.slice(i + 2);
  }

  private finish(n: number): void {
    if (this.settled) return;
    if (this.decision.enabled[n] === false) return;
    this.settled = true;
    this.settle(n);
  }

  private local(e: MouseEv): [number, number] {
    const c = this.content;
    if (e.x >= c.left && e.y >= c.top && e.x < c.right && e.y < c.bottom) return [e.x - c.left, e.y - c.top];
    return [e.x, e.y];
  }

  mouseDown(e: MouseEv): void {
    const [x, y] = this.local(e);
    const i = BTN.findIndex(b => inside(b, x, y));
    if (i >= 0) this.finish(i);
  }

  key(e: KeyEv): boolean {
    const k = e.key.toLowerCase();
    const i = KEYS.indexOf(k);
    if (i >= 0) { this.finish(i); return true; }
    if (e.key === 'Enter' || e.key === 'Return') {
      const d = this.decision.def;
      this.finish(this.decision.enabled[d] ? d : 0);
      return true;
    }
    return true;
  }
}

/** main.c DrawT3DButtonDim: the same bevel as an enabled button, grey text, no emboss. */
function drawDim(p: Port, r: Rect, label: string): void {
  drawT3DBevel(p, r);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  const w = p.stringWidth(label);
  const x = Math.trunc((r.left + r.right - w + 1) / 2) - 1;
  p.rgbForeColor(0x8888, 0x8888, 0x8888);
  p.moveTo(x, Math.trunc((r.top + r.bottom) / 2) + 3);
  p.drawString(label);
}
