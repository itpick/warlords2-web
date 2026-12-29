// The human's site windows: View 4100 "Searching" (the guardian and the find), View 4120 the
// sage, and the info window of a ruin or temple (View 3305's pane in the city window's frame).
// Positions are the views' (assets/data/views.json) and main.c ShowSearchingDialog /
// ShowSageDialog; the info pane's four key icons are not drawn (their art is not identified).
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DButtonDisabled, drawT3DFrame } from '../../gfx/controls';
import { drawKeyed } from '../../gfx/sprites';
import type { Assets } from '../../data/assets';
import type { Point } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import type { GameController } from './controller';
import { drawMarble, formatLine, placeDialog, type MarbleEdge } from './dialogs';
import { drawOverview, OV_H, OV_W } from './overview';

export const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
export const edges = (w: number, h: number, right: number): MarbleEdge[] =>
  [[1004, 0, 0, w, 7], [1005, 0, 7, 7, h], [1006, 0, h - 7, w, h], [right, w - 7, 0, w, h]];
const OVER = rect(20, 20, 20 + OV_W, 20 + OV_H);

/** A modal window with push buttons that act on a release inside the pressed one. */
export abstract class Buttons<T> implements Win {
  abstract readonly name: string;
  readonly layer = 'modal' as const;
  readonly done: Promise<T>;
  readonly content: Rect;
  private settle!: (v: T) => void;
  private settled = false;
  private pressed: string | null = null;

  constructor(protected readonly a: Assets, protected readonly w: number, protected readonly h: number) {
    this.done = new Promise(res => { this.settle = res; });
    const at = placeDialog(w, h);
    this.content = rect(at.x, at.y, at.x + w, at.y + h);
  }

  protected abstract buttons(): Record<string, Rect>;
  protected abstract press(id: string): void;
  protected abstract paint(p: Port): void;

  protected finish(v: T): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(v);
  }

  protected str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }

  protected text(p: Port, x: number, y: number, w: number, s: string, size = 17, just = -2): void {
    drawSunkenText(p, rect(x, y, x + w, y + (size > 17 ? 39 : 19)), s, 'Illuria', size, just);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    this.paint(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private hit(e: MouseEv): string | null {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    return Object.entries(this.buttons()).find(([, r]) => inside(r, x, y))?.[0] ?? null;
  }

  mouseDown(e: MouseEv): void { this.pressed = this.hit(e); }
  mouseUp(e: MouseEv): void {
    const b = this.pressed;
    this.pressed = null;
    if (b && !e.cancelled && this.hit(e) === b) this.press(b);
  }

  key(e: KeyEv): boolean {
    if (e.mods.command) return false;
    const b = this.buttons();
    if (e.key === 'Enter' || e.key === 'Return') {
      const id = ['take', 'ok', 'done'].find(k => b[k]);
      if (id) this.press(id);
    } else if (e.key === 'Escape' && b.done) this.press('done');
    return true;
  }
}

const SEARCH_DONE = rect(330, 330, 394, 351), SEARCH_TAKE = rect(20, 330, 84, 351);

/** View 4100. With an item found, Take it (the default) or Done, which leaves it there. */
export class SearchWindow extends Buttons<'take' | 'done'> {
  readonly name = 'search';
  constructor(a: Assets, private readonly lines: readonly string[], private readonly item: boolean) { super(a, 414, 364); }

  protected buttons(): Record<string, Rect> {
    return this.item ? { done: SEARCH_DONE, take: SEARCH_TAKE } : { done: SEARCH_DONE };
  }
  protected press(id: string): void { this.finish(id === 'take' ? 'take' : 'done'); }
  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1015));
    p.clip = rect(0, 0, this.w, this.h);
    drawT3DFrame(p, rect(46, 48, 46 + 322, 48 + 202));
    p.drawPicture(4100, 47, 49);
    this.text(p, 7, 10, 400, this.str(4100, 1, 'Searching'), 36, 1);
    this.lines.forEach((s, i) => this.text(p, 17, 251 + 19 * i, 380, s));
    drawT3DButton(p, SEARCH_DONE, this.str(1000, 5, 'Done'));
    if (this.item) {
      drawDefaultRing(p, insetRect(SEARCH_TAKE, -4, -4));
      drawT3DButton(p, SEARCH_TAKE, this.str(4100, 2, 'Take it'));
    }
  }
}

