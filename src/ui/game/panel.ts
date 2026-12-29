// The frame the Reports, History, Diplomacy and Offer of Peace windows share: a soft-shadowed
// marble window at its View's size, content coordinates, and buttons that act on a release
// inside the pressed one.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawSunkenText, drawT3DButton } from '../../gfx/controls';
import { kTabPressedArt } from '../../gfx/art';
import type { Assets } from '../../data/assets';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { drawMarble, placeDialog, type MarbleEdge } from './dialogs';
import { drawT3DIconButton } from './controlwin';

export const inside = (r: Rect, x: number, y: number): boolean => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
export const box = (h: number, v: number, w: number, ht: number): Rect => rect(h, v, h + w, v + ht);

/** The four border strips; `right` is the right edge's PICT (1008 for 352 high, 1007 for 378). */
export const borders = (w: number, h: number, right = 1008): MarbleEdge[] =>
  [[1004, 0, 0, w, 7], [1005, 0, 7, 7, h - 7], [1006, 0, h - 7, w, h], [right, w - 7, 0, w, h]];

/** A T3DIconButton held on: the bevel of the measured pressed tab (kTabPressedArt) with the icon
 *  darkened the way that art darkens it. Only the city window's four tabs were lifted from the
 *  original; other sizes and icons reuse that look. */
export function drawPressedIconButton(p: Port, r: Rect, icon: number | null): void {
  const art = kTabPressedArt[0]!, w = r.right - r.left, h = r.bottom - r.top;
  const map = (i: number, n: number) => (i < 5 ? i : i >= n - 5 ? 40 - (n - i) : 20);
  const face = art[6]![6]!;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ax = map(x, w), ay = map(y, h);
    const v = ax === 20 && ay === 20 ? face : art[ay]![ax]!;
    if (v >= 0) p.setCPixel(r.left + x, r.top + y, v);
  }
  if (icon === null) return;
  const ic = p.cicons(icon);
  const left = r.left + Math.trunc((w - ic.width) / 2) + 1, top = r.top + Math.trunc((h - ic.height) / 2) + 1;
  for (let y = 0; y < ic.height; y++) for (let x = 0; x < ic.width; x++) {
    const o = (y * ic.width + x) * 4;
    if (ic.rgba[o + 3] === 0) continue;
    p.setCPixel(left + x, top + y, p.clut.color2Index([ic.rgba[o]! >> 1, ic.rgba[o + 1]! >> 1, ic.rgba[o + 2]! >> 1]));
  }
}

export function iconButton(p: Port, r: Rect, icon: number, on: boolean, enabled = true): void {
  if (on) drawPressedIconButton(p, r, icon);
  else drawT3DIconButton(p, r, icon, enabled);
}

/** `lines` of sunken text, centred in a rect each. */
export function sunken(p: Port, r: Rect, s: string, size = 17, just = 1): void {
  drawSunkenText(p, r, s, 'Illuria', size, just);
}

export abstract class Panel implements Win {
  abstract readonly name: string;
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  content: Rect;
  private settle!: () => void;
  private settled = false;
  private pressed: string | null = null;
  /** Something changed: redraw (the flow sets the controller's onChange). */
  onChange: () => void = () => {};

  constructor(protected readonly a: Assets, protected readonly w: number, protected readonly h: number) {
    this.closed = new Promise(res => { this.settle = res; });
    const at = placeDialog(w, h);
    this.content = rect(at.x, at.y, at.x + w, at.y + h);
  }

  protected finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.settle();
  }

  protected str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index] ?? fallback;
  }

  protected edges(): MarbleEdge[] { return borders(this.w, this.h); }
  protected abstract paint(p: Port): void;
  /** The pressable areas, in content coordinates. */
  protected abstract buttons(): Record<string, Rect>;
  protected abstract press(id: string): void;
  /** A key to the button it presses, or null. */
  protected keyFor(e: KeyEv): string | null { return e.key === 'Enter' || e.key === 'Escape' ? 'done' : null; }

  protected button(p: Port, r: Rect, label: string, isDefault = false): void {
    if (isDefault) drawDefaultRing(p, rect(r.left - 4, r.top - 4, r.right + 4, r.bottom + 4));
    drawT3DButton(p, r, label);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    drawMarble(p, this.w, this.h, this.edges());
    this.paint(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  protected at(e: MouseEv): { x: number; y: number } { return { x: e.x - this.content.left, y: e.y - this.content.top }; }
  private hit(e: MouseEv): string | null {
    const { x, y } = this.at(e);
    return Object.entries(this.buttons()).find(([, r]) => inside(r, x, y))?.[0] ?? null;
  }

  mouseDown(e: MouseEv): void { this.pressed = this.hit(e); }
  mouseUp(e: MouseEv): void {
    const b = this.pressed;
    this.pressed = null;
    if (b && !e.cancelled && this.hit(e) === b) this.act(b);
  }
  private act(id: string): void { this.press(id); this.onChange(); }

  key(e: KeyEv): boolean {
    if (e.mods.command) return false;
    const id = this.keyFor(e);
    if (id && this.buttons()[id]) { this.act(id); return true; }
    return false;
  }
}
