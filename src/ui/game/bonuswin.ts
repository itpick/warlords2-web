// View > Army Bonuses (View 3600, PPC FUN_1005ef84, rows FUN_100901a8, texts FUN_1005d948): the
// army types in the current side's fight order, each with its picture, name, strength, move, how
// it moves and its bonus. 27 rows of 30 px in a list that scrolls.
import type { Assets } from '../../data/assets';
import { S, type UnitType } from '../../data/units';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawScrollBar } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DFrame } from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import { drawArmySprite, drawKeyed } from '../../gfx/sprites';
import type { KeyEv, MouseEv } from '../events';
import type { GameController } from './controller';
import { drawMarble } from './dialogs';
import { Buttons, edges, inside } from './sitewins';

const W = 520, H = 352;
const ROWS = 27, ROW_H = 30;
const LIST = rect(38, 108, 38 + 429, 108 + 181);
const BAR = rect(LIST.right, LIST.top - 1, LIST.right + 16, LIST.bottom + 1);
const DONE = rect(432, 307, 504, 336);
/** DAT 792..809 (STR# 164): '  -', the bonus texts. */
const BONUS = 792;
/** ABITS (PICT 10004) row 30: the movement icons' left edges, 32x10. */
const MOVE_X = { fly: 184, forest: 248, hills: 152, both: 216 } as const;

/** FUN_1005d948 for a type by itself (no hero record): the first rule that applies. */
export function bonusText(u: UnitType, dat: readonly string[]): string {
  const st = (k: number) => u.stats[k] ?? 0;
  const line = (i: number, n?: number) => (dat[BONUS + i] ?? '').replace('%d', String(n ?? 0));
  const special = st(S.SPECIAL), pen = st(S.PENALTY);
  const site = [0, 1, 2, 3].map(k => st(S.SITE + k)), stack = [0, 1, 2, 3].map(k => st(S.STACK + k));
  if (special === 2) return line(3);
  if (special === 3) return line(4);
  if (st(S.ALLY) !== 0) return line(5, stack[1]);
  if (stack.every(v => v !== 0)) return line(16, stack[0]);
  if (special === 1) return line(6);
  if (pen !== 0) return line(7, pen);
  for (const [i, k] of [[8, 3], [9, 2], [10, 1], [11, 0]] as const) if (stack[k] !== 0) return line(i, stack[k]);
  for (const [i, k] of [[12, 3], [13, 2], [14, 1], [15, 0]] as const) if (site[k] !== 0) return line(i, site[k]);
  return line(0);
}

/** The types in fight order (rank 0 first), as many as the list has rows. */
export function fightList(fightOrder: readonly number[], side: number, nTypes: number): number[] {
  const at: number[] = [];
  for (let t = 0; t < 29; t++) at[fightOrder[side * 29 + t] ?? t] = t;
  return at.slice(0, ROWS).filter(t => t !== undefined && t < nTypes);
}

export class BonusWindow extends Buttons<void> {
  readonly name = 'bonuses';
  private scroll = 0;
  /** A drag of the list or the scroll bar: where it began. */
  private drag: { y: number; scroll: number } | null = null;

  constructor(a: Assets, private readonly ctl: GameController) { super(a, W, H); }

  private get types(): number[] { return fightList(this.ctl.state.fightOrder, this.ctl.state.current, this.ctl.w.units.length); }
  private get max(): number { return Math.max(0, this.types.length * ROW_H - (LIST.bottom - LIST.top)); }
  private setScroll(v: number): void {
    this.scroll = Math.max(0, Math.min(this.max, Math.round(v)));
    this.ctl.onChange();
  }

  protected buttons(): Record<string, Rect> { return { done: DONE }; }
  protected press(): void { this.finish(); }

  override mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    if (inside(LIST, x, y)) { this.drag = { y, scroll: this.scroll }; return; }
    if (inside(BAR, x, y)) {
      const page = LIST.bottom - LIST.top;
      if (y < BAR.top + 16) this.setScroll(this.scroll - ROW_H);
      else if (y >= BAR.bottom - 16) this.setScroll(this.scroll + ROW_H);
      else this.setScroll(this.scroll + (y < (BAR.top + BAR.bottom) / 2 ? -page : page));
      return;
    }
    super.mouseDown(e);
  }
  mouseMove(e: MouseEv, down: boolean): void {
    if (down && this.drag) this.setScroll(this.drag.scroll + this.drag.y - (e.y - this.content.top));
  }
  override mouseUp(e: MouseEv): void {
    if (this.drag) { this.drag = null; return; }
    super.mouseUp(e);
  }
  override key(e: KeyEv): boolean {
    if (e.key === 'ArrowUp') { this.setScroll(this.scroll - ROW_H); return true; }
    if (e.key === 'ArrowDown') { this.setScroll(this.scroll + ROW_H); return true; }
    if (e.key === 'Escape') { this.finish(); return true; }
    return super.key(e);
  }

  protected paint(p: Port): void {
    const s = this.ctl.state;
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    this.text(p, 23, 20, 474, this.str(3600, 1, 'Army Bonus'), 36, 1);
    this.text(p, 180, 87, 40, this.str(3600, 6, 'Str'));
    this.text(p, 238, 87, 57, this.str(3600, 7, 'Move'));
    this.text(p, 318, 87, 60, this.str(3600, 8, 'Bonus'));
    drawT3DFrame(p, rect(LIST.left - 2, LIST.top - 2, BAR.right + 1, LIST.bottom + 2));
    p.clip = LIST;
    this.types.forEach((t, i) => {
      const y = LIST.top + i * ROW_H - this.scroll;
      if (y + ROW_H <= LIST.top || y >= LIST.bottom) return;
      const u = this.ctl.w.units[t]!;
      drawArmySprite(p, this.a, s.current, u.id, LIST.left + 2, y);
      const cell = (x: number, w: number, str: string) =>
        drawSunkenText(p, rect(LIST.left + x, y + 5, LIST.left + x + w, y + 24), str, 'Illuria', 17, -2);
      cell(42, 108, u.name);
      cell(154, 40, String(u.stats[S.STRENGTH] ?? 0));
      cell(202, 24, String(u.stats[S.MOVE] ?? 0));
      const fly = !!u.stats[S.FLY], forest = !!u.stats[S.FOREST], hills = !!u.stats[S.HILLS];
      const icon = fly ? 'fly' : forest && hills ? 'both' : forest ? 'forest' : hills ? 'hills' : null;
      if (icon) {
        p.foreIndex(0xff);
        drawKeyed(p, 10004, rect(MOVE_X[icon], 30, MOVE_X[icon] + 32, 40), rect(LIST.left + 226, y + 8, LIST.left + 258, y + 18));
      }
      cell(274, 154, bonusText(u, this.a.dat));
    });
    p.clip = rect(0, 0, W, H);
    drawScrollBar(p, BAR, true, this.max > 0 ? { value: this.scroll, max: this.max, page: LIST.bottom - LIST.top } : null);
    drawDefaultRing(p, insetRect(DONE, -4, -4));
    drawT3DButton(p, DONE, this.str(1000, 5, 'Done'));
  }
}