const SAGE_ITEMS = rect(260, 311, 324, 332), SAGE_MONEY = rect(342, 311, 406, 332), SAGE_MAPS = rect(424, 311, 488, 332);
const SAGE_OK = rect(424, 311, 488, 332);

/** What the sage's "Items" needs: whether there is anything to list, and the list itself, which
 *  runs the search and returns the site shown and what is said, or null for Cancel. */
export type SageItems = { any: boolean; choose: () => Promise<{ at: Point; lines: string[] } | null> };

/** View 4120. Money pays a gem at once; Maps asks for a point on the overview first; Items lists
 *  the hidden sites' finds (View 4130). There is no way out without one of them. */
export class SageWindow extends Buttons<void> {
  readonly name = 'sage';
  private stage: 'choose' | 'point' | 'answered' = 'choose';
  private answer: string[] = [];
  private readonly from: Point | null;
  /** The site an item answer showed. */
  private shown: Point | null = null;

  /** `money` and `maps` run the search and return the gold paid. */
  constructor(a: Assets, private readonly ctl: GameController,
    private readonly money: () => number, private readonly maps: (at: Point) => void,
    private readonly items: SageItems) {
    super(a, 508, 352);
    const lead = ctl.selection ? ctl.state.armies[ctl.selection.lead] : undefined;
    this.from = lead ? { x: lead.x, y: lead.y } : null;
  }

  protected buttons(): Record<string, Rect> {
    if (this.stage === 'choose') return { ...(this.items.any ? { items: SAGE_ITEMS } : {}), money: SAGE_MONEY, maps: SAGE_MAPS };
    return this.stage === 'point' ? {} : { ok: SAGE_OK };
  }
  private dat(i: number): string { return this.a.dat[i] ?? ''; }
  protected press(id: string): void {
    if (id === 'items') {
      void this.items.choose().then(r => {
        if (!r) return;
        this.answer = r.lines;
        this.shown = r.at;
        this.stage = 'answered';
        this.ctl.onChange();
      });
    } else if (id === 'money') {
      this.answer = [this.dat(345), formatLine(this.dat(346), undefined, this.money())];
      this.stage = 'answered';
    } else if (id === 'maps') {
      this.answer = [this.dat(347), this.dat(348), this.dat(349)];
      this.stage = 'point';
    } else if (id === 'ok') this.finish();
    this.ctl.onChange();
  }
  override mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    if (this.stage === 'point' && inside(OVER, x, y)) {
      this.stage = 'answered';
      this.maps({ x: Math.trunc((x - OVER.left) / 2), y: Math.trunc((y - OVER.top) / 2) });
      this.ctl.onChange();
      return;
    }
    super.mouseDown(e);
  }
  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1008));
    p.clip = rect(0, 0, this.w, this.h);
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    if (this.from && this.shown) {                        // the way from the sage to the site
      p.rgbForeColor(0xffff, 0xffff, 0xffff);
      p.moveTo(OVER.left + this.from.x * 2, OVER.top + this.from.y * 2);
      p.lineTo(OVER.left + this.shown.x * 2, OVER.top + this.shown.y * 2);
      p.paintRect(rect(OVER.left + this.shown.x * 2 - 2, OVER.top + this.shown.y * 2 - 2,
        OVER.left + this.shown.x * 2 + 4, OVER.top + this.shown.y * 2 + 4));
      p.rgbForeColor(0, 0, 0);
    }
    p.clip = rect(0, 0, this.w, this.h);
    this.text(p, 245, 20, 256, this.str(4120, 1, 'A Sage!'), 36, 1);
    for (let i = 0; i < 5; i++) this.text(p, 245, 83 + 20 * i, 256, this.dat(361 + i), 17, 1);
    this.answer.forEach((s, i) => this.text(p, 245, 209 + 20 * i, 256, s, 17, 1));
    if (this.stage === 'choose') {
      (this.items.any ? drawT3DButton : drawT3DButtonDisabled)(p, SAGE_ITEMS, this.str(4120, 2, 'Items'));
      drawT3DButton(p, SAGE_MONEY, this.str(4120, 3, 'Money'));
      drawT3DButton(p, SAGE_MAPS, this.str(4120, 4, 'Maps'));
    } else if (this.stage === 'answered') {
      drawDefaultRing(p, insetRect(SAGE_OK, -4, -4));
      drawT3DButton(p, SAGE_OK, this.str(1000, 2, 'OK'));
    }
  }
}

