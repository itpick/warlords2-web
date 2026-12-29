// History > Cities, Events, Gold, Winners (View 3500, PPC FUN_10037fe4): the map as the chosen
// turn's record left it, the tab's title, a graph over the turns (or that turn's events) and the
// arrows that walk the turns.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawKeyed } from '../../gfx/sprites';
import type { KeyEv, MouseEv } from '../events';
import type { GameController } from './controller';
import type { HistoryLine, HistoryRound } from '../../engine/history';
import { drawOverview } from './overview';
import { formatLine } from './dialogs';
import { Panel, box, iconButton, inside, sunken } from './panel';

export const HIST_CITY = 0, HIST_EVENTS = 1, HIST_GOLD = 2, HIST_WINNERS = 3;
const TAB_ICONS = [3500, 3503, 3501, 3502];                  // by tab: city, events, gold, winners
const TAB_X = [282, 426, 330, 378];                          // View 3500: city, gold, winn, even
const TAB = (i: number): Rect => box(TAB_X[i]!, 64, 40, 40);
const DONE = box(438, 307, 72, 29);
const LEFT = box(328, 311, 30, 21), RIGHT = box(376, 311, 30, 21);
const GRAPH = box(238, 109, 281, 176);
const PROGRESS = box(251, 285, 255, 15);

/** gs+0xA0: the side's colour code, a pltt 1000 entry's colour (15,7,8,9,10,6,5,0). */
const SIDE_RGB: [number, number, number][] = [
  [255, 255, 255], [255, 222, 28], [255, 127, 0], [194, 25, 0], [79, 171, 25], [0, 81, 207], [66, 189, 255], [0, 0, 0],
];

export class HistoryWindow extends Panel {
  readonly name = 'history';
  /** 1 .. turn-1: record history[cursor-1]. */
  cursor: number;
  private readonly last: number;
  private dragging = false;

  constructor(private readonly ctl: GameController, public tab: number, private readonly onTab: (t: number) => void = () => {}) {
    super(ctl.a, 526, 352);
    this.last = Math.max(1, Math.min(ctl.state.history?.length ?? 0, Math.min(ctl.state.turn, 201) - 1));
    this.cursor = this.last;
  }

  private record(i = this.cursor): HistoryRound | undefined { return this.ctl.state.history?.[i - 1]; }

  protected buttons(): Record<string, Rect> {
    const out: Record<string, Rect> = { done: DONE };
    for (let i = 0; i < 4; i++) out[`tab${i}`] = TAB(i);
    if (this.cursor > 1) out.left = LEFT;
    if (this.cursor < this.last) out.right = RIGHT;
    return out;
  }

  protected press(id: string): void {
    if (id === 'done') this.finish();
    else if (id === 'left') this.cursor--;
    else if (id === 'right') this.cursor++;
    else { this.tab = Number(id.slice(3)); this.onTab(this.tab); }
  }

  protected override keyFor(e: KeyEv): string | null {
    if (e.key === 'ArrowLeft') return 'left';
    if (e.key === 'ArrowRight') return 'right';
    return super.keyFor(e);
  }

  /** A press or drag on the graph moves the turn. */
  private scrub(e: MouseEv): void {
    const { x } = this.at(e), left = GRAPH.left + 35, w = GRAPH.right - GRAPH.left - 45;
    const n = this.last + 1;
    this.cursor = Math.max(1, Math.min(this.last, Math.trunc(((x - left) / w) * (n - 1)) + 1));
    this.onChange();
  }
  override mouseDown(e: MouseEv): void {
    const { x, y } = this.at(e);
    this.dragging = this.tab !== HIST_EVENTS && inside(GRAPH, x, y);
    if (this.dragging) this.scrub(e); else super.mouseDown(e);
  }
  mouseMove(e: MouseEv, down: boolean): void { if (down && this.dragging) this.scrub(e); }
  override mouseUp(e: MouseEv): void {
    if (this.dragging) { this.dragging = false; return; }
    super.mouseUp(e);
  }

  private values(rec: HistoryRound): number[] {
    if (this.tab === HIST_GOLD) return rec.gold;
    if (this.tab === HIST_WINNERS) return rec.scores ?? Array<number>(8).fill(0);
    const n = Array<number>(8).fill(0);
    for (const o of rec.cities) if (o < 8) n[o]!++;
    return n;
  }

