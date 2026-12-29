// The control window (main.c gInfoWindow: View 1004 'butt' TButtonArea holding View 1008 on
// marble): the order buttons, the scroll pad, the help diamond, Diplomacy and the four shortcut
// slots. Transliterates main.c DrawButtonArea, PanelButtonEnabled, DrawT3DIconButton,
// PlotCIconState, DrawT3DScrollPad / DrawT3DScrollCell, DrawT3DDiamond and ButtonAreaHit.
// Clicks are Task 14's: it acts on BUTTON_COMMANDS[buttonAt(x, y)].
import { commandEnabled } from './menus';
import { shortcutSlots } from './shortcuts';
import type { Port } from '../../gfx/port';
import { flagBearer, heroRecords } from '../../engine/heroact';
import { rect, type Rect } from '../../gfx/bitmap';
import { drawFloatWindow, floatFrame } from '../../gfx/chrome';
import { drawT3DBevel, drawT3DDisabledFace } from '../../gfx/controls';import { searchEnabled } from '../../engine/search';
import { hasDestination, movableArmyRemains, pathStepsRemain } from '../../engine/stack';
import type { Win } from '../wm';
import type { MouseEv } from '../events';
import type { GameController } from './controller';
import { CONTROL } from './layout';


/** main.c kBtn*: the buttons in kBtnRect order. */
export const Btn = { Move: 0, Next: 1, Leave: 2, Guard: 3, Desel: 4, Path: 5, Dele: 6, Help: 7, Dipl: 8,
  Slot0: 9, Slot1: 10, Slot2: 11, Slot3: 12, Count: 13 } as const;

/** main.c kBtnRect: {left, top, width, height}, window-local. */
export const BTN_RECT: readonly (readonly [number, number, number, number])[] = [
  [8, 10, 22, 22], [40, 10, 22, 22], [72, 10, 22, 22], [104, 10, 22, 22],
  [137, 10, 22, 22], [8, 39, 56, 23], [104, 39, 56, 23], [73, 39, 22, 22],
  [168, 60, 48, 48], [8, 69, 35, 35], [47, 69, 35, 35], [86, 69, 35, 35],
  [125, 69, 35, 35],
];
/** main.c kBtnIcon: the cicn of each fixed button (the slots show cicn 2000 + shortcut). */
const BTN_ICON = [1000, 1002, 1001, 1003, 1004, 1005, 1006, 1020, 1007];
const SCROLL_PAD_L = 168, SCROLL_PAD_T = 6;
/** The pad's cells, row-major (main.c DrawT3DScrollPad icons). */
const PAD_ICON = [1011, 1012, 1013, 1014, 1015, 1016, 1017, 1018, 1019];

/** main.c sButtonCommands ('Shor' 2000): shortcut i -> MacApp command number (menus.json). */
export const SHORTCUT_COMMANDS = [
  0x057b, 0x0584, 0x0585, 0x06ab, 0x05e3, 0x06a7, 0x06a6, 0x06a8, 0x06a9, 0x06aa, 0x0709, 0x070a, 0x070b,
  0x070c, 0x070d, 0x05dd, 0x05de, 0x05df, 0x05e0, 0x05e1, 0x0640, 0x0641, 0x0642, 0x0643, 0x076c, 0x0773,
];
const CMD_SEARCH = 0x0643;

/** What a button does: an engine/menu command (MacApp command number, menus.json) or a UI-only
 *  action. */
export type ButtonAction = { kind: 'command'; id: number } | { kind: 'ui'; action: 'centreToggle' | 'help' };
const cmd = (id: number): ButtonAction => ({ kind: 'command', id });

/** What each button does (PPC_0003.c:8458-8460 control-window dispatch; main.c HandleMouseDown):
 *  Move Group 0x57A, Next Group 0x57D, Leave Group 0x57E, Defend 0x57F, Deselect 0x580;
 *  'path' is NOT Cancel Path: PPC FUN_1003fe94 (PPC_0002.c:4299-4326) re-centres the map on the
 *  selection, or on its destination when one is set and on screen, toggling between the two (no
 *  command); 'dele' is Cancel Path 0x57C; Help opens the help screens (PPC FUN_100402e0 via
 *  FUN_10040040); Diplomacy 0x5E2 (Reports > Diplomacy); then the slots' shortcut commands. */
export const BUTTON_COMMANDS: readonly ButtonAction[] = [
  cmd(0x057a), cmd(0x057d), cmd(0x057e), cmd(0x057f), cmd(0x0580),
  { kind: 'ui', action: 'centreToggle' }, cmd(0x057c), { kind: 'ui', action: 'help' }, cmd(0x05e2),
];

