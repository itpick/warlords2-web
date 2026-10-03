// Game Setup (View 3024, "Easy game setup"), transliterated from the C remake's
// RunEasyGameSetup ($DEC/src/main.c:7490-7671), which matches the original on 1024x768.
import type { Port } from '../gfx/port';
import { rect, insetRect, type Rect } from '../gfx/bitmap';
import {
  drawT3DButton, drawT3DCluster, drawT3DRadio, drawT3DCheckBox, drawT3DPopup, drawSunkenText,
  drawEmbossedString, drawDefaultRing, CREAM,
} from '../gfx/controls';
import type { Assets } from '../data/assets';
import { setupRating, syncSetupLevels, type ComputerLevel, type SetupState } from '../engine/setup';
import { MBAR_HEIGHT } from './menubar';
import { Done, type ScreenResult } from './screen';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';

const SCREEN_W = 1024, SCREEN_H = 768;
/** main.c:7488 */
const EASY_W = 353, EASY_H = 286;
const MAX_FACTIONS = 8;
/** main.c:7500 STR# 3020: Knight, Lord, Warlord */
const COMP_STR = [13, 14, 5];
const COMP_FALLBACK = ['Knight', 'Lord', 'Warlord'];
const LEVELS: ComputerLevel[] = ['knight', 'lord', 'warlord'];
/** main.c:7517 CMNU 70 items, plus the "Custom" item SyncPresetMenu appends (main.c:6983). */
const PRESET_ITEMS = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', custom: 'Custom' };
/** main.c:3821 sMasterSpriteBgColor: PICT 30010's background, transparent for the shields. */
const SPRITE_BG = 0xefef;

/** View 3024 rects (main.c:7519-7524). */
const POP_R = rect(179 + 16, 132 + 20, 179 + 16 + 132, 132 + 20 + 19);
const EDIT_R = rect(179 + 16, 132 + 49, 179 + 16 + 132, 132 + 49 + 21);
const MORE_R = rect(13, 252, 13 + 132, 252 + 21);
const GO_R = rect(204, 248, 204 + 140, 248 + 29);
const GO_BTN = insetRect(GO_R, 4, 4);

export class SetupScreen implements Win {
  readonly name = 'setup';
  readonly layer = 'modal' as const;
  private readonly finish = new Done();
  readonly done: Promise<ScreenResult> = this.finish.promise;
  /** Window content origin on screen: main.c:7507 (334,250) on 1024x768. */
  readonly origin: { x: number; y: number };
  /** Keys count only once the window is up (main.c:7526 ShowWindow + FlushEvents). */
  private shown = false;

  constructor(private readonly a: Assets, readonly state: SetupState) {
    this.origin = {
      x: Math.trunc((SCREEN_W - (EASY_W + 2)) / 2),
      y: MBAR_HEIGHT + Math.trunc((SCREEN_H - MBAR_HEIGHT - (EASY_H + 2)) / 2),
    };
  }

  private sideCount(): number { return Math.min(this.state.sides.length, MAX_FACTIONS); }
  /** main.c:7697 SetupSlotUnused */
  private unused(i: number): boolean { return !this.state.sides[i]?.used; }