  private comment(): string {
    const rec = this.record(), me = this.ctl.state.current;
    if (!rec) return '';
    const two = (dat: number, turn: number, v: string | number) =>
      (this.a.dat[dat] ?? '').replace('%d', String(turn)).replace(/%[ds]/, String(v));
    const v = this.values(rec);
    if (this.tab === HIST_CITY) return two(438, this.cursor, v[me]!);
    if (this.tab === HIST_GOLD) return two(440, this.cursor, v[me]!);
    let best = 0;
    for (let p = 1; p < 8; p++) if (v[p]! > v[best]!) best = p;
    return two(441, this.cursor, this.ctl.state.players[best]?.name ?? '');
  }

  protected paint(p: Port): void {
    const s = this.ctl.state, rec = this.record();
    // the map as the record left it: a razed city's mark goes
    const cities = rec ? s.cities.flatMap((c, i) => i >= s.cityCount ? [c] : rec.cities[i] === 0xff ? [] : [{ ...c, owner: rec.cities[i]! }]) : s.cities;
    const tiles = s.tiles;
    drawOverview(p, { a: this.ctl.a, w: this.ctl.w, state: { ...s, cities, tiles } } as unknown as GameController, 13, 20, 'dialog');
    sunken(p, box(238, 24, 281, 40), this.a.dat[434 + this.tab] ?? '', 36);
    for (let i = 0; i < 4; i++) iconButton(p, TAB(i), TAB_ICONS[i]!, i === this.tab);
    if (this.tab === HIST_EVENTS) this.drawEvents(p, rec);
    else this.drawGraph(p);
    if (this.tab === HIST_EVENTS) this.drawProgress(p);
    else sunken(p, box(238, 285, 281, 19), this.comment());
    sunken(p, box(244, 311, 83, 19), `Turn ${this.cursor}`);
    iconButton(p, LEFT, 3504, false, this.cursor > 1);
    iconButton(p, RIGHT, 3505, false, this.cursor < this.last);
    this.button(p, DONE, this.str(1000, 4, 'Done'), true);
  }

  private sideColour(p: Port, side: number): number { return p.clut.color2Index(SIDE_RGB[side]!); }

  private drawProgress(p: Port): void {
    const n = this.last + 1;
    const w = n > 1 ? Math.trunc((this.cursor * (PROGRESS.right - PROGRESS.left)) / (n - 1)) : 0;
    const me = this.ctl.state.current;
    p.foreIndex(this.sideColour(p, me));
    p.paintRect(rect(PROGRESS.left, PROGRESS.top, PROGRESS.left + w, PROGRESS.bottom));
    // then the rest in gs+0xB0's colour: black, red for the eighth side
    p.foreIndex(p.clut.color2Index(me === 7 ? SIDE_RGB[3]! : [0, 0, 0]));
    p.paintRect(rect(PROGRESS.left + w, PROGRESS.top, PROGRESS.right, PROGRESS.bottom));
  }