/** The command in shortcut slot k (Game > Shortcuts chooses it). */
const slotCommand = (k: number): number => SHORTCUT_COMMANDS[shortcutSlots()[k]!] ?? 0;
export const buttonAction = (i: number): ButtonAction => (i < Btn.Slot0 ? BUTTON_COMMANDS[i]! : cmd(slotCommand(i - Btn.Slot0)));

/** PPC FUN_1003d734 (PPC_0002.c:2990-3080), the control window's enable rules: Help always;
 *  Move while steps of the selection's path remain; Next while the side has a record Next Group
 *  could pick (FUN_10056534, engine movableArmyRemains); Leave Group needs that and a selection;
 *  Defend, Deselect, the centre toggle ('path') and the pad's centre need a selection; the
 *  cancel-path button ('dele') needs a selection with a destination (+0x12/+0x14 >= 0); both also
 *  light from a drag's destination while the button is held (ctl.dragDest); Diplomacy
 *  needs the Diplomacy option (gs+0x11c). The shortcut slots follow their menu commands (MacApp
 *  enables both from DoSetupMenus): Search by the Heroes menu's rule (engine searchEnabled: a
 *  temple for any stack, a ruin for a hero, moves left; main.c PanelButtonEnabled's hero-only
 *  rule left heroless stacks unable to be blessed), Disband etc. with a selection, the rest
 *  always. Nothing is live while the
 *  controls are not (the turn banner, AI turns: measured on banner_t1_full.png / ai_t3s_full.png). */
export function buttonEnabled(ctl: GameController, i: number): boolean {
  if (!ctl.controlsLive) return false;
  const s = ctl.state, sel = ctl.selection;
  const lead = sel && sel.lead >= 0 ? s.armies[sel.lead] : undefined;
  const hasSel = lead !== undefined;
  switch (i) {
    case Btn.Help: return true;
    case Btn.Move: return hasSel && (pathStepsRemain(lead) || ctl.dragDest !== null);
    case Btn.Next: return movableArmyRemains(s, s.current);
    case Btn.Leave: return hasSel && movableArmyRemains(s, s.current);
    case Btn.Guard: case Btn.Desel: case Btn.Path: return hasSel;
    case Btn.Dele: return hasSel && (hasDestination(lead) || ctl.dragDest !== null);
    case Btn.Dipl: return s.options.diplomacy;
  }
  if (!ctl.shortcutsLive) return false;
  const command = slotCommand(i - Btn.Slot0);
  if (command >= 0x06a7 && command <= 0x06aa) return commandEnabled(ctl, command);   // Build, Production, Vectoring, Ruins
  if (command === CMD_SEARCH) return hasSel && searchEnabled(s, ctl.w, ctl.selectedArmies());
  if (command === 0x0640 || command === 0x0642) return heroRecords(s, s.current).length > 0;
  if (command === 0x0641) return hasSel && flagBearer(s, ctl.w, ctl.selectedArmies().slice(0, 1)) >= 0;
  if ([0x0584, 0x057c, 0x057f, 0x0580, 0x06ab].includes(command)) return hasSel;
  return true;
}

/** main.c ButtonAreaHit: the button (Btn) at a window-local point, 100 + cell for the scroll
 *  pad, null for none. */
export function buttonAt(x: number, y: number): number | null {
  for (let i = 0; i < Btn.Count; i++) {
    const [l, t, w, h] = BTN_RECT[i]!;
    if (x >= l && x < l + w && y >= t && y < t + h) return i;
  }
  if (x >= SCROLL_PAD_L && x < SCROLL_PAD_L + 48 && y >= SCROLL_PAD_T && y < SCROLL_PAD_T + 48)
    return 100 + Math.trunc((y - SCROLL_PAD_T) / 16) * 3 + Math.trunc((x - SCROLL_PAD_L) / 16);
  return null;
}

const grey = (p: Port, v: number) => p.rgbForeColor(v, v, v);
const dot = (p: Port, x: number, y: number) => { p.moveTo(x, y); p.lineTo(x, y); };

/** main.c PlotCIconState: PlotCIcon at (left, top) (the mask's pixels, colours through
 *  Color2Index); disabled, each channel goes half way to white, v -> 0x80 + v/2 (16-bit
 *  (v + 0x10000) / 2), set through SetCPixel. main.c's v -> 0x86 + v*(0xFF-0x86)/0xFF lands on
 *  the wrong greys: measured on banner_t1_full.png (every button disabled), the icons' greys
 *  0/0x4F/0x6F/0x8F/0xB7/0xEE/0xFF show as entries 0x87/0xAA/0xB7/0xC3/0xDD/0xF3/0xFF, which only
 *  the half-way rule gives through Color2Index (main.c gives 0xBB and 0xCC for 0x6F and 0x8F). */
