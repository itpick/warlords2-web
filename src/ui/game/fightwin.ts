// Orders > Fight Order… (View 4600, TFightOrderDialogBehavior; PPC FUN_100ae86c): the 27 places
// of the side's fight order, the unit holding each, the first to fight first. A click on a place
// takes it up, a click on a second swaps the two (FUN_100aeeec); a unit dragged to another place
// moves there and those between shift along (FUN_1009de7c, FUN_100af268); the arrows move the
// one taken up a place (FUN_100aeb94 / FUN_100aed40); Reset brings back the scenario's order
// (row 8, FUN_100aeafc). Done keeps it, Cancel does not. The window sends nothing itself:
// `closed` resolves with the new row, or null.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton } from '../../gfx/controls';
import { drawArmySprite, drawKeyed } from '../../gfx/sprites';
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawT3DIconButton } from './controlwin';
import { drawMarble, formatLine, placeDialog, type MarbleEdge } from './dialogs';

const W = 494, H = 364;
export const FIGHT_PLACES = 27;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
const box = (h: number, v: number, w: number, ht: number): Rect => rect(h, v, h + w, v + ht);
/** The inner view at (7,75): str0.. and arm0.. run four to a row, 120 apart, rows 31 apart. */
const labelAt = (k: number) => box(7 + (k % 4) * 120, 75 + 6 + Math.floor(k / 4) * 31, 50, 19);
export const armAt = (k: number): Rect => box(7 + 51 + (k % 4) * 120, 75 + Math.floor(k / 4) * 31, 32, 30);
export const FIGHT_BUTTONS = {
  reset: box(20, 324, 64, 20), cancel: box(334, 324, 64, 20), done: box(407, 320, 72, 29),
  left: box(402, 267, 30, 21), right: box(438, 267, 30, 21),
} as const;

export class FightOrderWindow implements Win {
  readonly name = 'fightorder';
  readonly layer = 'modal' as const;
  readonly closed: Promise<number[] | null>;
  readonly content: Rect;
  /** The working row: order[unit type] = its place. */
  order: number[];
  /** The place taken up, -1 none. */
  selected = -1;
  /** The place a press began on, and the pointer while it is dragged elsewhere. */
  private press: { k: number; x: number; y: number; moved: boolean } | null = null;
  private settle!: (row: number[] | null) => void;
  private settled = false;

