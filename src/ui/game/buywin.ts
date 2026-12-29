// View 3310 "Build Production" (main.c ShowBuildProduction, PPC FUN_10049930 / 10049048 /
// 10049aec): every army type with its price; click one to buy it into the chosen slot.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton } from '../../gfx/controls';
import { drawArmySprite } from '../../gfx/sprites';
import { drawAltDBox, altDBoxFrame } from '../../gfx/chrome';
import type { Assets } from '../../data/assets';
import { S } from '../../data/units';
import { buyableTypes, canBuy } from '../../engine/production';
import { MBAR_HEIGHT } from '../menubar';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, type MarbleEdge } from './dialogs';
import { drawProdView } from './prodview';
import type { GameController } from './controller';

const W = 494, H = 352;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
const DONE_RING = rect(402, 303, 482, 340);
const DONE = rect(406, 307, 478, 336);
const item = (k: number) => rect(30 + 120 * (k % 4), 95 + 31 * Math.trunc(k / 4), 62 + 120 * (k % 4), 125 + 31 * Math.trunc(k / 4));
const slotRect = (k: number) => rect(31 + 40 * k, 290, 63 + 40 * k, 320);
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export class BuyWindow implements Win {
  readonly name = 'buy';
  readonly layer = 'modal' as const;
  private settle!: () => void;
  private settled = false;
  readonly done: Promise<void> = new Promise(res => { this.settle = res; });
  readonly origin = { x: Math.trunc((1024 - (W + 6)) / 2) + 3, y: MBAR_HEIGHT + Math.trunc((768 - MBAR_HEIGHT - (H + 6) + 1) / 3) + 3 };
  /** The slot a purchase goes into. */
  slot = 0;
  readonly types: number[];

  constructor(private readonly a: Assets, private readonly ctl: GameController, private readonly city: number) {
    this.types = buyableTypes(ctl.w);
    // the first free slot after a filled one (slot 3 down), else 0
    const slots = ctl.state.cities[city]!.slots;
    for (let k = 3; k >= 1; k--) if (slots[k]! < 0 && slots[k - 1]! >= 0) { this.slot = k; break; }
  }

  frame(): Rect {
    const { x, y } = this.origin;
    return altDBoxFrame(rect(x, y, x + W, y + H));
  }

  private dat(i: number, fallback: string): string { return this.a.dat[i] || fallback; }

  draw(p: Port): void {
    const { x: ox, y: oy } = this.origin;
    const s = this.ctl.state, c = s.cities[this.city]!, w = this.ctl.w, owner = s.current;
    drawAltDBox(p, rect(ox, oy, ox + W, oy + H));
    p.origin = { x: ox, y: oy };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);

    // the side's two big shields (PICT 30011, keyed on its last pixel)
    const sheet = this.a.pict(30011), last = sheet.rgba.length - 4, saved = p.backColorIndex();
    p.foreIndex(0xff);
    p.backIndex(p.clut.color2Index([sheet.rgba[last]!, sheet.rgba[last + 1]!, sheet.rgba[last + 2]!]));
    for (const x of [19, 443]) p.copyBits(sheet, rect(owner * 32, 0, owner * 32 + 32, 36), rect(x, 17, x + 32, 53), 'transparent', col => p.clut.color2Index(col));
    p.backIndex(saved);
    drawSunkenText(p, rect(57, 15, 437, 55), this.dat(583, 'Build Production'), 'Illuria', 36, 1);
    const line = this.dat(584, 'The %s city of %s').replace('%s', s.players[owner]!.name).replace('%s', c.name);
    drawSunkenText(p, rect(7, 58, 487, 77), line, 'Illuria', 17, 1);

    this.types.forEach((t, k) => {
      const r = item(k);
      if (canBuy(s, w, this.city, t)) drawProdView(p, this.a, r.left, r.top, owner, t, w.units.length);
      else {
        drawProdView(p, this.a, r.left, r.top, owner, -1, w.units.length);
        drawArmySprite(p, this.a, owner, t, r.left, r.top, true);
      }
      drawSunkenText(p, rect(r.left + 33, r.top + 6, r.left + 83, r.top + 25), `${w.units[t]!.stats[S.PRICE]} gp`, 'Illuria', 17, -2);
    });

    drawSunkenText(p, rect(30, 268, 180, 287), this.dat(586, 'Currently Producing'), 'Illuria', 17, -2);
    for (let k = 0; k < 4; k++) {
      const r = slotRect(k), t = c.slots[k]!;
      drawProdView(p, this.a, r.left, r.top, owner, t >= 0 && t < w.units.length ? t : -1, w.units.length);
      if (k === this.slot) {                       // the chosen slot
        p.rgbForeColor(0xbbbb, 0xbbbb, 0xffff);
        if (t < 0) p.paintRect(rect(r.left + 10, r.top + 9, r.left + 21, r.top + 20));
        else p.frameRect(rect(r.left - 2, r.top - 2, r.left + 33, r.top + 32));
      }
    }
    drawSunkenText(p, rect(211, 285, 361, 304), this.dat(585, 'Thou hast %d gold').replace('%d', String(s.players[owner]!.gold)), 'Illuria', 17, -2);
    drawDefaultRing(p, DONE_RING);
    drawT3DButton(p, DONE, this.a.strings['1000']?.[4] || 'Done');
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.ctl.send({ type: 'doneBuying', city: this.city });
    this.settle();
  }

  mouseDown(e: MouseEv): void {
    if (this.settled) return;
    const x = e.x - this.origin.x, y = e.y - this.origin.y;
    if (inside(DONE_RING, x, y)) { this.finish(); return; }
    for (let k = 0; k < 4; k++) if (inside(slotRect(k), x, y)) this.slot = k;
    const k = this.types.findIndex((_, i) => inside(item(i), x, y));
    if (k >= 0 && canBuy(this.ctl.state, this.ctl.w, this.city, this.types[k]!)) {
      this.ctl.send({ type: 'buySlot', city: this.city, slot: this.slot, unitType: this.types[k]! });
      if (this.slot < 3 && this.ctl.state.cities[this.city]!.slots[this.slot + 1]! < 0) this.slot++;
    }
    this.ctl.onChange();
  }

  key(e: KeyEv): boolean {
    if (e.key !== 'Enter' && e.key !== 'Return' && e.key !== 'Escape') return false;
    this.finish();
    return true;
  }
}