export function plotCIconState(p: Port, id: number, left: number, top: number, enabled: boolean): void {
  const ic = p.cicons(id);
  if (enabled) {
    p.copyBits(ic, rect(0, 0, ic.width, ic.height), rect(left, top, left + ic.width, top + ic.height), 'copy', c => p.clut.color2Index(c));
    return;
  }
  const tone = (v: number) => 0x80 + (v >> 1);
  for (let y = 0; y < ic.height; y++) for (let x = 0; x < ic.width; x++) {
    const o = (y * ic.width + x) * 4;
    if (ic.rgba[o + 3] === 0) continue;
    p.setCPixel(left + x, top + y, p.clut.color2Index([tone(ic.rgba[o]!), tone(ic.rgba[o + 1]!), tone(ic.rgba[o + 2]!)]));
  }
}

/** main.c DrawT3DIconButton: bevel (or the disabled face) with the cicn centred. */
export function drawT3DIconButton(p: Port, r: Rect, icon: number, enabled: boolean): void {
  if (enabled) {
    drawT3DBevel(p, r);
    // the icon buttons' bevel has one more white pixel at (L+3, T+3), measured on every enabled
    // icon button of map_t1_full.png / select_t1_full.png / step3_t1_full.png
    grey(p, 0xffff); dot(p, r.left + 3, r.top + 3); grey(p, 0);
  } else drawT3DDisabledFace(p, r);
  const ic = p.cicons(icon);
  plotCIconState(p, icon, r.left + Math.trunc((r.right - r.left - ic.width) / 2), r.top + Math.trunc((r.bottom - r.top - ic.height) / 2), enabled);
}

/** main.c DrawT3DScrollCell: a 16x16 T3DScrollIconButton cell: own 1-px frame, bevel inside. */
function drawT3DScrollCell(p: Port, L: number, T: number, icon: number, enabled: boolean): void {
  const c = rect(L, T, L + 16, T + 16);
  grey(p, enabled ? 0 : 0x5555); p.frameRect(c);
  grey(p, enabled ? 0xbbbb : 0xcccc); p.paintRect(rect(L + 1, T + 1, L + 15, T + 15));
  if (enabled) {
    grey(p, 0xffff); p.moveTo(L + 2, T + 12); p.lineTo(L + 2, T + 2); p.lineTo(L + 12, T + 2);
    grey(p, 0x7777); p.moveTo(L + 13, T + 2); p.lineTo(L + 13, T + 13); p.lineTo(L + 2, T + 13);
    grey(p, 0x5555); p.moveTo(L + 14, T + 1); p.lineTo(L + 14, T + 14); p.lineTo(L + 1, T + 14);
  }
  grey(p, 0);
  plotCIconState(p, icon, L + 4, T + 4, enabled);
}

/** main.c DrawT3DScrollPad: the 3x3 pad in one outline whose four corners are cut diagonally
 *  (the corner pixels with row + col < 3 are clipped away: kept as they were here). */
function drawT3DScrollPad(p: Port, L: number, T: number, en: boolean[]): void {
  const cut: [number, number][] = [];
  for (let k = 0; k < 3; k++) for (let i = 0; i < 3 - k; i++)
    cut.push([L + i, T + k], [L + 47 - i, T + k], [L + i, T + 47 - k], [L + 47 - i, T + 47 - k]);
  const saved = cut.map(([x, y]) => p.getPixel(x, y));
  for (let i = 0; i < 9; i++) drawT3DScrollCell(p, L + (i % 3) * 16, T + Math.trunc(i / 3) * 16, PAD_ICON[i]!, en[i]!);
  cut.forEach(([x, y], k) => p.setCPixel(x, y, saved[k]!));
  // the outline along the cuts
  grey(p, en[0] ? 0 : 0x5555); dot(p, L + 2, T + 1); dot(p, L + 1, T + 2);
  grey(p, en[2] ? 0 : 0x5555); dot(p, L + 45, T + 1); dot(p, L + 46, T + 2);
  grey(p, en[6] ? 0 : 0x5555); dot(p, L + 2, T + 46); dot(p, L + 1, T + 45);
  grey(p, en[8] ? 0 : 0x5555); dot(p, L + 45, T + 46); dot(p, L + 46, T + 45);
  grey(p, 0);
}

/** main.c DrawT3DDiamond: T3DDiamondIconButton (22x22): rows 0..10 span x 10-r..11+r, rows
 *  11..21 span r-11..32-r. */
