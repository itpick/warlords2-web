// Reports > Armies, Cities, Gold, Production, Winning (View 3700, PPC FUN_10050a48 and
// FUN_1004fbdc): the overview, the tab's title, the five tab buttons, a line on the current side
// and a bar per side (PICT 30024's 8x8 tiles), or, for Production (View 3702), the list of what
// was made and what arrived this turn.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawInactiveVScrollBar, drawT3DFrame } from '../../gfx/controls';
import type { KeyEv } from '../events';
import type { GameController } from './controller';
import { REPORT_PRODUCTION, report } from '../../engine/reports';
import type { Produced } from '../../engine/state';
import { drawOverview } from './overview';
import { drawProdView } from './prodview';
import { formatLine } from './dialogs';
import { Panel, box, iconButton, sunken } from './panel';

const OVER = box(20, 20, 224, 312);
const TAB_ICONS = [3700, 3500, 3501, 3701, 3502];
const TAB = (i: number): Rect => box(253 + 48 * i, 61, 40, 40);
const OK = box(420, 307, 72, 29);
const GX = 245, GY = 125;                        // the bar graph view 255x151
const LIST = box(253, 122, 233, 154);
const ROWS = 5, ROW_H = 30;

export class ReportWindow extends Panel {
  readonly name = 'report';
  private scroll = 0;

  constructor(private readonly ctl: GameController, public tab: number, private readonly onTab: (t: number) => void = () => {}) {
    super(ctl.a, 508, 352);
  }

  protected buttons(): Record<string, Rect> {
    const out: Record<string, Rect> = { done: OK };
    TAB_ICONS.forEach((_, i) => { out[`tab${i}`] = TAB(i); });
    if (this.tab === REPORT_PRODUCTION && this.list().length > ROWS) {
      out.up = box(LIST.right - 18, LIST.top + 1, 17, 30);
      out.down = box(LIST.right - 18, LIST.bottom - 31, 17, 30);
    }
    return out;
  }

  protected press(id: string): void {
    if (id === 'done') { this.finish(); return; }
    if (id === 'up') this.scroll = Math.max(0, this.scroll - 1);
    else if (id === 'down') this.scroll = Math.min(Math.max(0, this.list().length - ROWS), this.scroll + 1);
    else { this.tab = Number(id.slice(3)); this.scroll = 0; this.onTab(this.tab); }
  }

  protected override keyFor(e: KeyEv): string | null {
    if (e.key === 'ArrowUp') return 'up';
    if (e.key === 'ArrowDown') return 'down';
    return super.keyFor(e);
  }

  private list(): Produced[] { return this.ctl.state.produced ?? []; }

  /** DAT 398..405+: the line on the current side. */
  private bottomLine(own: number, rank: number): string {
    const d = this.a.dat;
    if (this.tab === 0) return formatLine(d[own === 1 ? 398 : 399] ?? '', undefined, own);
    if (this.tab === 1) return formatLine(d[own === 1 ? 400 : 401] ?? '', undefined, own);
    if (this.tab === 2) return formatLine(d[402] ?? '', undefined, own);
    if (this.tab === REPORT_PRODUCTION) return formatLine(d[own === 1 ? 404 : 403] ?? '', undefined, own);
    return d[405 + rank] ?? '';
  }

  protected paint(p: Port): void {
    const s = this.ctl.state, r = report(s, this.ctl.w, this.tab);
    drawT3DFrame(p, box(19, 19, 226, 314));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    sunken(p, box(245, 20, 256, 39), this.a.dat[388 + this.tab] ?? '', 36);
    TAB_ICONS.forEach((icon, i) => iconButton(p, TAB(i), icon, i === this.tab));
    sunken(p, box(245, 103, 256, 19), this.a.dat[393 + this.tab] ?? '');
    if (this.tab === REPORT_PRODUCTION) this.drawList(p);
    else this.drawBars(p, r.values, r.max);
    sunken(p, box(245, 281, 256, 19), this.bottomLine(r.own, r.rank));
    this.button(p, OK, this.str(1000, 1, 'OK'), true);
  }

