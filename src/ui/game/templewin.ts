// View 4110, the human hero's temple choice (PPC FUN_1004bd0c via command 0x3f9 from FUN_1005447c;
// main.c ShowTempleChoice): PICT 4101 (396x356) is the window; lin1 (48,248) 300x19 the temple's
// name (DAT group 0x14 idx 0, "%s"), lin2 (48,268) "Thou canst be blessed or receive quests.",
// lin3 (115,288) 166x19 "What dost thou wish?"; Bless (51,289) 64x21 (STR# 4110 #1, key b,
// Return) and Quest (281,289) 64x21 (STR# 1000 #6, key q). Bless resolves 'bless' (FUN_1004bcd0:
// FUN_10052900); Quest would give the hero a quest and show it (FUN_1004bc90: FUN_1004b11c(0),
// then command 0x5e3). The human's quest and its Quest report are not built, so Quest is drawn
// and kept disabled (the original enables it with Quests on, no quest held and a hero).
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawSunkenText, drawT3DButton, drawT3DButtonDisabled } from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { formatLine, placeDialog } from './dialogs';

const W = 396, H = 356;
export const TEMPLE_BLESS = rect(51, 289, 51 + 64, 289 + 21);
export const TEMPLE_QUEST = rect(281, 289, 281 + 64, 289 + 21);
const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export type TempleAnswer = 'bless' | 'quest';

export class TempleWindow implements Win {
  readonly name = 'temple';
  readonly layer = 'modal' as const;
  readonly done: Promise<TempleAnswer>;
  readonly content: Rect;
  private settle!: (a: TempleAnswer) => void;
  private settled = false;
  private pressed: TempleAnswer | null = null;
  /** The Quest button's state (see the head: always off until the human's quest is built). */
  readonly questOn = false;

  constructor(private readonly a: Assets, private readonly templeName: string) {
    this.done = new Promise(res => { this.settle = res; });
    const at = placeDialog(W, H);
    this.content = rect(at.x, at.y, at.x + W, at.y + H);
  }

  frame(): Rect { return softShadowFrame(this.content); }

  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }

  draw(p: Port, _active = true): void {
    drawSoftShadow(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    p.clip = rect(0, 0, W, H);
    p.drawPicture(4101, 0, 0);
    // DAT group 0x14: 231 "%s", 232, 233
    drawSunkenText(p, rect(48, 248, 348, 267), formatLine(this.a.dat[231] ?? '%s', this.templeName), 'Illuria', 17, 1);
    drawSunkenText(p, rect(48, 268, 348, 287), this.a.dat[232] ?? '', 'Illuria', 17, 1);
    drawSunkenText(p, rect(115, 288, 281, 307), this.a.dat[233] ?? '', 'Illuria', 17, 1);
    drawT3DButton(p, TEMPLE_BLESS, this.str(4110, 1, 'Bless'));
    const quest = this.str(1000, 6, 'Quest');
    if (this.questOn) drawT3DButton(p, TEMPLE_QUEST, quest);
    else drawT3DButtonDisabled(p, TEMPLE_QUEST, quest);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private finish(a: TempleAnswer): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(a);
  }

  private hit(e: MouseEv): TempleAnswer | null {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    if (inside(TEMPLE_BLESS, x, y)) return 'bless';
    if (this.questOn && inside(TEMPLE_QUEST, x, y)) return 'quest';
    return null;
  }

  mouseDown(e: MouseEv): void { this.pressed = this.hit(e); }
  mouseUp(e: MouseEv): void {
    const b = this.pressed;
    this.pressed = null;
    if (b && !e.cancelled && this.hit(e) === b) this.finish(b);
  }

  /** b / Return / Enter bless; q quests when Quest is on (main.c ShowTempleChoice). */
  key(e: KeyEv): boolean {
    if (this.settled || e.mods.command) return false;
    const k = e.key.toLowerCase();
    if (k === 'b' || k === 'enter' || k === 'return') { this.finish('bless'); return true; }
    if (this.questOn && k === 'q') { this.finish('quest'); return true; }
    return true;
  }
}
