// "A Random World" (View 3010, PPC FUN_100577f0): four TSliders (Water, Hills, Cities, Forest;
// 0..6, and a last stop that rolls the value), the terrain and art set popups and OK / Cancel.
// The slider art is drawn, not the original's.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton, drawT3DPopup, drawEmbossedString, drawT3DCheckBox, CREAM } from '../gfx/controls';
import { drawAltDBox, altDBoxFrame } from '../gfx/chrome';
import type { Assets } from '../data/assets';
import { DEFAULT_CHOICES, type MapChoices } from '../engine/randmap/setup';
import { MBAR_HEIGHT } from './menubar';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';
import { drawMarble, type MarbleEdge } from './game/dialogs';
import { PopupMenu } from './popup';
import { DEFAULT_SETS, SET_NAMES, type Sets } from '../data/sets';

const W = 387, H = 352;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
export const KEYS = ['water', 'hills', 'cities', 'forest'] as const;
const NAMES = [3, 4, 6, 7];                  // STR# 3010: Water, Hills, Cities, Forest
const SET_KEYS = ['terrain', 'army', 'city', 'shield'] as const;
const SET_LABELS = [8, 12, 13, 14];          // STR# 3010: Terrain Type, Army Set, City Set, Shield Set
export const setBox = (i: number): Rect => rect(157, 186 + 23 * i, 340, 205 + 23 * i);
/** The knob travel; 8 stops, the last one "random". */
const X0 = 115, STEP = 28;
export const slider = (i: number): Rect => rect(103, 50 + 32 * i, 331, 82 + 32 * i);
export const knobX = (v: number): number => X0 + STEP * v;
export const RANDOM_OK = rect(292, 307, 364, 336);
export const RANDOM_CANCEL = rect(219, 311, 283, 332);
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export type RandomChoices = MapChoices & { sets: Sets; allies: boolean };
/** The 'ally' check box (View 3010, 180 x 18 at 53,280). */
export const ALLY_BOX = rect(53, 280, 233, 298);

export class RandomWorldScreen implements Win {
  readonly name = 'randomworld';
  readonly layer = 'modal' as const;
  private settle!: (c: RandomChoices | null) => void;
  private settled = false;
  /** The choices on OK, null on Cancel. */
  readonly done: Promise<RandomChoices | null> = new Promise(res => { this.settle = res; });
  readonly origin = { x: Math.trunc((1024 - (W + 2)) / 2), y: MBAR_HEIGHT + Math.trunc((768 - MBAR_HEIGHT - (H + 2)) / 2) };
  choices: MapChoices = { ...DEFAULT_CHOICES };
  sets: Sets = { ...DEFAULT_SETS };
  private dragging: number | null = null;
  allies = false;
  private popup: { menu: PopupMenu; i: number } | null = null;

  constructor(private readonly a: Assets) {}

  frame(): Rect {
    const { x, y } = this.origin;
    return altDBoxFrame(rect(x, y, x + W, y + H));
  }

  private str(i: number, fallback: string): string { return this.a.strings['3010']?.[i - 1] || fallback; }