  private drawBars(p: Port, values: number[], max: number): void {
    const s = this.ctl.state;
    for (let side = 0; side < 8; side++) {
      if (!s.players[side]!.alive) continue;
      const top = GY + 30 + 14 * side, left = GX + 9;
      const len = Math.max(1, max > 0 ? Math.trunc((Math.max(0, values[side]!) * 240) / max) : 1);
      const sx = 320 + 8 * (side % 4), sy = 40 + 8 * (side >> 2);
      for (let x = 0; x < len; x += 8) {
        const w = Math.min(8, len - x);
        p.copyBits(p.pictures(30024), rect(sx, sy, sx + w, sy + 8), rect(left + x, top, left + x + w, top + 8), 'copy', c => p.clut.color2Index(c));
      }
      bevel(p, rect(left - 1, top - 1, left + len + 1, top + 9), 0xfc, 0xf8);
    }
    // the scale: dark, then its light (+2,+2) and cream (+1,+1) copies
    const ticks: [number, number, number][] = [[7, 16, 6], [67, 18, 4], [127, 16, 6], [187, 18, 4], [247, 16, 6]];
    for (const [d, col] of [[0, 0xfc], [2, 0xf8], [1, 0xe0]] as const) {
      p.foreIndex(col);
      p.moveTo(GX + 7 + d, GY + 22 + d); p.lineTo(GX + 247 + d, GY + 22 + d);
      for (const [x, y, n] of ticks) { p.moveTo(GX + x + d, GY + y + d); p.lineTo(GX + x + d, GY + y + d + n); }
    }
    sunken(p, box(GX + 5 - 30, GY, 60, 19), '0');
    sunken(p, box(GX + 127 - 30, GY, 60, 19), String(max >> 1));
    sunken(p, box(GX + 251 - 60, GY, 60, 19), String(max), 17, -1);
  }

  private drawList(p: Port): void {
    const s = this.ctl.state, all = this.list();
    drawT3DFrame(p, LIST);
    const bar = box(LIST.right - 18, LIST.top + 1, 17, LIST.bottom - LIST.top - 2);
    if (all.length <= ROWS) drawInactiveVScrollBar(p, bar);
    else {
      drawInactiveVScrollBar(p, bar);
      // live arrows: a triangle at each end of the bar
      p.foreIndex(0xff);
      for (let i = 0; i < 5; i++) {
        p.paintRect(rect(bar.left + 8 - i, bar.top + 5 + i, bar.left + 9 + i, bar.top + 6 + i));
        p.paintRect(rect(bar.left + 8 - i, bar.bottom - 6 - i, bar.left + 9 + i, bar.bottom - 5 - i));
      }
    }
    all.slice(this.scroll, this.scroll + ROWS).forEach((e, k) => {
      const y = LIST.top + 2 + k * ROW_H;
      sunken(p, box(LIST.left + 2, y + 6, 16, 19), String(this.scroll + k + 1), 17, 0);
      drawProdView(p, this.a, LIST.left + 18, y, s.current, e.type, this.ctl.w.units.length);
      sunken(p, box(LIST.left + 56, y + 6, 156, 19), this.rowText(e), 17, 0);
    });
  }

  /** "... dest" an arrival, "origin ..." sent on, "city" made here. */
  private rowText(e: Produced): string {
    const name = (i: number) => this.ctl.state.cities[i]?.name ?? '';
    if (e.kind === 0) return `... ${e.to < 0 ? 'Standard' : name(e.to)}`;
    return e.kind === 1 ? `${name(e.from)} ...` : name(e.from);
  }
}

/** FUN_10047abc: a 1-px frame, `dark` top and left, `light` bottom and right. */
function bevel(p: Port, r: Rect, dark: number, light: number): void {
  p.foreIndex(dark);
  p.moveTo(r.left, r.bottom - 1); p.lineTo(r.left, r.top); p.lineTo(r.right - 1, r.top);
  p.foreIndex(light);
  p.lineTo(r.right - 1, r.bottom - 1); p.lineTo(r.left + 1, r.bottom - 1);
}