  /** The content, its 1-px frame and the 2-px shadow (right and bottom). */
  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return rect(ox - 1, oy - 1, ox + EASY_W + 3, oy + EASY_H + 3);
  }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin, st = this.state;
    // altDBoxProc: a 1-px black frame outside the content and a 2-px shadow right and below,
    // starting 2px in from the frame's far corners (measured on setup_full.png).
    p.origin = { x: 0, y: 0 }; p.clip = null;
    p.rgbForeColor(0, 0, 0); p.penSize(1, 1);
    p.frameRect(rect(ox - 1, oy - 1, ox + EASY_W + 1, oy + EASY_H + 1));
    p.paintRect(rect(ox + EASY_W + 1, oy + 1, ox + EASY_W + 3, oy + EASY_H + 3));
    p.paintRect(rect(ox + 1, oy + EASY_H + 1, ox + EASY_W + 3, oy + EASY_H + 3));
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, EASY_W, EASY_H);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);

    // main.c:7536 TPlainPicture: PICT 1001 marble at the origin
    p.drawPicture(1001, 0, 0);
    // main.c:7543
    drawSunkenText(p, rect(0, 8, EASY_W, 48), this.str(3010, 20, 'Game setup'), 'Illuria', 36, 1);

    drawT3DCluster(p, rect(9, 48, 9 + 162, 48 + 166), this.str(3020, 11, 'Side to play'));
    drawT3DCluster(p, rect(179, 48, 179 + 162, 48 + 81), this.str(3020, 12, 'Computer Level'));
    drawT3DCluster(p, rect(179, 132, 179 + 162, 132 + 108), this.str(3020, 4, 'Options'));

    // main.c:7553-7573 the sides
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    for (let i = 0; i < this.sideCount(); i++) {
      const rowTop = 48 + 20 + 17 * i;
      if (this.unused(i)) {
        // a "Not used" side: no shield, a dimmed radio and the dim label, not selectable
        const sh = rect(9 + 22 + 2, rowTop + 2, 9 + 22 + 14, rowTop + 14);
        p.rgbForeColor(0xdddd, 0xdddd, 0xdddd); p.paintOval(sh);
        p.rgbForeColor(0x8888, 0x8888, 0x8888); p.frameOval(sh);
        this.drawDimLabel(p, 'Not used', 9 + 22 + 17, rowTop + 11);   // main.c:7867 DrawDimLabel
        continue;
      }
      this.drawSmallShield(p, i, rect(9 + 11, 48 + 21 + 17 * i, 9 + 11 + 11, 48 + 21 + 17 * i + 14));
      drawT3DRadio(p, 9 + 22, rowTop, i === st.selectedSide);
      drawEmbossedString(p, st.sides[i]!.name, 9 + 22 + 17, rowTop + 11, CREAM);
    }
    // main.c:7575 Computer Level
    for (let i = 0; i < 3; i++) {
      drawT3DRadio(p, 179 + 14, 48 + 20 + 17 * i, LEVELS[i] === st.computerLevel);
      drawEmbossedString(p, this.str(3020, COMP_STR[i]!, COMP_FALLBACK[i]!), 179 + 14 + 17, 48 + 20 + 17 * i + 11, CREAM);
    }
    // main.c:7583 'grea'
    drawT3DCheckBox(p, 179 + 14, 132 + 80, st.greatest);
    drawEmbossedString(p, this.str(3020, 2, 'I am the Greatest'), 179 + 14 + 17, 132 + 80 + 11, CREAM);
    // main.c:7591 'diff'
    drawSunkenText(p, rect(10, 220, 10 + 162, 220 + 19), `Difficulty Rating ${setupRating(st)}%`, 'Illuria', 17, 1);

    drawT3DButton(p, EDIT_R, this.str(3010, 9, 'Edit Options…'));
    drawT3DButton(p, MORE_R, this.str(3010, 21, 'More Choices'));
    drawDefaultRing(p, GO_R);
    drawT3DButton(p, GO_BTN, this.str(3010, 11, 'Begin Game'));
    // main.c:7606 the popup shows the matching preset, or "Custom"
    drawT3DPopup(p, POP_R.left, POP_R.top, PRESET_ITEMS[st.preset]);

    p.origin = { x: 0, y: 0 }; p.clip = null;
    this.shown = true;
  }

  /** main.c:4676 DrawSmallShieldIcon: the default armies' 11x14 shield from PICT 30010
   *  (columns x=112/128 for sides 0-3/4-7, rows from y=94 every 14px), transparent on 0xEFEF. */
  private drawSmallShield(p: Port, side: number, d: Rect) {
    const col = Math.trunc(side / 4), row = side % 4;
    const sx = 112 + col * 16, sy = 94 + row * 14;
    p.rgbBackColor(SPRITE_BG, SPRITE_BG, SPRITE_BG);
    p.copyBits(this.a.pict(30010), rect(sx, sy, sx + 11, sy + 14), d, 'transparent');
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
  }

  /** main.c:7867 DrawDimLabel: 0xAAAA text one pixel down and right. */
  private drawDimLabel(p: Port, s: string, x: number, baseline: number) {
    p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
    p.moveTo(x + 1, baseline + 1);
    p.drawString(s);
  }

  /** main.c:7611-7659 */
  mouseDown(e: MouseEv): void {
    if (this.finish.finished) return;
    const st = this.state;
    const lx = e.x - this.origin.x, ly = e.y - this.origin.y;
    if (lx < 0 || ly < 0 || lx >= EASY_W || ly >= EASY_H) return;   // FindWindow: inContent only
    const inR = (r: Rect) => lx >= r.left && lx < r.right && ly >= r.top && ly < r.bottom;
    // T3DRadio views: the whole 16-tall row is the hit area
    for (let i = 0; i < this.sideCount(); i++) {
      if (inR(rect(9 + 22, 48 + 20 + 17 * i, 9 + 22 + 135, 48 + 20 + 17 * i + 16)) && !this.unused(i)) {
        st.selectedSide = i; st.aiAssigned = true;
      }
    }
    for (let i = 0; i < 3; i++) {
      if (inR(rect(179 + 14, 48 + 20 + 17 * i, 179 + 14 + 140, 48 + 20 + 17 * i + 16))) {
        st.computerLevel = LEVELS[i]!; st.aiAssigned = true;
      }
    }
    if (inR(rect(179 + 14, 132 + 80, 179 + 14 + 138, 132 + 80 + 16))) {   // 'grea'
      // FUN_1005aac8: checking it makes every side a Warlord and moves the Computer Level
      // radio to Warlord; unchecking only clears the flag.
      st.greatest = !st.greatest;
      if (st.greatest) { st.computerLevel = 'warlord'; st.aiAssigned = true; }
    }
    syncSetupLevels(st);
    if (inR(POP_R)) {
      // PopUpMenuSelect on the preset menu: menus are outside M1; the popup only draws.
    } else if (inR(GO_R)) {
      this.finish.resolve({ kind: 'setup', state: st });
    } else if (inR(MORE_R)) {
      // More Choices (View 3020) is outside M1.
    } else if (inR(EDIT_R)) {
      // Edit Options (main.c:7292 ShowEditOptions) is outside M1.
    }
  }

  /** main.c:7660-7664: Enter begins the game, Escape cancels. */
  key(e: KeyEv): boolean {
    if (this.finish.finished || !this.shown || e.repeat) return false;
    if (e.key === 'Enter') this.finish.resolve({ kind: 'setup', state: this.state });
    else if (e.key === 'Escape') this.finish.resolve({ kind: 'cancel' });
    else return false;
    return true;
  }

  /** GetIndString(id, index) with the C remake's ViewString fallback. */
  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }
}