const INFO_DONE = rect(441, 296, 501, 317);
const PL = 245, PT = 20;   // the city window's pane origin

/** The pane's text lines: type, explored, then the description. */
export function siteLines(a: Assets, ctl: GameController, si: number): string[] {
  const s = ctl.state, c = s.cities[si]!;
  const explored = ((c.site.visited ?? 0) & (1 << s.current)) !== 0;
  const desc = a.siteDescs(s.scenario)[String(si - s.cityCount)] ?? '';
  return [`Type: ${c.sType === 2 ? 'Temple' : 'Ruin'}`, `Explored: ${explored ? 'Yes' : 'No'}`, ...desc.split('|').slice(0, 3)];
}

/** The ruin pane of the city window's frame (View 3305): the name, the picture and the lines.
 *  Also the City window's fifth tab (View > Ruins). */
export function drawSitePane(p: Port, a: Assets, ctl: GameController, si: number): void {
  const c = ctl.state.cities[si]!;
  const text = (x: number, y: number, w: number, str: string, size = 17, just = -2) =>
    drawSunkenText(p, rect(x, y, x + w, y + (size > 17 ? 39 : 19)), str, 'Illuria', size, just);
  const dx = OVER.left + c.x * 2 - 2, dy = OVER.top + c.y * 2 - 1;
  drawKeyed(p, 30010, rect(96, 94, 106, 104), rect(dx, dy, dx + 10, dy + 10));
  p.clip = rect(0, 0, 520, 352);
  text(245, 20, 268, c.name, 36, 1);
  const art = p.pictures(c.sType === 2 ? 4101 : 4100);
  const at = rect(PL + 24, PT + 45, PL + 24 + 96, PT + 45 + 63);
  drawT3DFrame(p, insetRect(at, -1, -1));
  p.copyBits(art, rect(0, 0, art.width, art.height), at, 'copy', col => p.clut.color2Index(col));
  const [type, explored, ...desc] = siteLines(a, ctl, si);
  text(PL + 128, PT + 52, 127, type!);
  text(PL + 128, PT + 76, 127, explored!);
  desc.forEach((d, i) => text(PL + 6, PT + 199 + 20 * i, 249, d));
}

/** A ruin's or temple's details: its name, what it is, whether it has been explored, and the
 *  scenario's description. */
export class SiteWindow extends Buttons<void> {
  readonly name = 'site';
  constructor(a: Assets, private readonly ctl: GameController, private readonly si: number) { super(a, 520, 352); }

  lines(): string[] { return siteLines(this.a, this.ctl, this.si); }

  protected buttons(): Record<string, Rect> { return { done: INFO_DONE }; }
  protected press(): void { this.finish(); }
  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1008));
    p.clip = rect(0, 0, this.w, this.h);
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    drawSitePane(p, this.a, this.ctl, this.si);
    drawDefaultRing(p, insetRect(INFO_DONE, -4, -4));
    drawT3DButton(p, INFO_DONE, this.str(1000, 5, 'Done'));
  }
}
