// The hero windows: View 4020 (a level gained), View 4010 "Hero Levels", View 4000 (Inspect
// Heroes) and View 4130 (the sage's "Items" list). Positions, picture ids, text styles and
// justifications are the View resources'; strings are STR# 1000/3300/4000/4010/4120 and DAT 1000.
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DFrame } from '../../gfx/controls';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import type { Assets } from '../../data/assets';
import { HERO } from '../../data/units';
import { EMPTY, cityAt } from '../../engine/armies';
import { heroItemBonus } from '../../engine/battle';
import { carriedItems, groundItems, heroFemale, heroLevel, heroRecords, heroSlot, LEVEL_XP } from '../../engine/heroact';
import type { GameEvent } from '../../engine/commands';
import type { SageFind } from '../../engine/search';
import type { GameItem } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import type { GameController } from './controller';
import { drawMarble, formatLine, placeDialog } from './dialogs';
import { drawT3DIconButton } from './controlwin';
import { drawOverview, drawOverviewMarker, OV_H, OV_W } from './overview';
import { drawProdView } from './prodview';
import { Buttons, edges } from './sitewins';
import { ListBox } from './listbox';

const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
const box = (x: number, y: number, w: number, h: number) => rect(x, y, x + w, y + h);
const LEFT = -2, CENTER = 1, RIGHT = -1;

function label(p: Port, r: Rect, s: string, just: number, size = 17): void {
  drawSunkenText(p, r, s, 'Illuria', size, just);
}

// --- View 4020 --------------------------------------------------------------------------------

export type Promotion = Extract<GameEvent, { type: 'heroPromoted' }>;

/** The DAT 1000 group of a promotion to `level` (2..4): six strings, a woman's six after. */
export const promotionGroup = (level: number, female: boolean): number => 490 + (level - 2) * 12 + (female ? 6 : 0);

/** A click or a key closes it. */
export class PromotionWindow implements Win {
  readonly name = 'promotion';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  private settle!: () => void;

  constructor(private readonly a: Assets, private readonly e: Promotion) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(396, 276);
    this.content = box(at.x, at.y, 396, 276);
  }

  /** name, lin1..lin6. */
  lines(): string[] {
    const g = promotionGroup(this.e.level, this.e.female), s = (i: number) => this.a.dat[g + i] ?? '';
    const nums = [this.e.level, this.e.str, this.e.strGain, this.e.move, 2];
    return [s(0), this.e.name, s(1), s(2), s(3), s(4), s(5).replace(/%d/g, () => String(nums.shift()))];
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    p.clip = rect(0, 0, 396, 276);
    p.drawPicture(1016, 0, 0);
    p.drawPicture(4022 + this.e.level - 2, 38, 38);
    const [title, ...rest] = this.lines();
    label(p, box(38, 42, 320, 40), title!, CENTER, 36);
    [88, 108, 128, 148, 180, 200].forEach((y, i) => label(p, box(38, y, 320, 19), rest[i]!, CENTER));
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  mouseDown(_e: MouseEv): void { this.settle(); }
  key(_e: KeyEv): boolean { this.settle(); return true; }
}

// --- View 4010 --------------------------------------------------------------------------------

export type LevelRow = { rec: number; name: string; title: string; xp: string; needs: string; str: string; move: string };

/** The side's heroes, the highest level first. */
export function levelRows(ctl: GameController): LevelRow[] {
  const s = ctl.state;
  return heroRecords(s, s.current)
    .sort((i, j) => heroLevel(s.armies[j]!) - heroLevel(s.armies[i]!) || j - i)
    .map(rec => {
      const a = s.armies[rec]!, k = heroSlot(a), lvl = heroLevel(a) - 1;
      return { rec, name: a.name, title: ctl.a.dat[(heroFemale(ctl.w, a) ? 486 : 482) + lvl] ?? '',
        xp: String(a.xp[k]), needs: String(LEVEL_XP[lvl] ?? '-'), str: String(a.strength[k]), move: String(a.baseMove[k]) };
    });
}

const OK_4010 = box(432, 307, 72, 29);
/** View 4010's header statics: x, width. */
const HEAD: readonly [number, number][] = [[68, 50], [212, 50], [316, 32], [359, 44], [416, 27], [456, 44]];