function drawT3DDiamond(p: Port, L: number, T: number, icon: number, enabled: boolean): void {
  for (let r = 0; r < 22; r++) {
    const a = r <= 10 ? 10 - r : r - 11, b = r <= 10 ? 11 + r : 32 - r;
    grey(p, enabled ? 0 : 0x5555);
    dot(p, L + a, T + r); dot(p, L + b, T + r);
    if (b - a < 2) continue;
    grey(p, enabled ? 0xbbbb : 0xcccc);
    p.moveTo(L + a + 1, T + r); p.lineTo(L + b - 1, T + r);
    if (!enabled || b - a < 4) continue;
    if (r <= 10) {
      grey(p, 0xffff); dot(p, L + a + 2, T + r);
      grey(p, 0x8888); dot(p, L + b - 2, T + r);
      if (r === 10) dot(p, L + b - 1, T + r);
    } else if (r === 20) {
      grey(p, 0x8888); dot(p, L + a + 1, T + r);
      grey(p, 0x5555); dot(p, L + b - 1, T + r);
    } else {
      grey(p, 0x8888); dot(p, L + a + 2, T + r);
      grey(p, 0x7777); dot(p, L + b - 2, T + r);
      grey(p, 0x5555); dot(p, L + b - 1, T + r);
    }
  }
  if (enabled) {   // row 20 has only two interior pixels
    grey(p, 0x8888); dot(p, L + 10, T + 20);
    grey(p, 0x5555); dot(p, L + 11, T + 20);
  }
  grey(p, 0);
  plotCIconState(p, icon, L + 4, T + 4, enabled);
}

/** `a` clipped by `b` (null = no clip). */
export const intersect = (a: Rect, b: Rect | null): Rect => b
  ? rect(Math.max(a.left, b.left), Math.max(a.top, b.top), Math.min(a.right, b.right), Math.min(a.bottom, b.bottom))
  : a;

/** main.c DrawButtonArea, with the window's content at (L, T): PICT 1001 at (0,0), the buttons,
 *  the pad (every cell live with the controls, the centre only with a selection). */
export function drawButtonArea(p: Port, ctl: GameController, L: number, T: number): void {
  p.drawPicture(1001, L, T);
  for (let i = 0; i < Btn.Count; i++) {
    const [l, t, w, h] = BTN_RECT[i]!;
    const b = rect(L + l, T + t, L + l + w, T + t + h);
    const icon = i <= Btn.Dipl ? BTN_ICON[i]! : 2000 + shortcutSlots()[i - Btn.Slot0]!;
    if (i === Btn.Help) drawT3DDiamond(p, b.left, b.top, icon, buttonEnabled(ctl, i));
    else drawT3DIconButton(p, b, icon, buttonEnabled(ctl, i));
  }
  const pad = [...Array(9).keys()].map(i => ctl.controlsLive && (i !== 4 || ctl.selection !== null));
  drawT3DScrollPad(p, L + SCROLL_PAD_L, T + SCROLL_PAD_T, pad);
}

/** The control floater (main.c:35700-35790 gInfoWindow, "Control Window"). */
export class ControlWindow implements Win {
  readonly name = 'control';
  readonly layer = 'floating' as const;
  constructor(readonly ctl: GameController) {}
  /** The button pressed (acts on a release over it, MacApp TrackControl). */
  private pressed: number | null = null;
  private content(): Rect { return this.ctl.layout.control; }
  frame(): Rect { return floatFrame(this.content()); }
  /** main.c HandleMouseDown, control window: the pad acts on the press (3 tiles; its centre
   *  centres on the selection); a button on its release over it, when enabled. */
  mouseDown(e: MouseEv): void {
    const ctl = this.ctl, c = this.content(), hit = buttonAt(e.x - c.left, e.y - c.top);
    this.pressed = null;
    if (hit === null || !ctl.controlsLive || ctl.anim !== null) return;
    if (hit >= 100) {
      const cell = hit - 100;
      if (cell === 4) {
        const a = ctl.selection ? ctl.state.armies[ctl.selection.lead] : undefined;
        if (a) ctl.centerOn(a.x, a.y);
      } else {
        const v = ctl.view, tpx = 3 * 40 * ctl.tile(), dx = (cell % 3) - 1, dy = Math.trunc(cell / 3) - 1;
        ctl.setView(v.x + dx * tpx, v.y + dy * tpx);
      }
      ctl.onChange();
      return;
    }
    if (buttonEnabled(ctl, hit)) this.pressed = hit;
  }
  mouseUp(e: MouseEv): void {
    const b = this.pressed, c = this.content();
    this.pressed = null;
    if (b === null || e.cancelled || buttonAt(e.x - c.left, e.y - c.top) !== b) return;
    if (!buttonEnabled(this.ctl, b) || this.ctl.anim !== null) return;
    const act = buttonAction(b);
    if (act.kind === 'command') this.ctl.command(act.id);
    else if (act.action === 'centreToggle') this.ctl.centreToggle();
    else this.ctl.onUi({ kind: 'help' });
  }
  draw(p: Port, active: boolean): void {
    void active;
    const c = this.content();
    if (!this.ctl.layout.dock) drawFloatWindow(p, c, true);   // the floaters always look active in M2
    const saved = p.clip;
    p.clip = intersect(c, saved);
    drawButtonArea(p, this.ctl, c.left, c.top);
    p.clip = saved;
  }
}
