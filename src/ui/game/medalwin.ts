// View 4410 (FUN_1002f194's window). A click resolves. No Myre golden.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import type { MedalAward } from '../../engine/commands';
import { formatLine } from './dialogs';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { placeDialog } from './dialogs';
import { drawProdView } from './prodview';

const W = 396, H = 276;
const LINES: Rect[] = [
  rect(92, 103, 92 + 160, 103 + 19),
  rect(92, 123, 92 + 266, 123 + 19),
  rect(53, 143, 53 + 191, 143 + 19),
  rect(53, 163, 53 + 191, 163 + 19),
  rect(53, 193, 53 + 191, 193 + 19),
  rect(53, 213, 53 + 191, 213 + 19),
];

export class MedalWindow implements Win {
  readonly name = 'medal';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  /** PICT 4410 + medals - 1. */
  readonly pict: number;
  private settle!: () => void;
  private settled = false;

  constructor(
    private readonly a: Assets,
    private readonly world: World,
    private readonly award: MedalAward,
    private readonly owner: number,
  ) {
    this.pict = 4410 + award.medals - 1;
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
    p.drawPicture(this.pict, 38, 38);
    const name = this.world.units[this.award.type]?.name ?? '';
    const texts = this.award.lines.map((dat, i) => {
      const s = this.a.dat[dat] ?? '';
      if (i === 1) return formatLine(s, name);
      if (i === 5) return both(s, this.award.oldStr, this.award.newStr);
      return s;
    });
    texts.forEach((s, i) => drawSunkenText(p, LINES[i]!, s, 'Illuria', 17, -2));
    drawProdView(p, this.a, 54, 103, this.owner, this.award.type, this.world.units.length);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.settle();
  }
  mouseDown(_e: MouseEv): void { this.finish(); }
  key(_e: KeyEv): boolean { this.finish(); return true; }
}

function both(dat: string, a: number, b: number): string {
  let s = formatLine(dat, undefined, a);
  const i = s.indexOf('%d');
  return i < 0 ? s : s.slice(0, i) + String(b) + s.slice(i + 2);
}
