// Reports > Diplomacy and the control window's Diplomacy button (View 4300): the Diplomatic
// Report (View 4301: the states between all sides and their ratings) and the Diplomatic Action
// page (View 4302: my proposal to each other side).
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawKeyed } from '../../gfx/sprites';
import { drawT3DFrame } from '../../gfx/controls';
import type { KeyEv } from '../events';
import type { GameController } from './controller';
import { diplomacyRatings, effectiveState, proposedState } from '../../engine/diplomacy';
import { Panel, box, iconButton, sunken } from './panel';

export type DiploPage = 'report' | 'action';
const PX = 20, PY = 7;                                   // the page views 480x338
const DONE = box(432, 315, 72, 29);
const SWITCH = box(PX + 339, PY + 312, 64, 21);          // 'acti' / 'repo'
const STATE_ICONS = [4300, 4301, 4302];                  // peace, hostile, war
const COL = (i: number) => PX + 192 + 40 * i;
const ROW_Y = [183, 223, 263];

export class DiplomacyWindow extends Panel {
  readonly name = 'diplomacy';

  constructor(private readonly ctl: GameController, public page: DiploPage) {
    super(ctl.a, 520, 352);
  }

  /** The other seven sides, in order. */
  private others(): number[] { return [0, 1, 2, 3, 4, 5, 6, 7].filter(i => i !== this.ctl.state.current); }

  protected buttons(): Record<string, Rect> {
    const out: Record<string, Rect> = { done: DONE, switch: SWITCH };
    if (this.page === 'action') {
      this.others().forEach((side, i) => {
        if (!this.ctl.state.players[side]!.alive) return;
        for (let st = 0; st < 3; st++) out[`p${st}_${side}`] = box(COL(i), PY + ROW_Y[st]!, 40, 40);
      });
    }
    return out;
  }

  protected press(id: string): void {
    if (id === 'done') this.finish();
    else if (id === 'switch') this.page = this.page === 'action' ? 'report' : 'action';
    else {
      const [st, side] = id.slice(1).split('_').map(Number) as [number, number];
      this.ctl.send({ type: 'propose', side, state: st });
    }
  }

  protected override keyFor(e: KeyEv): string | null {
    if (e.key.toLowerCase() === (this.page === 'action' ? 'r' : 'a')) return 'switch';
    return super.keyFor(e);
  }

  protected paint(p: Port): void {
    if (this.page === 'report') this.drawReport(p); else this.drawAction(p);
    this.button(p, SWITCH, this.str(4300, this.page === 'action' ? 5 : 4, this.page === 'action' ? 'Report' : 'Action'));
    this.button(p, DONE, this.str(1000, 4, 'Done'), true);
  }

  private plate(p: Port, side: number, x: number, y: number): void {
    p.copyBits(p.pictures(30024), rect(side * 40, 0, side * 40 + 40, 40), rect(x, y, x + 40, y + 40), 'copy', c => p.clut.color2Index(c));
  }
  private shield16(p: Port, side: number, x: number, y: number): void {
    drawKeyed(p, 30024, rect(24 + 40 * side, 46, 40 + 40 * side, 62), rect(x, y, x + 16, y + 16));
  }

  private drawAction(p: Port): void {
    const s = this.ctl.state, me = s.current;
    sunken(p, box(PX, PY, 480, 39), this.str(4300, 0, 'Diplomatic Action'), 36);
    this.plate(p, me, PX + 16, PY + 49);
    sunken(p, box(PX + 61, PY + 60, 129, 19), s.players[me]!.name, 17, 0);
    sunken(p, box(PX + 24, PY + 103, 164, 19), this.str(4300, 1, 'Diplomatic State'), 17, 0);
    sunken(p, box(PX + 24, PY + 143, 164, 19), this.str(4300, 2, 'Their Proposals'), 17, 0);
    const [a, b] = this.str(4300, 3, 'Your offers and\rreplies').split('\r');
    sunken(p, box(PX + 22, PY + 209, 160, 19), a ?? '', 17, 0);
    sunken(p, box(PX + 22, PY + 229, 160, 19), b ?? '', 17, 0);
    // PICT 4300's 40x40 state pictures at (80 + 120*state, 45)
    const icon = (state: number, x: number, y: number) =>
      drawKeyed(p, 4300, rect(80 + 120 * state, 45, 120 + 120 * state, 85), rect(x, y, x + 40, y + 40));
    this.others().forEach((side, i) => {
      const x = COL(i), alive = s.players[side]!.alive;
      this.plate(p, side, x, PY + 49);
      if (alive) {
        icon(effectiveState(s, side, me), x, PY + 89);
        if (effectiveState(s, side, me) !== proposedState(s, side, me)) icon(proposedState(s, side, me), x, PY + 129);
      }
      for (let st = 0; st < 3; st++)
        iconButton(p, box(x, PY + ROW_Y[st]!, 40, 40), STATE_ICONS[st]!, alive && proposedState(s, me, side) === st, alive);
    });
  }

  /** TDiplomReportGrid (PPC 0x1009716c), 291x264 at (7,42): sides along the top and left, a dove
   *  for peace, crossed swords for war, nothing for hostile (PICT 4300's 32x29 marks). */
  private drawReport(p: Port): void {
    const s = this.ctl.state;
    sunken(p, box(PX, PY, 480, 39), this.a.dat[570] ?? 'Diplomatic Report', 36);
    const gx = PX + 7, gy = PY + 42;
    const line = (x0: number, y0: number, x1: number, y1: number) => { p.moveTo(gx + x0, gy + y0); p.lineTo(gx + x1, gy + y1); };
    for (const [d, col] of [[2, 0xf8], [0, 0xfc], [1, 0xff]] as const) {
      p.foreIndex(col);
      line(d, 29 + d, d, 261 + d);
      for (let i = 0; i < 9; i++) line(32 + 32 * i + d, d, 32 + 32 * i + d, 261 + d);
      line(32 + d, d, 288 + d, d);
      for (let i = 0; i < 9; i++) line(d, 29 + 29 * i + d, 288 + d, 29 + 29 * i + d);
    }
    for (let i = 0; i < 8; i++) {
      if (!s.players[i]!.alive) continue;
      this.shield16(p, i, gx + 41 + 32 * i, gy + 8);
      this.shield16(p, i, gx + 9, gy + 37 + 29 * i);
    }
    const mark = (sx: number, sy: number, col: number, row: number) => {
      const x = gx + 33 + 32 * col, y = gy + 30 + 29 * row;
      drawKeyed(p, 4300, rect(sx, sy, sx + 32, sy + 29), rect(x, y, x + 32, y + 29));
    };
    for (let c = 0; c < 8; c++) for (let r = 0; r < 8; r++) {
      if (!s.players[c]!.alive || !s.players[r]!.alive) continue;
      if (c === r) mark(384, 29, c, r);
      else if (effectiveState(s, c, r) === 2) mark(384, 0, c, r);
      else if (effectiveState(s, c, r) === 0) mark(320, 0, c, r);
    }
    drawT3DFrame(p, box(PX + 311, PY + 42, 162, 264));
    sunken(p, box(PX + 311 + 17, PY + 42 + 7, 137, 19), this.a.dat[572] ?? 'Diplomatic Rating');
    diplomacyRatings(s).forEach(({ side, title }, i) => {
      this.shield16(p, side, PX + 311 + 9, PY + 42 + 37 + 29 * i);
      sunken(p, box(PX + 311 + 41, PY + 42 + 37 + 29 * i, 118, 19), this.a.dat[562 + title] ?? '', 17, 0);
    });
  }
}
