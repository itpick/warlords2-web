// View 4200, the quest (PPC FUN_1004d0d0 / FUN_1004c0b8 the quest itself, as taken at a temple
// or from Reports > Quest; FUN_1004d9cc / FUN_1004d404 a completed one): 508x352 on the marble; the overview (20,20) 224x312 with the
// quest drawn on it and the knight on the quest hero; the scroll PICT 4200 (245,40); 'str1'
// (279,63) 206x48 in Illuria 24 and 'str2'..'str7' (from (272,118), 20 apart) in Illuria 17,
// plain brown (TxSt 1025 / 1012); OK (the view's 'done', 420,307 72x29 with its ring). The
// view's title "Quest" (hidden in the resource) and one of the four "no quest" lines (DAT
// 234..237) show instead of the scroll when the side holds no quest. The lines are DAT 238..278.
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DFrame } from '../../gfx/controls';
import { drawKeyed } from '../../gfx/sprites';
import type { Assets } from '../../data/assets';
import { HERO } from '../../data/units';
import type { Point } from '../../engine/state';
import type { GameEvent } from '../../engine/commands';
import { fogBit } from '../../engine/fog';
import {
  QUEST_FIND_ITEM, QUEST_KILL_TYPE, QUEST_OCCUPY, QUEST_RAZE, QUEST_SLAUGHTER, QUEST_SLAY_HERO, QUEST_STEAL_GOLD,
  questItemPos, questRec,
} from '../../engine/quests';
import type { GameController } from './controller';
import { drawMarble, formatLine } from './dialogs';
import { drawOverview, drawOverviewMarker, OV_H, OV_W } from './overview';
import { Buttons, edges } from './sitewins';

export type QuestCompleted = Extract<GameEvent, { type: 'questCompleted' }>;

const OVER = rect(20, 20, 20 + OV_W, 20 + OV_H);
const TITLE = rect(244, 20, 244 + 256, 20 + 39), NONE = rect(245, 111, 245 + 256, 111 + 19);
export const QUEST_DONE = rect(424, 311, 424 + 64, 311 + 21);
const LINES: Rect[] = [
  [279, 63, 206, 48], [272, 118, 215, 20], [271, 138, 215, 20], [269, 158, 216, 20],
  [269, 178, 217, 20], [269, 198, 217, 20], [269, 217, 216, 20],
].map(([x, y, w, h]) => rect(x!, y!, x! + w!, y! + h!));
/** The overview overlays' pltt 1000 colour 8, and the marker's edge 255. */
const MARK = 8, EDGE = 255;

/** FUN_1002c970: an eight-way sign test, not an angle; the y axis grows south. */
export function questDirection(from: Point, to: Point): string {
  if (from.x === to.x) return from.y < to.y ? 'south' : 'north';
  if (from.y === to.y) return from.x < to.x ? 'east' : 'west';
  if (to.x < from.x) return to.y < from.y ? 'northwest' : 'southwest';
  return to.y < from.y ? 'northeast' : 'southeast';
}

export class QuestWindow extends Buttons<void> {
  readonly name = 'quest';

  /** FUN_1005f678(0x15, -1): the "no quest" line, one of DAT 234..237. */
  private readonly none = 234 + Math.floor(Math.random() * 4);

  /** Without `completed` the current side's quest; with it, the quest just completed. */
  constructor(a: Assets, private readonly ctl: GameController, private readonly completed?: QuestCompleted) {
    super(a, 508, 352);
  }

  get closed(): Promise<void> { return this.done; }

  protected buttons(): Record<string, Rect> { return { done: QUEST_DONE }; }
  protected press(): void { this.finish(); }

  private get side(): number { return this.completed?.player ?? this.ctl.state.current; }

  /** The quest hero's tile; null with no quest held (FUN_1004d0d0: the quest active and its
   *  record a hero on the map). */
  private heroAt(): Point | null {
    if (this.completed) return this.completed.at;
    const q = questRec(this.ctl.state, this.side), h = this.ctl.state.armies[q.hero];
    return q.active && h && h.x >= 0 && h.y >= 0 && h.types.includes(HERO) ? { x: h.x, y: h.y } : null;
  }