  draw(p: Port): void {
    const { x: ox, y: oy } = this.origin;
    drawAltDBox(p, rect(ox, oy, ox + W, oy + H));
    p.origin = { x: ox, y: oy };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    drawSunkenText(p, rect(58, 10, 329, 48), this.str(5, 'A Random World'), 'Illuria', 36, 1);
    const g = (v: number) => p.rgbForeColor(v, v, v);
    const label = (s: string, x: number, y: number) => { p.textFont('Chicago'); p.textSize(12); p.textFace(0); drawEmbossedString(p, s, x, y, CREAM); };
    KEYS.forEach((key, i) => {
      const r = slider(i), mid = r.top + 16;
      drawSunkenText(p, rect(40, mid - 9, 103, mid + 10), this.str(NAMES[i]!, key), 'Illuria', 17, -2);
      // the groove, a tick for each stop and the knob
      g(0x4444); p.paintRect(rect(X0 - 6, mid - 2, knobX(7) + 7, mid + 2));
      g(0xbbbb); p.moveTo(X0 - 6, mid + 2); p.lineTo(knobX(7) + 6, mid + 2);
      g(0x4444);
      for (let v = 0; v < 8; v++) { p.moveTo(knobX(v), mid + 7); p.lineTo(knobX(v), mid + 10); }
      label('?', knobX(7) - 3, mid - 5);
      const x = knobX(this.choices[key]);
      g(0); p.paintRect(rect(x - 6, mid - 10, x + 7, mid + 11));
      g(0xcccc); p.paintRect(rect(x - 5, mid - 9, x + 6, mid + 10));
      g(0xffff); p.moveTo(x - 5, mid + 8); p.lineTo(x - 5, mid - 9); p.lineTo(x + 4, mid - 9);
      g(0x7777); p.moveTo(x - 4, mid + 9); p.lineTo(x + 5, mid + 9); p.lineTo(x + 5, mid - 8);
    });
    SET_KEYS.forEach((key, i) => {
      const box = setBox(i);
      drawSunkenText(p, rect(47, box.top, 155, box.top + 18), this.str(SET_LABELS[i]!, key).trim(), 'Illuria', 17, -2);
      drawT3DPopup(p, box.left, box.top, SET_NAMES[key][this.sets[key]]!);
    });
    drawT3DCheckBox(p, ALLY_BOX.left, ALLY_BOX.top, this.allies);
    label(this.str(19, 'Cities can produce allies'), ALLY_BOX.left + 17, ALLY_BOX.top + 11);
    drawT3DButton(p, RANDOM_CANCEL, this.str(2, 'Cancel'));
    drawDefaultRing(p, rect(RANDOM_OK.left - 4, RANDOM_OK.top - 4, RANDOM_OK.right + 4, RANDOM_OK.bottom + 4));
    drawT3DButton(p, RANDOM_OK, this.str(1, 'OK'));
    p.clip = null;
    this.popup?.menu.draw(p);
    p.origin = { x: 0, y: 0 };
  }

  private close(c: RandomChoices | null): void {
    if (!this.settled) { this.settled = true; this.settle(c); }
  }

  private slide(i: number, x: number): void {
    this.choices = { ...this.choices, [KEYS[i]!]: Math.min(7, Math.max(0, Math.round((x - X0) / STEP))) };
  }

  mouseDown(e: MouseEv): void {
    const x = e.x - this.origin.x, y = e.y - this.origin.y;
    const i = KEYS.findIndex((_, k) => inside(slider(k), x, y));
    if (this.popup) { this.popup.menu.move(x, y); return; }
    if (i >= 0) { this.dragging = i; this.slide(i, x); return; }
    const k = SET_KEYS.findIndex((_, n) => inside(setBox(n), x, y));
    if (k >= 0) {
      const key = SET_KEYS[k]!;
      this.popup = { menu: new PopupMenu([...SET_NAMES[key]], this.sets[key], setBox(k)), i: k };
      return;
    }
    if (inside(ALLY_BOX, x, y)) this.allies = !this.allies;
    else if (inside(RANDOM_OK, x, y)) this.close({ ...this.choices, sets: this.sets, allies: this.allies });
    else if (inside(RANDOM_CANCEL, x, y)) this.close(null);
  }

  mouseMove(e: MouseEv): void {
    this.popup?.menu.move(e.x - this.origin.x, e.y - this.origin.y);
    if (this.dragging !== null) this.slide(this.dragging, e.x - this.origin.x);
  }

  mouseUp(e: MouseEv): void {
    this.dragging = null;
    if (!this.popup) return;
    const r = this.popup.menu.release(e.x - this.origin.x, e.y - this.origin.y);
    if (r === 'stay') return;
    if (r !== 'close') this.sets = { ...this.sets, [SET_KEYS[this.popup.i]!]: r };
    this.popup = null;
  }

  key(e: KeyEv): boolean {
    if (this.popup && e.key === 'Escape') { this.popup = null; return true; }
    if (e.key === 'Enter' || e.key === 'Return') this.close({ ...this.choices, sets: this.sets, allies: this.allies });
    else if (e.key === 'Escape') this.close(null);
    else return false;
    return true;
  }
}