  constructor(private readonly a: Assets, private readonly w: World, private readonly side: number,
    private readonly sideName: string, row: readonly number[], private readonly defaults: readonly number[],
    private readonly changed: () => void = () => {}) {
    this.order = [...row];
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  /** The unit type holding place k, or -1. */
  unitAt(k: number): number { return this.order.indexOf(k); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    // sid1 / sid2 (TSideSymbol): the side's 40x40 plate of PICT 30024 on both ends of the title
    for (const x of [15, 439]) p.copyBits(this.a.pict(30024), box(this.side * 40, 0, 40, 40), box(x, 15, 40, 40), 'copy');
    drawSunkenText(p, box(57, 15, 380, 40), this.a.strings['4600']?.[0] ?? 'Fighting Order', 'Illuria', 36, 1);
    drawSunkenText(p, box(7, 55, 480, 19), formatLine(this.a.dat[652] ?? 'Order of combat for %s', this.sideName), 'Illuria', 17, 1);
    for (let k = 0; k < FIGHT_PLACES; k++) {
      drawSunkenText(p, labelAt(k), `${k + 1}.`, 'Illuria', 17, 1);
      const r = armAt(k), t = this.unitAt(k);
      // FUN_100ae1a8 / FUN_1000873c: each place draws a ring of the ABITS strip (PICT 10004), the
      // first; the place taken up, the side's (index side + 2, so column side + 1)
      const sx = k === this.selected ? (this.side + 1) * 32 : t < 0 ? 512 : 0;
      p.foreIndex(0xff);
      drawKeyed(p, 10004, rect(sx, 0, sx + 32, 30), r);
      const u = t < 0 ? undefined : this.w.units[t];
      if (u) drawArmySprite(p, this.a, this.side, u.id, r.left, r.top);
    }
    drawT3DButton(p, FIGHT_BUTTONS.reset, this.a.strings['4600']?.[2] ?? 'Reset');
    drawT3DButton(p, FIGHT_BUTTONS.cancel, 'Cancel');
    const done = FIGHT_BUTTONS.done;
    drawDefaultRing(p, rect(done.left - 4, done.top - 4, done.right + 4, done.bottom + 4));
    drawT3DButton(p, done, 'Done');
    drawT3DIconButton(p, FIGHT_BUTTONS.left, 3504, this.selected > 0);
    drawT3DIconButton(p, FIGHT_BUTTONS.right, 3505, this.selected >= 0 && this.selected < FIGHT_PLACES - 1);
    // the drag's 30x30 outline under the pointer (FUN_1009de7c)
    if (this.press?.moved) {
      p.rgbForeColor(0, 0, 0);
      p.frameRect(rect(this.press.x - 15, this.press.y - 15, this.press.x + 15, this.press.y + 15));
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private swap(j: number, k: number): void {
    const a = this.unitAt(j), b = this.unitAt(k);
    if (a < 0 || b < 0) return;
    this.order[a] = k; this.order[b] = j;
  }

  private step(d: 1 | -1): void {
    const to = this.selected + d;
    if (this.selected < 0 || to < 0 || to >= FIGHT_PLACES) return;
    this.swap(this.selected, to);
    this.selected = to;
  }

  private finish(row: number[] | null): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(row);
  }

  /** FUN_100af268: the unit at `from` goes to `to`; those between close up towards `from`. */
  private insert(from: number, to: number): void {
    this.order = this.order.map(k => k === from ? to : from < to && k > from && k <= to ? k - 1
      : to < from && k >= to && k < from ? k + 1 : k);
    this.selected = to;
  }

  private placeAt(x: number, y: number): number {
    for (let k = 0; k < FIGHT_PLACES; k++) if (inside(armAt(k), x, y)) return k;
    return -1;
  }

  mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    const k = this.placeAt(x, y);
    this.press = k < 0 ? null : { k, x, y, moved: false };
    if (inside(FIGHT_BUTTONS.done, x, y)) this.finish(this.order);
    else if (inside(FIGHT_BUTTONS.cancel, x, y)) this.finish(null);
    else if (inside(FIGHT_BUTTONS.reset, x, y)) { this.order = [...this.defaults]; this.selected = -1; }
    else if (inside(FIGHT_BUTTONS.left, x, y)) this.step(-1);
    else if (inside(FIGHT_BUTTONS.right, x, y)) this.step(1);
    this.changed();
  }

  mouseMove(e: MouseEv, down: boolean): void {
    const t = this.press;
    if (!t || !down) return;
    t.x = e.x - this.content.left; t.y = e.y - this.content.top;
    t.moved ||= this.placeAt(t.x, t.y) !== t.k;
    if (t.moved) this.changed();
  }

  mouseUp(e: MouseEv): void {
    const t = this.press;
    this.press = null;
    if (!t) return;
    const k = this.placeAt(e.x - this.content.left, e.y - this.content.top);
    if (!e.cancelled && k >= 0) {
      if (k !== t.k) this.insert(t.k, k);
      else if (this.selected === k) this.selected = -1;
      else if (this.selected < 0) this.selected = k;
      else { this.swap(this.selected, k); this.selected = -1; }
    }
    this.changed();
  }

  key(e: KeyEv): boolean {
    if (e.key === 'Enter' || e.key === 'Return') this.finish(this.order);
    else if (e.key === 'Escape') this.finish(null);
    else if (e.key === 'ArrowLeft') this.step(-1);
    else if (e.key === 'ArrowRight') this.step(1);
    this.changed();
    return true;
  }
}