  /** 'str1'..'str7'; an empty one is not set. */
  lines(): string[] {
    const s = this.ctl.state, dat = (i: number, name?: string, n?: number) => formatLine(this.a.dat[i] ?? '', name, n);
    const c = this.completed;
    if (c) {
      const [a, b, what] = c.kind === 0 ? [274, 275, s.items[c.arg]?.name ?? '']
        : c.kind === 1 ? [272, 273, s.cities[c.arg]?.name ?? '']
        : [276, 277, dat(278, c.kind === 2 ? 'gold' : this.ctl.w.units[c.ally]?.name ?? '', c.arg)];
      return [`${c.hero}'s Quest`, dat(270), dat(271), '', dat(a as number), dat(b as number), what as string];
    }
    const q = questRec(s, this.side), h = this.heroAt();
    if (!h) return [];
    const head = `${s.armies[q.hero]!.name}'s Quest`;
    const to = (p: Point | null | undefined) => (p ? questDirection(h, p) : '');
    switch (q.type) {
      case QUEST_SLAY_HERO: {
        const t = s.armies[q.target];
        return [head, dat(238), dat(239), dat(240, t ? s.players[t.owner]?.name ?? '' : ''), dat(241), to(t)];
      }
      case QUEST_FIND_ITEM:
        return [head, dat(242), dat(243), s.items[q.target]?.name ?? '', '', dat(244), to(questItemPos(s, q.target))];
      case QUEST_KILL_TYPE:
        return [head, dat(245), dat(246), dat(247), this.ctl.w.units[q.target]?.name ?? ''];
      case QUEST_SLAUGHTER:
        return [head, dat(248), dat(249, undefined, q.need), s.players[q.target]?.name ?? '', '', dat(250), dat(251, undefined, q.have)];
      case QUEST_OCCUPY:
      case QUEST_RAZE: {
        const base = q.type === QUEST_OCCUPY ? 252 : 258, city = s.cities[q.target]!;
        // "fabled": on a hidden map, the city's tiles (0,0), (1,1) and (0,1) all unexplored
        const fabled = !this.known(city.x, city.y) && !this.known(city.x + 1, city.y + 1) && !this.known(city.x, city.y + 1);
        return [head, dat(base), dat(base + (fabled ? 2 : 1), city.name), dat(base + 3), dat(base + 4), dat(base + 5), to(city)];
      }
      case QUEST_STEAL_GOLD:
        return [head, dat(264), dat(265, undefined, q.need), dat(266), dat(267), dat(268), dat(269, undefined, q.have)];
      default:
        return [head];
    }
  }

  private known(x: number, y: number): boolean {
    const s = this.ctl.state;
    return !s.options.hiddenMap || fogBit(s.fogExplored, this.side, x, y);
  }

  private fill(p: Port, l: number, t: number, w: number, h: number): void {
    p.paintRect(rect(OVER.left + l, OVER.top + t, OVER.left + l + w, OVER.top + t + h));
  }

  /** FUN_1002c734: a line, only between explored tiles. */
  private line(p: Port, a: Point, b: Point): void {
    if (!this.known(a.x, a.y) || !this.known(b.x, b.y)) return;
    p.foreIndex(MARK);
    p.moveTo(OVER.left + a.x * 2 - 2, OVER.top + a.y * 2 - 2);
    p.lineTo(OVER.left + b.x * 2 - 2, OVER.top + b.y * 2 - 2);
  }

  /** FUN_1002c310 and FUN_1002c508: the 4x4 marker with its edge (no lower corners), then the
   *  8x8 box around it. */
  private mark(p: Port, at: Point): void {
    if (!this.known(at.x, at.y)) return;
    const x = at.x * 2, y = at.y * 2;
    p.foreIndex(MARK); this.fill(p, x, y, 4, 4);
    p.foreIndex(EDGE);
    this.fill(p, x - 1, y - 1, 6, 1); this.fill(p, x, y + 4, 4, 1);
    this.fill(p, x - 1, y - 1, 1, 5); this.fill(p, x + 4, y - 1, 1, 5);
    p.foreIndex(MARK);
    this.fill(p, x - 2, y - 2, 8, 1); this.fill(p, x - 2, y + 5, 8, 1);
    this.fill(p, x - 2, y - 2, 1, 8); this.fill(p, x + 5, y - 2, 1, 8);
  }