export class HeroLevelsWindow extends Buttons<void> {
  readonly name = 'herolevels';
  constructor(a: Assets, private readonly ctl: GameController) { super(a, 520, 352); }
  protected buttons(): Record<string, Rect> { return { done: OK_4010 }; }
  protected press(): void { this.finish(); }
  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1008));
    p.clip = rect(0, 0, this.w, this.h);
    label(p, box(20, 20, 480, 40), this.str(4010, 1, 'Hero Levels'), CENTER, 36);
    HEAD.forEach(([x, w], i) => label(p, box(x, 65, w, 19), this.str(4010, i + 2, ''), LEFT));
    const rows = levelRows(this.ctl), types = this.ctl.w.units.length;
    for (let i = 0; i < 6; i++) {
      const r = rows[i], y = 94 + 30 * i;
      drawProdView(p, this.a, 28, 88 + 30 * i, this.ctl.state.current, r ? HERO : -1, types);
      if (!r) continue;
      label(p, box(68, y, 140, 19), r.name, LEFT);
      label(p, box(211, y, 105, 19), r.title, LEFT);
      label(p, box(316, y, 32, 19), r.xp, CENTER);
      label(p, box(359, y, 44, 19), r.needs, CENTER);
      label(p, box(416, y, 27, 19), r.str, CENTER);
      label(p, box(456, y, 44, 19), r.move, CENTER);
    }
    drawDefaultRing(p, insetRect(OK_4010, -4, -4));
    drawT3DButton(p, OK_4010, this.str(3300, 1, 'OK'));
  }
}

// --- View 4000 --------------------------------------------------------------------------------

/** STR "%s (%s)": what an item gives. */
export function itemText(it: GameItem): string {
  const tag = it.type === 8 ? 'com +1' : it.type === 2 ? `com +${it.value}` : it.type === 1 ? `bat +${it.value}`
    : it.type === 5 ? 'fly' : it.type === 6 ? 'move' : it.type === 7 ? `gold +${it.value}` : null;
  return tag === null ? it.name : `${it.name} (${tag})`;
}

/** The leadership table (data+0xb198), by strength with battle items. */
const COMMAND = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];
const OVER = box(18, 20, OV_W, OV_H);
const UP = box(257, 209, 21, 30);
const PREV = box(329, 310, 30, 21), NEXT = box(377, 310, 30, 21), OK_4000 = box(420, 307, 72, 29);

/** The Standard's and items' carrier is the unit, so the take and drop arrows are one button:
 *  "down" with a carried item selected, "up" with one on the ground, else "up" greyed. */
export class HeroInspectWindow extends Buttons<void> {
  readonly name = 'heroinspect';
  private index: number;
  readonly carried = new ListBox(box(290, 162, 207, 76));
  readonly ground = new ListBox(box(290, 244, 207, 58));
  private lastRow: { list: ListBox; row: number; when: number } | null = null;
  private readonly recs: number[];

  /** `focus`: the tile whose nearest hero is shown first. `move` takes or drops an item. */
  constructor(a: Assets, private readonly ctl: GameController, focus: { x: number; y: number },
    private readonly move: (army: number, item: number, take: boolean) => void) {
    super(a, 508, 352);
    this.recs = heroRecords(ctl.state, ctl.state.current);
    this.index = this.nearest(focus.x, focus.y);
  }

  private nearest(x: number, y: number): number {
    let best = 0, d = Infinity;
    this.recs.forEach((r, i) => {
      const a = this.ctl.state.armies[r]!, e = (a.x - x) ** 2 + (a.y - y) ** 2;
      if (e < d) { d = e; best = i; }
    });
    return best;
  }

  get hero(): number { return this.recs[this.index]!; }
  private carriedIds(): number[] { return carriedItems(this.ctl.state, this.hero); }
  private groundIds(): number[] {
    const a = this.ctl.state.armies[this.hero]!;
    return groundItems(this.ctl.state, a.x, a.y);
  }

