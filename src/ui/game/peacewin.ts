// The computer sides' Offer of Peace (View 4500, PPC FUN_10040da4), its refusal page, and the
// Congratulations screen of a won game (View 4510, FUN_10096e90).
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import type { Assets } from '../../data/assets';
import type { KeyEv, MouseEv } from '../events';
import { Panel, borders, box, sunken } from './panel';

const W = 382, H = 378;
const REJECT = box(198, 350, 64, 20), ACCEPT = box(275, 349, 64, 21);
const art = (p: Port, id: number, x: number, y: number) => p.drawPicture(id, x, y);

export class PeaceWindow extends Panel {
  readonly name = 'peace';
  accepted = false;
  /** The offer, then the refusal page. */
  page: 'offer' | 'refused' = 'offer';

  constructor(a: Assets, private readonly onRefuse: () => void = () => {}) { super(a, W, H); }

  protected override edges() { return borders(W, H, 1007); }
  protected buttons(): Record<string, Rect> {
    return this.page === 'offer' ? { reject: REJECT, accept: ACCEPT } : { done: rect(0, 0, W, H) };
  }
  protected press(id: string): void {
    if (id === 'accept') { this.accepted = true; this.finish(); }
    else if (id === 'reject') { this.page = 'refused'; this.onRefuse(); }
    else this.finish();
  }
  protected override keyFor(e: KeyEv): string | null {
    if (this.page === 'refused') return 'done';
    const k = e.key.toLowerCase();
    return k === 'a' ? 'accept' : k === 'r' ? 'reject' : null;
  }

  protected paint(p: Port): void {
    const s = (i: number) => this.str(4500, i, '');
    if (this.page === 'offer') {
      art(p, 4500, 12, 32);
      sunken(p, box(7, 12, 368, 40), s(2), 36);
      sunken(p, box(7, 333, 368, 19), s(0));
      sunken(p, box(14, 353, 200, 19), s(1), 17, 0);
      this.button(p, REJECT, this.str(1000, 6, 'Reject'));
      this.button(p, ACCEPT, s(6));
    } else {
      art(p, 4502, 19, 9);
      sunken(p, box(7, 12, 368, 40), s(5), 36);
      sunken(p, box(7, 332, 368, 19), s(3));
      sunken(p, box(7, 351, 368, 19), s(4));
    }
  }
}

export class ConquestWindow extends Panel {
  readonly name = 'conquest';
  constructor(a: Assets) { super(a, W, H); }
  protected override edges() { return borders(W, H, 1007); }
  protected buttons(): Record<string, Rect> { return { done: rect(0, 0, W, H) }; }
  protected press(): void { this.finish(); }
  protected override keyFor(_e: KeyEv): string | null { return 'done'; }
  override mouseUp(e: MouseEv): void { if (!e.cancelled) this.finish(); }
  protected paint(p: Port): void {
    art(p, 4501, 10, 47);
    sunken(p, box(7, 9, 368, 40), this.str(4510, 0, 'Congratulations'), 36);
    sunken(p, box(8, 351, 368, 19), this.str(4510, 1, 'You have conquered the world!'));
  }
}