  /** FUN_100625a8: the units of side `owner` (one marker a tile), or those of type `type` of the
   *  other sides, each as its side's 16x10 sprite (PICT 30010, row 164). */
  private units(p: Port, owner: number, type: number): void {
    const s = this.ctl.state, seen = new Set<number>();
    for (const a of s.armies) {
      if (a.x < 0 || a.y < 0 || a.owner === this.side || !this.known(a.x, a.y)) continue;
      if (owner >= 0 ? a.owner !== owner || !a.types.some(t => t !== 0xff) : !a.types.includes(type)) continue;
      const tile = a.y * 1000 + a.x;
      if (owner >= 0 && seen.has(tile)) continue;
      seen.add(tile);
      const sx = (a.owner >= 0 && a.owner < 8 ? a.owner : 8) * 16, dx = OVER.left + a.x * 2 - 1, dy = OVER.top + a.y * 2 - 1;
      drawKeyed(p, 30010, rect(sx, 164, sx + 16, 174), rect(dx, dy, dx + 16, dy + 10));
    }
  }

  private overlay(p: Port, h: Point): void {
    const s = this.ctl.state, c = this.completed;
    const reach = (to: Point) => { this.line(p, h, to); this.mark(p, to); };
    if (c) {
      if (c.kind === 1) reach(s.cities[c.arg]!);
      return;
    }
    const q = questRec(s, this.side);
    switch (q.type) {
      case QUEST_SLAY_HERO: if (s.armies[q.target]) reach(s.armies[q.target]!); break;
      case QUEST_FIND_ITEM: { const at = questItemPos(s, q.target); if (at) reach(at); break; }
      case QUEST_KILL_TYPE: this.units(p, -1, q.target); break;
      case QUEST_SLAUGHTER: this.units(p, q.target, -1); break;
      case QUEST_OCCUPY:
      case QUEST_RAZE: reach(s.cities[q.target]!); break;
    }
  }

  /** A TStaticText line: plain brown, centred, broken at the last space that fits. */
  private write(p: Port, r: Rect, s: string, size: number): void {
    if (!s) return;
    p.textFont('Illuria'); p.textSize(size); p.textFace(0);
    const fi = p.fontInfo(), width = r.right - r.left;
    const rows: string[] = [];
    let rest = s;
    while (p.stringWidth(rest) > width) {
      let cut = rest.lastIndexOf(' ');
      while (cut > 0 && p.stringWidth(rest.slice(0, cut)) > width) cut = rest.lastIndexOf(' ', cut - 1);
      if (cut <= 0) break;
      rows.push(rest.slice(0, cut));
      rest = rest.slice(cut + 1);
    }
    rows.push(rest);
    p.rgbForeColor(0x7fff, 0x5204, 0x09fb);
    rows.forEach((row, i) => {
      p.moveTo(Math.trunc((r.left + r.right - p.stringWidth(row)) / 2), r.top + fi.ascent + i * (fi.ascent + fi.descent + fi.leading));
      p.drawString(row);
    });
    p.debugText?.push({ rect: rect(r.left + p.origin.x, r.top + p.origin.y, r.right + p.origin.x, r.bottom + p.origin.y), s });
    p.rgbForeColor(0, 0, 0);
  }

  /** PICT 4200 is a PackBitsRgn with a mask region around the scroll; the exported picture has
   *  white exactly there (and no pure white inside), so white is keyed out. */
  private scroll(p: Port, x: number, y: number): void {
    const pic = p.pictures(4200), saved = p.backColorIndex();
    p.backIndex(p.clut.color2Index([255, 255, 255]));
    p.copyBits(pic, rect(0, 0, pic.width, pic.height), rect(x, y, x + pic.width, y + pic.height), 'transparent', c => p.clut.color2Index(c));
    p.backIndex(saved);
  }

  protected paint(p: Port): void {
    drawMarble(p, this.w, this.h, edges(this.w, this.h, 1008));
    p.clip = rect(0, 0, this.w, this.h);
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    const h = this.heroAt();
    if (h) {
      const fore = p.foreColorIndex();
      p.clip = OVER;
      this.overlay(p, h);
      drawOverviewMarker(p, OVER.left, OVER.top, h.x, h.y, 1);
      p.foreIndex(fore);
      p.clip = rect(0, 0, this.w, this.h);
    }
    if (h) {
      this.scroll(p, 245, 40);
      this.lines().forEach((s, i) => this.write(p, LINES[i]!, s, i === 0 ? 24 : 17));
    } else {
      drawSunkenText(p, TITLE, this.str(4200, 1, 'Quest'), 'Illuria', 36, 1);
      drawSunkenText(p, NONE, this.a.dat[this.none] ?? '', 'Illuria', 17, 1);
    }
    drawDefaultRing(p, insetRect(QUEST_DONE, -4, -4));
    drawT3DButton(p, QUEST_DONE, this.str(3300, 1, 'OK'));
  }
}