  /** The panel's values. */
  info() {
    const s = this.ctl.state, rec = this.hero, a = s.armies[rec]!, k = heroSlot(a);
    const bonus = heroItemBonus(s, rec);
    const units = s.armies.flatMap((b, i) => b.owner === a.owner && b.x === a.x && b.y === a.y
      ? b.types.flatMap((t, slot) => (t === EMPTY || (i === rec && slot === k) ? [] : [t])) : []);
    let ci = cityAt(s, a.x, a.y);
    const inCity = ci >= 0;
    if (!inCity) {
      let d = Infinity;
      s.cities.slice(0, s.cityCount).forEach((c, i) => {
        const e = (a.x - c.x) ** 2 + (a.y - c.y) ** 2;
        if (e < d) { d = e; ci = i; }
      });
    }
    return {
      name: a.name, army: [HERO, ...units].slice(0, 8),
      where: this.a.dat[inCity ? 679 : 678] ?? '', city: s.cities[ci]?.name ?? '',
      battle: bonus.battle, command: COMMAND[Math.max(0, Math.min(9, a.strength[k]! + bonus.battle))]! + bonus.command,
      level: heroLevel(a), xp: a.xp[k]!,
    };
  }

  private action(): { take: boolean; item: number } | null {
    const c = this.carriedIds()[this.carried.selected], g = this.groundIds()[this.ground.selected];
    if (c !== undefined) return { take: false, item: c };
    return g !== undefined ? { take: true, item: g } : null;
  }

  private show(i: number): void {
    this.index = (i + this.recs.length) % this.recs.length;
    this.carried.reset(); this.ground.reset();
    this.lastRow = null;
    this.ctl.onChange();
  }

  private moveItem(): void {
    const act = this.action();
    if (!act) return;
    this.move(this.hero, act.item, act.take);
    this.carried.reset(); this.ground.reset();
    this.lastRow = null;
    this.ctl.onChange();
  }

  protected buttons(): Record<string, Rect> {
    const b: Record<string, Rect> = { done: OK_4000 };
    if (this.action()) b.move = UP;
    if (this.recs.length > 1) { b.prev = PREV; b.next = NEXT; }
    return b;
  }

  protected press(id: string): void {
    if (id === 'done') this.finish();
    else if (id === 'move') this.moveItem();
    else this.show(this.index + (id === 'prev' ? -1 : 1));
  }

