// View 3810 (FUN_100466d4). A click or a key resolves. It sends no command.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText, drawT3DFrame } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { World } from '../../data/world';
import type { GameEvent } from '../../engine/commands';
import { priceHalf } from '../../engine/victory';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, formatLine, placeDialog, type MarbleEdge } from './dialogs';
import { drawProdView } from './prodview';

const W = 302, H = 314;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1013, W - 7, 0, W, H],
];

export class PillageWindow implements Win {
  readonly name = 'pillage';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  private settle!: () => void;
  private settled = false;

  constructor(
    private readonly a: Assets,
    private readonly world: World,
    private readonly report: Extract<GameEvent, { type: 'pillageReport' }>,
    private readonly cityName: string,
    private readonly owner: number,
  ) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    const r = this.report;
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    const title = this.a.dat[r.sack ? 378 : 377] ?? '';
    drawSunkenText(p, rect(7, 11, 7 + 288, 11 + 39), title, 'Illuria', 36, 1);
    const lost = r.types.length, kept = r.kept;
    const lines = [
      formatLine(this.a.dat[r.sack ? 382 : 381] ?? '', this.cityName),
      formatLine(this.a.dat[383] ?? '', undefined, r.gold),
      formatLine(this.a.dat[lost === 1 ? 384 : 385] ?? '', undefined, lost),
      formatLine(this.a.dat[kept === 1 ? 386 : 387] ?? '', undefined, kept),
    ];
    [62, 82, 112, 132].forEach((y, i) => {
      drawSunkenText(p, rect(7, y, 7 + 288, y + 19), lines[i]!, 'Illuria', 17, 1);
    });
    // The list view (15, 167) 271x130 wears a T3DFrame (dark top/left, light bottom/right,
    // black ring inside). battle_pillage.png; the plan's 1px black rect is the inner ring only.
    drawT3DFrame(p, rect(15, 167, 15 + 271, 167 + 130));
    const listL = 15, listT = 167;
    for (let k = 0; k < 3; k++) {
      const t = r.types[k] ?? -1;
      // View 3810 arm/typ/gol are inside the list (15, 167): +24,+30 and +64/+183,+36.
      // (The plan's +31/+37 is one pixel low against battle_pillage.png.)
      drawProdView(p, this.a, listL + 24, listT + 30 + 30 * k, this.owner, t, this.world.units.length);
      if (t >= 0) {
        const name = this.world.units[t]?.name ?? '';
        const ty = listT + 36 + 30 * k;
        drawSunkenText(p, rect(listL + 64, ty, listL + 179, ty + 19), name, 'Illuria', 17, -2);
        drawSunkenText(p, rect(listL + 183, ty, listL + 263, ty + 19), `${priceHalf(this.world, t)} gp`, 'Illuria', 17, -2);
      }
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.settle();
  }

  mouseDown(_e: MouseEv): void { this.finish(); }
  key(_e: KeyEv): boolean { this.finish(); return true; }
}
