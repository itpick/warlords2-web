// History > Triumphs (View 3510): pick a side; what the current side has killed of it (or lost,
// for itself) by kind.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import type { GameController } from './controller';
import { triumphCount } from '../../engine/triumphs';
import { drawProdView } from './prodview';
import { formatLine } from './dialogs';
import { Panel, box, drawPressedIconButton, sunken } from './panel';
import { drawT3DBevel } from '../../gfx/controls';

const SIDE = (i: number): Rect => box(64 + 49 * i, 69, 47, 44);
const DONE = box(431, 306, 72, 29);
const ROW_TYPES = [4, 25, 28, 5, 29];          // army, unnatural, hero, navy, standard

export class TriumphsWindow extends Panel {
  readonly name = 'triumphs';
  side: number;

  constructor(private readonly ctl: GameController) {
    super(ctl.a, 520, 352);
    this.side = ctl.state.current;
  }

  protected buttons(): Record<string, Rect> {
    const out: Record<string, Rect> = { done: DONE };
    this.ctl.state.players.forEach((pl, i) => { if (!pl.off) out[`sid${i}`] = SIDE(i); });
    return out;
  }

  protected press(id: string): void {
    if (id === 'done') this.finish();
    else this.side = Number(id.slice(3));
  }

  protected paint(p: Port): void {
    const s = this.ctl.state, me = s.current;
    sunken(p, box(20, 20, 480, 40), this.a.dat[413] ?? 'Triumphs', 36);
    for (let i = 0; i < 8; i++) {
      const r = SIDE(i);
      if (i === this.side) drawPressedIconButton(p, r, null); else drawT3DBevel(p, r);
      // the side's 40x40 plate (PICT 30024), inside the button
      p.copyBits(p.pictures(30024), rect(i * 40 + 4, 4, i * 40 + 36, 36), rect(r.left + 7, r.top + 6, r.left + 39, r.top + 38),
        'copy', c => p.clut.color2Index(c));
    }
    ROW_TYPES.forEach((type, cat) => {
      drawProdView(p, this.a, 43, 128 + 35 * cat, this.side, type, 30);        // type 29: the Standard's picture
      const n = triumphCount(s, me, this.side, cat);
      if (n < 1) return;
      const dat = (this.side === me ? 414 : 424) + 2 * cat + (n === 1 ? 0 : 1);
      sunken(p, box(84, 135 + 35 * cat, 416, 19), formatLine(this.a.dat[dat] ?? '', undefined, n), 17, 0);
    });
    this.button(p, DONE, this.str(1000, 4, 'Done'), true);
  }
}
