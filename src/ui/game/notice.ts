// View 1020, one line or two, both 392×94 (main.c's notice; the remake's 114-high two-line
// window is wrong). A click or a key resolves `closed`. It sends no command.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText } from '../../gfx/controls';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, formatLine, placeDialog, type MarbleEdge } from './dialogs';

const W = 392, H = 94;
/** Edge picts 1004 / 1005 / 1006 / 1009. The bottom strip is y 87. */
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1009, W - 7, 0, W, H],
];

export class NoticeWindow implements Win {
  readonly name = 'notice';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  private settle!: () => void;
  private settled = false;

  constructor(private readonly lines: readonly string[]) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  /** `%s is in ruins!` — ShowRuinsNotice formats it itself; it is not a DAT index. */
  static ruins(city: string): NoticeWindow {
    return new NoticeWindow([formatLine('%s is in ruins!', city)]);
  }

  /** The elimination line is the DAT string the sideEliminated event names, with the side's name. */
  static eliminated(datLine: string, name: string): NoticeWindow {
    return new NoticeWindow([formatLine(datLine, name)]);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    // View 1020: one line at '1str' (y 35); two lines at '2st1' / '2st2' (y 26 and 44).
    const rows = this.lines.length >= 2
      ? [{ y: 26, s: this.lines[0]! }, { y: 44, s: this.lines[1]! }]
      : [{ y: 35, s: this.lines[0] ?? '' }];
    for (const row of rows) drawSunkenText(p, rect(19, row.y, 19 + 352, row.y + 19), row.s, 'Illuria', 17, 1);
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
