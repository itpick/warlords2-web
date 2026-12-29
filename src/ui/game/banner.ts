// The turn banner: View 3100 "Start of Turn", an altDBox window with the castle gate (PICT 3100),
// the side's name and "Turn N". main.c ShowTurnSplash. SND_TURN (snd 1007) is milestone 5.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { altDBoxFrame, drawAltDBox } from '../../gfx/chrome';
import { drawSunkenTextColor } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { onScreen } from './helmet';

/** main.c ShowTurnSplash: 339x331 at (341,158) on 1024x768 (centred, a third of the way down). */
export const BANNER_CONTENT = rect(341, 158, 680, 489);
const W = 339, H = 331;
const NAME_R = rect(0, 35, W, 75), TURN_R = rect(0, 81, W, 121);
const RED: [number, number, number] = [0xffff, 0, 0];   // TxSt 1014

export class BannerWindow implements Win {
  readonly name = 'banner';
  readonly layer = 'modal' as const;
  /** main.c ShowTurnSplash waits for any mouse press, anywhere. */
  readonly takesAnyPress = true;
  private settle!: () => void;
  readonly done: Promise<void> = new Promise(res => { this.settle = res; });

  private readonly content: Rect;

  /** With `at` the banner is centred on that screen point (the side's starting city) and kept on a
   *  `screen` of that size; without, the original's spot. */
  constructor(private readonly a: Assets, private readonly side: string, private readonly turn: number,
    at?: { x: number; y: number }, screen?: { width: number; height: number }) {
    if (!at || !screen) { this.content = BANNER_CONTENT; return; }
    const m = BANNER_CONTENT.left - altDBoxFrame(BANNER_CONTENT).left;       // the frame's width
    const left = onScreen(at.x, W + 2 * m, screen.width) + m, top = onScreen(at.y, H + 2 * m, screen.height) + m;
    this.content = rect(left, top, left + W, top + H);
  }

  frame(): Rect { return altDBoxFrame(this.content); }

  // main.c ShowTurnSplash
  draw(p: Port, _active = true): void {
    drawAltDBox(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    p.clip = rect(0, 0, W, H);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(rect(0, 0, W, H));   // EraseRect(&pr)
    // TPlainPicture loses the picture's last row and column
    const pic = this.a.pict(3100);
    p.clip = rect(10, 10, 10 + pic.width - 1, 10 + pic.height - 1);
    p.drawPicture(3100, 10, 10);
    p.clip = rect(0, 0, W, H);
    const name = this.side.slice(0, 14);
    drawSunkenTextColor(p, NAME_R, name, 'Illuria', 36, 1, RED);
    // GetCachedString(STR_MISC, 12, "Turn "): STR# 4300 has no 12th string
    drawSunkenTextColor(p, TURN_R, `Turn ${this.turn}`, 'Illuria', 36, 1, RED);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  mouseDown(_e: MouseEv): void { this.settle(); }
  key(_e: KeyEv): boolean { this.settle(); return true; }
}
