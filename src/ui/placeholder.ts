// Milestone 1 ends here: a plain window saying the game would start, with the chosen
// scenario and the Game Setup summary. Not a screen of the original.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import type { Assets } from '../data/assets';
import { setupRating, type SetupState } from '../engine/setup';
import { MBAR_HEIGHT } from './menubar';
import type { Win } from './wm';

const W = 360, H = 200;

export class PlaceholderScreen implements Win {
  readonly name = 'placeholder';
  readonly layer = 'modal' as const;
  readonly origin = { x: Math.trunc((1024 - W) / 2), y: MBAR_HEIGHT + Math.trunc((768 - MBAR_HEIGHT - H) / 2) };
  constructor(private readonly a: Assets, readonly setup: SetupState | null) {}

  lines(): string[] {
    const st = this.setup;
    if (!st) return ['Game starts here', '', 'Random map'];
    const sc = this.a.scenarios[st.scenario];
    const human = st.sides[st.selectedSide];
    const level = { knight: 'Knight', lord: 'Lord', warlord: 'Warlord' }[st.computerLevel];
    return ['Game starts here', '', `Scenario: ${sc?.name ?? '?'}`, `Side: ${human?.name ?? '?'}`,
      `Computer level: ${level}${st.greatest ? ' (I am the Greatest)' : ''}`,
      `Options: ${st.preset[0]!.toUpperCase()}${st.preset.slice(1)}`, `Difficulty Rating ${setupRating(st)}%`];
  }

  /** The window and its 1-px frame. */
  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return rect(ox - 1, oy - 1, ox + W + 1, oy + H + 1);
  }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin;
    p.origin = { x: 0, y: 0 }; p.clip = null;
    p.rgbForeColor(0, 0, 0); p.penSize(1, 1);
    p.frameRect(rect(ox - 1, oy - 1, ox + W + 1, oy + H + 1));
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, W, H);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(rect(0, 0, W, H));
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    p.rgbForeColor(0, 0, 0);
    this.lines().forEach((s, i) => {
      p.textFace(i === 0 ? 1 : 0);
      p.moveTo(Math.trunc((W - p.stringWidth(s)) / 2), 30 + i * 20);
      p.drawString(s);
    });
    p.textFace(0);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }
  /** Milestone 1's end: takes no keys (so none is marked handled). */
  key(): boolean { return false; }
}
