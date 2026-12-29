// Game Setup (View 3024, "Easy game setup"), transliterated from the C remake's
// RunEasyGameSetup ($DEC/src/main.c:7490-7671), which matches the original on 1024x768.
import type { Port } from '../gfx/port';
import { rect, insetRect, type Rect } from '../gfx/bitmap';
import {
  drawT3DButton, drawT3DCluster, drawT3DRadio, drawT3DCheckBox, drawT3DPopup, drawSunkenText,
  drawEmbossedString, drawDefaultRing, CREAM,
} from '../gfx/controls';
import { PopupMenu } from './popup';
import { EditOptionsScreen } from './editoptions';
import { drawMore, rollerRect, MORE_W, MORE_H, MORE_POP, MORE_EDIT, MORE_GREAT, MORE_FEWER, MORE_GO, MORE_RANDOM, characterRect } from './setupmore';
import { SideSetupWindow } from './sidesetup';
import type { Assets } from '../data/assets';
import { applySetup, canBegin, isComputer, setupRating, type ComputerLevel, type SetupState } from '../engine/setup';
import { drawAltDBox, altDBoxFrame } from '../gfx/chrome';
import { MBAR_HEIGHT } from './menubar';
import { Done, type ScreenResult } from './screen';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';
import { drawSmallShield } from './shields';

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
  /** View 3024 (false) or View 3020 "More Choices" (true). */
  more = false;
  /** The open preset popup. */
  private popup: PopupMenu | null = null;
  /** Opens a dialog over this one (the app gives the window manager's run). */
  openDialog: <T>(w: Win, done: Promise<T>) => Promise<T> = () => Promise.reject(new Error('no window manager'));
  /** Keys count only once the window is up (main.c:7526 ShowWindow + FlushEvents). */

  /** The current choices; every click replaces it through applySetup (the engine's setup commands). */
  state: SetupState;

  constructor(private readonly a: Assets, state: SetupState) {
    this.state = state;
  }

  private get w(): number { return this.more ? MORE_W : EASY_W; }
  private get h(): number { return this.more ? MORE_H : EASY_H; }
  /** Window content origin on screen: main.c:7507 (334,250) for View 3024 on 1024x768. */
  get origin(): { x: number; y: number } {
    return {
      x: Math.trunc((SCREEN_W - (this.w + 2)) / 2),
      y: MBAR_HEIGHT + Math.trunc((SCREEN_H - MBAR_HEIGHT - (this.h + 2)) / 2),
    };
  }

  private popupBox(): Rect { return this.more ? MORE_POP : POP_R; }
  /** CMNU 70, with the separator and "Custom" the original appends while no preset matches. */
  private presetItems(): string[] {
    const items = [PRESET_ITEMS.beginner, PRESET_ITEMS.intermediate, PRESET_ITEMS.advanced];
    return this.state.preset === 'custom' ? [...items, '-', `(${PRESET_ITEMS.custom}`] : items;
  }

  private sideCount(): number { return Math.min(this.state.sides.length, MAX_FACTIONS); }
  /** main.c:7697 SetupSlotUnused */
  private unused(i: number): boolean { return !this.state.sides[i]?.used; }

  /** The content, its 1-px frame and the 2-px shadow (right and bottom). */
  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return altDBoxFrame(rect(ox, oy, ox + this.w, oy + this.h));
  }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin, st = this.state;
    drawAltDBox(p, rect(ox, oy, ox + this.w, oy + this.h));
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, this.w, this.h);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    if (this.more) drawMore(p, this.a, st, PRESET_ITEMS[st.preset]);
    else this.drawEasy(p);
    this.popup?.draw(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private drawEasy(p: Port): void {
    const st = this.state;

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
  }

  /** main.c:4676 DrawSmallShieldIcon (ui/shields.ts): the default armies' 11x14 shield. */
  private drawSmallShield(p: Port, side: number, d: Rect) {
    drawSmallShield(this.a, p, side, d);
  }

  /** main.c:7867 DrawDimLabel: 0xAAAA text one pixel down and right. */
  private drawDimLabel(p: Port, s: string, x: number, baseline: number) {
    p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
    p.moveTo(x + 1, baseline + 1);
    p.drawString(s);
  }

  private editOptions(): void {
    const dlg = new EditOptionsScreen(this.a, this.state.options);
    void this.openDialog(dlg, dlg.done).then(o => {
      if (o) this.state = applySetup(this.state, { type: 'setupOptions', options: o });
    });
  }

  /** 'chaN': unchecking drops the character; checking opens View 3022 (PPC FUN_1005b62c). */
  private character(side: number): void {
    const s = this.state.sides[side];
    if (!s || !isComputer(s.level)) return;
    if (s.character) { this.state = applySetup(this.state, { type: 'setupCharacter', side, character: 0 }); return; }
    const dlg = new SideSetupWindow(this.a, side, s.level, s.name);
    void this.openDialog(dlg, dlg.done).then(r => {
      if (r) this.state = applySetup(this.state, { type: 'setupCharacter', side, ...r });
    });
  }

  /** 'sele' (PPC FUN_1005b938): a die for a card 1..8 per computer side. */
  private randomCharacters(): void {
    const characters = this.state.sides.map(() => 1 + Math.floor(Math.random() * 8));
    this.state = applySetup(this.state, { type: 'setupRandomCharacters', characters });
  }

  private begin(): void {
    if (this.more && !canBegin(this.state)) return;
    this.finish.resolve({ kind: 'setup', state: this.state });
  }

  /** main.c:7611-7659 (View 3024), 10321-10407 (View 3020) */
  mouseDown(e: MouseEv): void {
    if (this.finish.finished) return;
    const lx = e.x - this.origin.x, ly = e.y - this.origin.y;
    if (this.popup) { this.popup.move(lx, ly); return; }
    if (lx < 0 || ly < 0 || lx >= this.w || ly >= this.h) return;   // FindWindow: inContent only
    const inR = (r: Rect) => lx >= r.left && lx < r.right && ly >= r.top && ly < r.bottom;
    if (inR(this.popupBox())) {
      const current = { beginner: 0, intermediate: 1, advanced: 2, custom: 4 }[this.state.preset];
      this.popup = new PopupMenu(this.presetItems(), current, this.popupBox());
      return;
    }
    if (this.more) {
      for (let i = 0; i < this.sideCount(); i++) {
        if (inR(rollerRect(i))) this.state = applySetup(this.state, { type: 'setupRoller', side: i });
        else if (inR(characterRect(i))) this.character(i);
      }
      if (inR(MORE_RANDOM)) this.randomCharacters();
      if (inR(MORE_GREAT)) this.state = applySetup(this.state, { type: 'setupGreatestAll' });
      else if (inR(MORE_EDIT)) this.editOptions();
      else if (inR(MORE_GO)) this.begin();
      else if (inR(MORE_FEWER)) { this.state = applySetup(this.state, { type: 'setupFewer' }); this.more = false; }
      return;
    }
    // T3DRadio views: the whole 16-tall row is the hit area
    for (let i = 0; i < this.sideCount(); i++) {
      if (inR(rect(9 + 22, 48 + 20 + 17 * i, 9 + 22 + 135, 48 + 20 + 17 * i + 16)) && !this.unused(i)) {
        this.state = applySetup(this.state, { type: 'setupSide', side: i });
      }
    }
    for (let i = 0; i < 3; i++) {
      if (inR(rect(179 + 14, 48 + 20 + 17 * i, 179 + 14 + 140, 48 + 20 + 17 * i + 16))) {
        this.state = applySetup(this.state, { type: 'setupLevel', level: LEVELS[i]! });
      }
    }
    if (inR(rect(179 + 14, 132 + 80, 179 + 14 + 138, 132 + 80 + 16))) {   // 'grea'
      this.state = applySetup(this.state, { type: 'setupGreatest' });   // FUN_1005aac8
    }
    if (inR(GO_R)) this.begin();
    else if (inR(MORE_R)) { this.state = applySetup(this.state, { type: 'setupMore' }); this.more = true; }
    else if (inR(EDIT_R)) this.editOptions();
  }

  mouseMove(e: MouseEv): void {
    this.popup?.move(e.x - this.origin.x, e.y - this.origin.y);
  }

  mouseUp(e: MouseEv): void {
    if (!this.popup) return;
    const r = this.popup.release(e.x - this.origin.x, e.y - this.origin.y);
    if (r === 'stay') return;
    this.popup = null;
    const preset = typeof r === 'number' ? (['beginner', 'intermediate', 'advanced'] as const)[r] : undefined;
    if (preset) this.state = applySetup(this.state, { type: 'setupPreset', preset });
  }

  /** main.c:7660-7664: Enter begins the game, Escape cancels. */
  key(e: KeyEv): boolean {
    if (this.finish.finished) return false;   // the key guard is the WM's (wm.ts key)
    if (this.popup && e.key === 'Escape') this.popup = null;
    else if (e.key === 'Enter') this.begin();
    else if (e.key === 'Escape') this.finish.resolve({ kind: 'cancel' });
    else return false;
    return true;
  }

  /** GetIndString(id, index) with the C remake's ViewString fallback. */
  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }
}