  override mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    if (inside(OVER, x, y)) {
      this.show(this.nearest(Math.trunc((x - OVER.left) / 2), Math.trunc((y - OVER.top) / 2)));
      return;
    }
    for (const [list, other, n] of [[this.carried, this.ground, this.carriedIds().length],
      [this.ground, this.carried, this.groundIds().length]] as const) {
      const row = list.press(x, y, n);
      if (row < 0) continue;
      other.reset();
      if (this.lastRow?.list === list && this.lastRow.row === row && e.when - this.lastRow.when < 500) this.moveItem();
      else this.lastRow = { list, row, when: e.when };
      this.ctl.onChange();
      return;
    }
    this.ctl.onChange();                                          // the scroll bars
    super.mouseDown(e);
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'ArrowLeft' && this.recs.length > 1) { this.show(this.index - 1); return true; }
    if (e.key === 'ArrowRight' && this.recs.length > 1) { this.show(this.index + 1); return true; }
    return super.key(e);
  }

  protected paint(p: Port): void {
    const s = this.ctl.state, v = this.info(), types = this.ctl.w.units.length;
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1008));
    p.clip = rect(0, 0, this.w, this.h);
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    this.recs.forEach((r, i) => {                                  // PPC FUN_10094fc4: the others, then this one
      if (i !== this.index) drawOverviewMarker(p, OVER.left, OVER.top, s.armies[r]!.x, s.armies[r]!.y, 0);
    });
    drawOverviewMarker(p, OVER.left, OVER.top, s.armies[this.hero]!.x, s.armies[this.hero]!.y, 1);
    p.clip = rect(0, 0, this.w, this.h);
    label(p, box(245, 20, 256, 39), v.name, CENTER, 36);
    for (let i = 0; i < 8; i++) drawProdView(p, this.a, 245 + 32 * i, 66, s.current, v.army[i] ?? -1, types);
    label(p, box(245, 101, 83, 19), v.where, RIGHT);
    label(p, box(331, 101, 168, 19), v.city, LEFT);
    label(p, box(245, 121, 83, 19), this.str(4000, 1, 'Battle:'), RIGHT);
    label(p, box(331, 121, 30, 19), `+${v.battle}`, LEFT);
    label(p, box(245, 141, 83, 19), this.str(3200, 10, 'Command:'), RIGHT);
    label(p, box(331, 141, 30, 19), `+${v.command}`, LEFT);
    label(p, box(388, 121, 83, 19), this.str(4000, 2, 'Level:'), RIGHT);
    label(p, box(475, 121, 24, 19), String(v.level), LEFT);
    label(p, box(388, 141, 83, 19), this.str(3200, 11, 'Experience:'), RIGHT);
    label(p, box(475, 141, 24, 19), String(v.xp), LEFT);
    this.wrapped(p, box(245, 162, 45, 47), this.str(4000, 3, 'Items being carried'));
    this.wrapped(p, box(245, 244, 45, 47), this.str(4000, 4, 'On ground'));
    this.carried.draw(p, this.carriedIds().map(i => itemText(s.items[i]!)));
    this.ground.draw(p, this.groundIds().map(i => itemText(s.items[i]!)));
    const act = this.action();
    drawT3DIconButton(p, UP, act && !act.take ? 3507 : 3506, !!act);
    drawT3DIconButton(p, PREV, 3504, this.recs.length > 1);
    drawT3DIconButton(p, NEXT, 3505, this.recs.length > 1);
    label(p, box(245, 311, 72, 19), formatOf(this.a.dat[684] ?? '%d of %d', this.index + 1, this.recs.length), CENTER);
    drawDefaultRing(p, insetRect(OK_4000, -4, -4));
    drawT3DButton(p, OK_4000, this.str(3300, 1, 'OK'));
  }

  /** TxSt 1021, a narrow label broken at spaces (16 px a line): QuickDraw's "condense" takes a
   *  pixel from every character. */
  private wrapped(p: Port, r: Rect, s: string): void {
    p.textFont('Illuria'); p.textSize(17);
    const width = (t: string) => p.stringWidth(t) - t.length;
    const lines: string[] = [];
    for (const word of s.split(' ')) {
      const joined = lines.length ? `${lines[lines.length - 1]} ${word}` : word;
      if (lines.length && width(joined) <= r.right - r.left) lines[lines.length - 1] = joined;
      else lines.push(word);
    }
    lines.forEach((t, i) => {
      let x = r.left;
      for (const ch of t) {
        label(p, box(x, r.top + 16 * i, 19, 19), ch, LEFT);
        p.textFont('Illuria'); p.textSize(17);
        x += p.stringWidth(ch) - 1;
      }
    });
  }
}

const formatOf = (s: string, ...n: number[]) => s.replace(/%d/g, () => String(n.shift()));

// --- View 4130 --------------------------------------------------------------------------------

const LIST_4130 = box(20, 38, 180, 124), CANCEL = box(20, 175, 64, 20), OK_4130 = box(126, 171, 72, 28);

/** The sage's "Items": the site chosen, or null for Cancel. */
export class SageItemsWindow extends Buttons<number | null> {
  readonly name = 'sageitems';
  readonly list = new ListBox(LIST_4130);
  constructor(a: Assets, private readonly ctl: GameController, private readonly finds: readonly SageFind[]) {
    super(a, 220, 214);
  }

  rows(): string[] {
    return this.finds.map(f => (f.kind === 'gold' ? 'Gold' : f.kind === 'allies' ? 'Allies' : this.ctl.state.items[f.item!]?.name ?? ''));
  }

  protected buttons(): Record<string, Rect> {
    return this.list.selected < 0 ? { cancel: CANCEL } : { cancel: CANCEL, ok: OK_4130 };
  }
  protected press(id: string): void { this.finish(id === 'ok' ? this.finds[this.list.selected]!.site : null); }

  override mouseDown(e: MouseEv): void {
    this.list.press(e.x - this.content.left, e.y - this.content.top, this.finds.length);
    this.ctl.onChange();
    super.mouseDown(e);
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'Escape') { this.finish(null); return true; }
    return super.key(e);
  }

  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1014));
    p.clip = rect(0, 0, this.w, this.h);
    label(p, box(7, 13, 206, 19), this.str(4120, 2, 'Items'), CENTER, 24);
    this.list.draw(p, this.rows());
    drawT3DButton(p, CANCEL, this.str(1000, 1, 'Cancel'));
    drawDefaultRing(p, insetRect(OK_4130, -4, -4));
    drawT3DButton(p, OK_4130, this.str(1000, 2, 'OK'));
  }
}