  private drawGraph(p: Port): void {
    const s = this.ctl.state, recs = s.history ?? [];
    const gx = GRAPH.left, gy = GRAPH.top;
    const left = 35, top = 5, w = GRAPH.right - gx - 45, h = GRAPH.bottom - gy - 35;
    const n = this.last + 1;                                  // the turn
    const floor = this.tab === HIST_GOLD ? 500 : this.tab === HIST_WINNERS ? 100 : 10;
    let max = floor;
    for (let i = 1; i < n; i++) { const r = recs[i - 1]; if (r) max = Math.max(max, ...this.values(r)); }
    const line = (x0: number, y0: number, x1: number, y1: number) => { p.moveTo(gx + x0, gy + y0); p.lineTo(gx + x1, gy + y1); };
    for (const [d, col] of [[0, 0xfc], [2, 0xf8], [1, 0xe0]] as const) {
      p.foreIndex(col);
      const l = left - 1 + d, t = top - 1 + d;
      line(l, t, l, t + h);
      line(l, t + h - 1, l + w, t + h - 1);
      for (const y of [t, t + Math.trunc(h / 2), t + h - 1]) line(l - 4, y, l, y);
      for (const x of [l, l + Math.trunc(w / 2), l + w - 1]) line(x, t + h - 1, x, t + h + 3);
    }
    // the turn cursor under the graph lines
    const cx = left + Math.trunc((this.cursor * w) / Math.max(1, n - 1));
    p.foreIndex(0x0d);
    line(cx, top - 2, cx, top + h + 6);
    const points = (side: number) => {
      const pts: [number, number][] = [[left + 1, top + h - 2]];
      for (let i = 1; i < n; i++) {
        const r = recs[i - 1];
        const v = r ? this.values(r)[side]! : 0;
        pts.push([left + Math.trunc((i * (w - 1)) / Math.max(1, n - 1)), top + h - Math.trunc((Math.max(0, v) * h) / max) - 2]);
      }
      return pts;
    };
    const stroke = (pts: [number, number][], dx: number, dy: number, col: number) => {
      p.foreIndex(col);
      for (let i = 1; i < pts.length; i++) line(pts[i - 1]![0] + dx, pts[i - 1]![1] + dy, pts[i]![0] + dx, pts[i]![1] + dy);
    };
    const sides = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => !s.players[i]!.off);
    p.penSize(2, 2);
    for (const side of sides) { const pts = points(side); stroke(pts, -1, -1, 0xfc); stroke(pts, 1, 1, 0xf8); }
    for (const side of sides) stroke(points(side), 0, 0, this.sideColour(p, side));
    p.penSize(1, 1);
    const label = (x: number, y: number, str: string, just: number) => {
      const lx = just === -1 ? x - 60 : just === 1 ? x - 30 : x;
      sunken(p, box(gx + lx, gy + y, 60, 19), str, 17, just);
    };
    label(left - 8, top + h - 8, '0', -1);
    label(left - 8, top - 6, String(max), -1);
    label(left, top + h + 8, '0', 0);
    label(left + w + 8, top + h + 8, String(n - 1), -1);
    label(left + Math.trunc(w / 2), top + h + 8, 'Turns', 1);
  }

  /** FUN_10037444: a row per line, the side's shield, the text, the other side's shield. */
  private drawEvents(p: Port, rec: HistoryRound | undefined): void {
    const shield = (side: number, x: number, y: number) => {
      if (side < 0 || side > 7) return;
      const sx = 112 + 16 * (side >> 2), sy = 94 + 14 * (side % 4);
      drawKeyed(p, 30010, rect(sx, sy, sx + 16, sy + 14), rect(x, y, x + 16, y + 14));
    };
    (rec?.lines ?? []).slice(0, 10).forEach((l, i) => {
      const y = GRAPH.top + 17 * i;
      shield(l.side, GRAPH.left + 3, y + 4);
      const text = this.eventText(l);
      sunken(p, box(GRAPH.left + 19, y + 3, 262, 19), text, 17, 0);
      if (l.kind >= 8 && l.kind <= 10) shield(l.b, GRAPH.left + 35 + (p.stringWidth(text) >> 3) * 8, y + 4);
    });
  }

  private eventText(l: HistoryLine & { side: number }): string {
    const s = this.ctl.state, d = (i: number) => this.a.dat[i] ?? '';
    const city = (i: number) => s.cities[i]?.name ?? '';
    const side = (i: number) => s.players[i]?.name ?? '';
    const two = (i: number, a: string, b: string) => formatLine(formatLine(d(i), a), b);
    switch (l.kind) {
      case 0: return two(444, l.text, city(l.a));
      case 1: return l.a === -1 ? formatLine(d(445), l.text) : l.a === -2 ? formatLine(d(446), l.text) : two(447, l.text, city(l.a));
      case 2: return formatLine(d(448), l.text);
      case 3: return formatLine(d(449), l.text);
      case 4: return formatLine(d(450), side(l.side));
      case 5: return l.a === -1 ? two(451, l.text, city(l.b)) : two(452, side(l.a), city(l.b));
      case 6: return two(453, l.text, l.a === 100 ? d(457) : l.a === 101 ? d(458) : l.a === 102 ? d(459) : s.items[l.a]?.name ?? '');
      case 7: return formatLine(d(454), side(l.side));
      case 8: return formatLine(d(460), side(l.a));
      case 9: return formatLine(d(455), side(l.a));
      case 10: return formatLine(d(456), side(l.a));
      default: return '';
    }
  }
}
