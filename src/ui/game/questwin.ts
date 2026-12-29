// Reports > Quest (View 4200, PPC FUN_1004d0d0): the current side's quest on the scroll, with its
// hero marked on the overview; else one of the four "no quest" lines.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawKeyed } from '../../gfx/sprites';
import type { GameController } from './controller';
import type { GameState } from '../../engine/state';
import { HERO } from '../../data/units';
import { questRec } from '../../engine/quests';
import { drawOverview, drawOverviewMarker } from './overview';
import { formatLine } from './dialogs';
import { Panel, box, sunken } from './panel';

const DONE = box(420, 307, 72, 29);
const DIRS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];

/** PPC 0x1002c970: the compass direction from (x1,y1) to (x2,y2), 0 north clockwise. */
export function compass(x1: number, y1: number, x2: number, y2: number): number {
  if (x1 === x2) return y1 < y2 ? 4 : 0;
  if (y1 === y2) return x1 < x2 ? 2 : 6;
  if (x1 > x2) return y1 > y2 ? 7 : 5;
  return y1 > y2 ? 1 : 3;
}

/** The lines str1..str7 of the current side's quest (index 0 = str1), or null with none held. */
export function questLines(s: GameState, dat: readonly string[], unitName: (t: number) => string): string[] | null {
  const q = questRec(s, s.current);
  const hero = s.armies[q.hero];
  if (!q.active || !hero || hero.x < 0 || !hero.types.includes(HERO)) return null;
  const d = (i: number) => dat[i] ?? '';
  const num = (i: number, n: number) => formatLine(d(i), undefined, n);
  const to = (x: number, y: number) => DIRS[compass(hero.x, hero.y, x, y)]!;
  const out = [`${hero.name}'s Quest`, '', '', '', '', '', ''];
  const set = (...v: [number, string][]) => { for (const [i, t] of v) out[i - 1] = t; };
  switch (q.type) {
    case 0: {
      const t = s.armies[q.target];
      set([2, d(238)], [3, d(239)], [4, formatLine(d(240), s.players[t?.owner ?? -1]?.name ?? '')], [5, d(241)],
        [6, t ? to(t.x, t.y) : '']);
      break;
    }
    case 1: {
      const it = s.items[q.target];
      const carrier = it && it.carrier >= 0 ? s.armies[it.carrier] : undefined;
      const at = carrier ?? it;
      set([2, d(242)], [3, d(243)], [4, it?.name ?? ''], [6, d(244)], [7, at ? to(at.x, at.y) : '']);
      break;
    }
    case 2: set([2, d(245)], [3, d(246)], [4, d(247)], [5, unitName(q.target)]); break;
    case 3:
      set([2, d(248)], [3, num(249, q.need)], [4, s.players[q.target]?.name ?? ''], [6, d(250)], [7, num(251, q.have)]);
      break;
    case 4: case 5: {
      const c = s.cities[q.target], base = q.type === 4 ? 252 : 258;
      const name = formatLine(d(base + 1), c?.name ?? '');
      const dir = c ? to(c.x, c.y) : '';
      if (q.type === 4) set([2, d(252)], [3, name], [4, d(255)], [5, d(256)], [6, d(257)], [7, dir]);
      else set([2, d(258)], [3, name], [4, d(261)], [5, d(262)], [6, d(263)], [7, dir]);
      break;
    }
    case 6:
      set([2, d(264)], [3, num(265, q.need)], [4, d(266)], [5, d(267)], [6, d(268)], [7, num(269, q.have)]);
      break;
  }
  return out;
}

/** The str views of View 4200. */
const STR: Rect[] = [box(279, 63, 206, 48), box(272, 118, 215, 20), box(271, 138, 215, 20), box(269, 158, 216, 20),
  box(269, 178, 217, 20), box(269, 198, 217, 20), box(269, 217, 216, 20)];

export class QuestWindow extends Panel {
  readonly name = 'quest';
  private readonly none: number;

  constructor(private readonly ctl: GameController) {
    super(ctl.a, 508, 352);
    this.none = 234 + Math.floor(Math.random() * 4);     // FUN_1005f678(0x15, -1): one of DAT 234..237
  }

  protected buttons(): Record<string, Rect> { return { done: DONE }; }
  protected press(): void { this.finish(); }

  protected paint(p: Port): void {
    const s = this.ctl.state;
    const lines = questLines(s, this.a.dat, t => this.ctl.w.units[t]?.name ?? '');
    drawOverview(p, this.ctl, 20, 20, 'dialog');
    if (!lines) sunken(p, box(245, 111, 256, 19), this.a.dat[this.none] ?? '');
    else {
      drawKeyed(p, 4200, rect(0, 0, 256, 251), rect(245, 40, 501, 291));
      // over the scroll's top edge
      sunken(p, box(244, 20, 256, 39), this.str(4200, 0, 'Quest'), 36);
      lines.forEach((t, i) => { if (t) sunken(p, STR[i]!, t); });
      const hero = s.armies[questRec(s, s.current).hero]!;
      drawOverviewMarker(p, 20, 20, hero.x, hero.y, 1);
    }
    this.button(p, DONE, this.str(1000, 4, 'Done'), true);
  }
}
