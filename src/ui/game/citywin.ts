// The city window: View 3300 (main.c ShowCityWindow) with the Production pane, View 3303 (main.c
// ShowCityBuildSelection = ShowCityWindow(ci, 2)). A WDEF 128 variant 7 window (no frame, a soft
// shadow) over the game: the marble with the edge pictures, the overview with the side's cities
// marked (cityPane), the city's name, the four tabs (the current one pressed), Done, and the pane.
// Choosing a slot or STOP changes only the window's selection; Done (or Return / Enter) sends
// setProduction, but only when the choice differs from the city's production (ruling, M2 Task
// 17: the remake recommitted on every Done; a running countdown is kept); Escape cancels.
// The Info (3301), Build (3302) and Vectoring (3304) panes: a tab click switches panes; tabs 1-3
// on a foreign city jump to the player's own nearest city (PPC FUN_1002bf64; SysBeep when the
// player has none), tab 0 works on the viewed city, and a foreign city opens on Info.
// The TPROD / TPROD2 / TSELECT tutorial pages are milestone 5.
import type { Port } from '../../gfx/port';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import { drawDefaultRing, drawPaletteArt, drawSunkenText, drawSunkenText2, drawT3DButton, drawT3DButton2, drawT3DFrame } from '../../gfx/controls';
import { kTabPressedArt } from '../../gfx/art';
import { drawKeyed } from '../../gfx/sprites';
import type { Assets } from '../../data/assets';
import { S } from '../../data/units';
import { capitalXY } from '../../engine/armies';
import { citySlotStat } from '../../engine/production';
import { standardPlanted, VECTOR_STANDARD } from '../../engine/turnstart';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { speed as currentSpeed, type Speed } from '../speed';
import type { GameState, City } from '../../engine/state';
import { drawOverview } from './overview';
import { drawMarble } from './dialogs';
import { drawProdView, drawSelectedRing } from './prodview';
import { drawT3DIconButton } from './controlwin';
import { drawSitePane } from './sitewins';
import { nearestOwnCity, TAB_RUINS } from './viewrules';
import { isRazed } from '../../engine/terrain';
import type { GameController } from './controller';

const W = 520, H = 352;   // CITY_WIN_W / CITY_WIN_H
/** main.c ShowCityWindow: ((1024 - 526) / 2, 20 + (748 - 358) / 3) on the 1024x768 desktop. */
export const CITY_CONTENT = rect(249, 150, 249 + W, 150 + H);

// View 3300 subviews (content coordinates)
const OVER = rect(20, 20, 244, 332);                       // 'over'
const TITLE = rect(245, 20, 245 + 268, 20 + 39);           // TSunkenText, Illuria 36
const TABS = [0, 1, 2, 3].map(i => rect(252 + 47 * i, 287, 292 + 47 * i, 327));   // info buil prod vect
const DONE_OUTER = rect(437, 292, 505, 321);               // 'ok' with its 'outl' ring
const DONE_BTN = insetRect(DONE_OUTER, 4, 4);
const INFO_TAB = 0, BUILD_TAB = 1, PROD_TAB = 2, VECTOR_TAB = 3;
// View 3303 (Production), origin P = (245, 20)
const PL = 245, PT = 20;
const ARM = [0, 1, 2, 3].map(i => rect(PL + 8 + 48 * i, PT + 82, PL + 8 + 48 * i + 32, PT + 82 + 30));   // arm1-4
const STOP = rect(PL + 200, PT + 80, PL + 236, PT + 116);  // cicn 3310
const BUILD_PICT = rect(PL + 15, PT + 121, PL + 15 + 130, PT + 121 + 130);
// View 3302 (Build): the three T3DButtons 48x36 at (16, 123/171/219), captions at (72, +1)
const BLD = [0, 1, 2].map(i => rect(PL + 16, PT + 123 + 48 * i, PL + 16 + 48, PT + 123 + 48 * i + 36));
// View 3304 (Vectoring): See all (208,41) 40x40; vector-to (16,161) and change-destination
// (16,212) 40x40 (cicn 3321 / 3320)
const VSEE = rect(PL + 208, PT + 41, PL + 248, PT + 81);
const VTO = rect(PL + 16, PT + 161, PL + 56, PT + 201);
const VDEST = rect(PL + 16, PT + 212, PL + 56, PT + 252);
/** The edge pictures: [PICT, left, top, right, bottom] (as View 3200's). */
const EDGES: [number, number, number, number, number][] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H]];
/** main.c ShowCityWindow: keys are ignored for the first 30 ticks after the window opens. */
const KEY_GUARD_MS = 30 * 1000 / 60;

const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

export type CityAnswer = { unitType: number } | null;
export type CityWindowOptions = { speed?: Speed; now?: () => number; startTab?: number };

export class CityWindow implements Win {
  readonly name = 'city';
  readonly layer = 'modal' as const;
  /** The new production when Done changed it (setProduction already sent), else null. */
  readonly done: Promise<CityAnswer>;
  /** The window's choice: a unit type, or -1 (none / STOP). */
  selected = -1;
  private settle!: (r: CityAnswer) => void;
  private settled = false;
  /** The shown pane (main.c's `tab`) and the city it shows: tabs 1-3 on a foreign city jump to
   *  the player's own nearest city, so the pane's city can differ from the one opened. */
  tab: number;
  city: number;
  private readonly tabArg: number;
  /** The slots shown (arm1..arm4): the city's slot types in slot order, naval types only in a
   *  port, duplicates dropped. */
  private types: number[] = [];
  private readonly speed: Speed;
  private readonly now: () => number;
  private readonly opened: number;
  /** The button pressed (it acts on the release inside it, TrackControl). */
  private pressed: { kind: 'done' | 'stop' | 'tab' | 'build' | 'vto' | 'vdest' | 'vsee' | 'over'; i: number } | null = null;
  /** Set on a Build-pane Raze: the flow plays the engine's raze + the ruins notice (the
   *  original's ShowCityWindow ends with done = cancelled = true). */
  razed = false;

  constructor(private readonly a: Assets, private readonly ctl: GameController, city: number, opts: CityWindowOptions = {}) {
    this.done = new Promise(res => { this.settle = res; });
    this.speed = opts.speed ?? currentSpeed();
    this.now = opts.now ?? (() => performance.now());
    this.opened = this.now();
    this.tabArg = opts.startTab ?? PROD_TAB;
    this.city = city;
    // main.c ShowCityWindow: a foreign city opens on Info (its tabs 1-3 jump to an own city)
    // View > Ruins: `city` is a ruin or temple, the pane is View 3305's and the tabs are dead
    this.tab = this.tabArg === TAB_RUINS || ctl.state.cities[city]!.owner === ctl.state.current ? this.tabArg : INFO_TAB;
    this.reload();
  }

  /** The shown city's slots and production choice (main.c's reloadCity). */
  private reload(): void {
    const c = this.ctl.state.cities[this.city]!, port = (c.flags & 0x08) !== 0;
    this.types = [];
    for (const t of c.slots) {
      if (t < 0 || t >= this.ctl.w.units.length) continue;
      if (!port && (this.ctl.w.units[t]!.stats[S.NAVAL]! & 0xff) >= 1) continue;
      if (!this.types.includes(t)) this.types.push(t);
    }
    this.selected = c.production >= 0 && c.production < this.ctl.w.units.length ? c.production : -1;
  }

  frame(): Rect { return softShadowFrame(CITY_CONTENT); }

  private finish(commit: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.settle(commit && this.commit() ? { unitType: this.selected } : null);
  }

  /** main.c ShowCityWindow's tab click (PPC FUN_1002bf64): tab 0 shows the viewed city; tabs 1-3
   *  on a foreign city re-point the window at the player's own city nearest the viewed one
   *  (squared distance; SysBeep when the player has none) and then switch. */
  private pickTab(i: number): void {
    const s = this.ctl.state;
    if (i !== INFO_TAB && s.cities[this.city]!.owner !== s.current) {
      const from = s.cities[this.city]!;
      let best = -1, bd = Infinity;
      for (let ci = 0; ci < s.cityCount; ci++) {
        const c2 = s.cities[ci]!;
        if (c2.sType >= 2 || c2.owner !== s.current) continue;
        const dx = c2.x - from.x, dy = c2.y - from.y, d = dx * dx + dy * dy;
        if (d < bd) { bd = d; best = ci; }
      }
      if (best < 0) { this.ctl.onUi({ kind: 'beep' }); return; }
      this.city = best;
      this.selected = s.cities[best]!.production >= 0 ? s.cities[best]!.production : -1;
    }
    this.tab = i;
    this.ctl.onChange();
  }

  /** main.c ShowCityWindow (tab 2): the CAPITAL banner of PICT 30011 (side*32, 36) 32x23 keyed on
   *  the sheet's pixel (35,58), when the city is any side's capital. */
  private drawCapitalBanner(p: Port, side: number, x: number, y: number): void {
    const pic = this.a.pict(30011), o = (58 * pic.width + 35) * 4;
    const saved = p.backColorIndex();
    p.foreIndex(0xff);
    p.backIndex(p.clut.color2Index([pic.rgba[o]!, pic.rgba[o + 1]!, pic.rgba[o + 2]!]));
    p.copyBits(pic, rect(side * 32, 36, side * 32 + 32, 59), rect(x, y, x + 32, y + 23), 'transparent', c => p.clut.color2Index(c));
    p.backIndex(saved);
  }

  /** main.c DrawSidePlate: TSideSymbol 'sid1'/'sid2', the 40x40 plates of PICT 30024's top row
   *  (side*40, 0) 40x40 copied straight (opaque); the ninth plate is the neutral '?'. */
  private drawSidePlate(p: Port, side: number, x: number, y: number): void {
    const plate = side >= 0 && side <= 8 ? side : 8;
    const pic = this.a.pict(30024);
    p.copyBits(pic, rect(plate * 40, 0, plate * 40 + 40, 40), rect(x, y, x + 40, y + 40), 'copy');
  }

  /** DAT 604 razed, 605 neutral, 606 a side's. */
  private ownerLine(s: GameState, c: City): string {
    if (isRazed(s, this.ctl.w, c)) return this.a.dat[604] ?? 'Owner: Razed City';
    if (c.owner >= 0 && c.owner < 8) return (this.a.dat[606] ?? 'Owner: %s').replace('%s', s.players[c.owner]?.name ?? '');
    return this.a.dat[605] ?? 'Owner: Neutral City';
  }

  /** main.c FormatHeroLine("%d" form): %d = the number. */
  private fmt(fmt: string, n: number): string {
    return fmt.replace(/%d/g, String(n));
  }

  /** main.c ShowCityWindow's tab 1 (View 3302 Build): the same shields / income / defence /
   *  owner as Info (one pixel lower), then the Re-name / Raze / Build Prod buttons 48x36 at
   *  (16, 123/171/219) with their two-line captions at (72, +1) (STR# 3300 indices 3/4/5 and
   *  7/8/11). Raze acts only for the player's own city (the click path checks `mine`). */
  private drawBuild(p: Port, s: GameState, c: City): void {
    const side = c.owner >= 0 && c.owner < 8 ? c.owner : 8;
    this.drawSidePlate(p, side, PL + 8, PT + 42);
    this.drawSidePlate(p, side, PL + 208, PT + 42);
    drawSunkenText(p, rect(PL + 52, PT + 47, PL + 52 + 156, PT + 47 + 19), this.fmt(this.a.dat[602] ?? 'Income: %d gold', c.income), 'Illuria', 17, -2);
    drawSunkenText(p, rect(PL + 52, PT + 67, PL + 52 + 156, PT + 67 + 19), this.fmt(this.a.dat[603] ?? 'Defence: %d', c.defence), 'Illuria', 17, -2);
    const ownerLine = this.ownerLine(s, c);
    drawSunkenText(p, rect(PL + 52, PT + 91, PL + 52 + 203, PT + 91 + 19), ownerLine, 'Illuria', 17, -2);
    const lbl = [this.str(3300, 3, 'Re\rname'), this.str(3300, 4, 'Raze'), this.str(3300, 5, 'Build\rProd')];
    const cap = [this.str(3300, 7, ''), this.str(3300, 8, ''), this.str(3300, 11, '')];
    for (let b = 0; b < 3; b++) {
      drawT3DButton2(p, BLD[b]!, lbl[b]!);
      drawSunkenText2(p, rect(PL + 72, PT + 124 + 48 * b, PL + 72 + 183, PT + 124 + 48 * b + 40), cap[b]!, 'Illuria', 17, -2);
    }
  }

  /** main.c ShowCityWindow's tab 0 (View 3301 Info): the owner's shields 'sid1' (8,42) /
   *  'sid2' (208,42); "Income: %d gold" (52,46), "Defence: %d" (52,66), the owner line (52,90)
   *  (DAT 602/603, 606 with the side's name or 605 for neutral); the CAPITAL banner at (107,110)
   *  32x32 when the owner's capital is this city; the slots arm1-4 (28/84/140/196, 130) — a
   *  foreign city's only with View Production on (sOptViewProd), one's own always; the CTY
   *  description segments verbatim at y 199/219/239. */
  private drawInfo(p: Port, s: GameState, c: City): void {
    const mine = c.owner === s.current;
    const side = c.owner >= 0 && c.owner < 8 ? c.owner : 8;
    this.drawSidePlate(p, side, PL + 8, PT + 42);
    this.drawSidePlate(p, side, PL + 208, PT + 42);
    const cap = c.owner >= 0 && c.owner < 8 ? capitalXY(s, c.owner) : { x: -1, y: -1 };
    if (cap.x === c.x && cap.y === c.y) this.drawCapitalBanner(p, c.owner, PL + 107, PT + 110);
    drawSunkenText(p, rect(PL + 52, PT + 46, PL + 52 + 150, PT + 46 + 19), this.fmt(this.a.dat[602] ?? 'Income: %d gold', c.income), 'Illuria', 17, -2);
    drawSunkenText(p, rect(PL + 52, PT + 66, PL + 52 + 150, PT + 66 + 19), this.fmt(this.a.dat[603] ?? 'Defence: %d', c.defence), 'Illuria', 17, -2);
    const ownerLine = this.ownerLine(s, c);
    drawSunkenText(p, rect(PL + 52, PT + 90, PL + 52 + 203, PT + 90 + 19), ownerLine, 'Illuria', 17, -2);
    for (let i = 0; i < 4; i++) {
      const t = mine || s.options.viewProduction ? c.slots[i]! : -1;
      drawProdView(p, this.a, PL + 28 + 56 * i, PT + 130, c.owner, t >= 0 && t < this.ctl.w.units.length ? t : -1, this.ctl.w.units.length);
    }
    const descs = this.a.cityDescs(s.scenario);
    const desc = descs[String(this.city)];
    if (desc) for (let line = 0; line < 3; line++) {
      const seg = desc.split('|')[line];
      if (seg === undefined) break;
      drawSunkenText(p, rect(PL + 6, PT + 199 + 20 * line, PL + 6 + 249, PT + 199 + 20 * line + 19), seg, 'Illuria', 17, -2);
    }
  }

  /** main.c ShowCityWindow's tab 3 (View 3304 Vectoring): "Current:" (1,49) + this city's
   *  production view (64,43) + "%dt" (101,49); this city's armies in transit out (go-1 / go-2
   *  at 128/168, 43); See all (208,41); the "Next turn:" / "Turn after:" prompts (14,95 /
   *  10,128) and the incoming rings (96 + 40k, 89 / 122, at most 4 each); the vector-to
   *  (16,161, cicn 3321) and change-destination (16,212, cicn 3320) buttons with their
   *  two-line prompts (DAT 764/765, 766/767 and 768/769, 770/771 by vecState); the current
   *  vector target drawn as a yellow line on the overview. Transit: a[0x30] 'f' arrives next
   *  turn, 'e' the turn after; +0x31 destination, +0x27 origin. */
  private drawVectoring(p: Port, s: GameState, c: City, player: number): void {
    const w = this.ctl.w;
    drawSunkenText(p, rect(PL + 1, PT + 49, PL + 62, PT + 68), this.a.dat[760] ?? 'Current:', 'Illuria', 17, -2);
    drawProdView(p, this.a, PL + 64, PT + 43, player, this.selected, w.units.length);
    if (this.selected >= 0) {
      const turns = (this.a.dat[761] ?? '%dt').replace('%d', String(citySlotStat(s, w, this.city, this.selected, 1)));
      drawSunkenText(p, rect(PL + 101, PT + 49, PL + 126, PT + 68), turns, 'Illuria', 17, -2);
    }
    // the transit records: out of this city (origin, at most 2) and into it (destination,
    // at most 4 per row; 'f' next turn, 'e' the turn after)
    const outT: number[] = [], inT: number[][] = [[], []];
    for (const a of s.armies) {
      if (a.owner !== player) continue;
      if (a.x !== -1 && a.x !== -2) continue;
      const tr = a.transit;
      if (!tr || (tr.stage !== 'e' && tr.stage !== 'f')) continue;
      if (tr.org === this.city && outT.length < 2) outT.push(a.types[0]!);
      const row = tr.stage === 'f' ? 0 : 1;
      if (a.x === -1 && tr.dst === this.city && inT[row]!.length < 4) inT[row]!.push(a.types[0]!);
    }
    drawProdView(p, this.a, PL + 128, PT + 43, player, outT[0] ?? -1, w.units.length);
    drawProdView(p, this.a, PL + 168, PT + 43, player, outT[1] ?? -1, w.units.length);
    for (let row = 0; row < 2; row++) for (let k = 0; k < 4; k++) {
      const t = inT[row]![k] ?? -1;
      drawProdView(p, this.a, PL + 96 + 40 * k, PT + (row === 0 ? 89 : 122), player, t, w.units.length);
    }
    drawT3DButton2(p, VSEE, this.str(3300, 10, 'See\rall'));
    drawSunkenText(p, rect(PL + 14, PT + 95, PL + 94, PT + 114), this.a.dat[762] ?? 'Next turn:', 'Illuria', 17, -2);
    drawSunkenText(p, rect(PL + 10, PT + 128, PL + 94, PT + 147), this.a.dat[763] ?? 'Turn after:', 'Illuria', 17, -2);
    drawT3DIconButton(p, VTO, 3321, this.selected >= 0);
    drawSunkenText(p, rect(PL + 64, PT + 161, PL + 255, PT + 180), this.a.dat[this.vecState === 1 ? 766 : 764] ?? '', 'Illuria', 17, -2);
    drawSunkenText(p, rect(PL + 64, PT + 181, PL + 255, PT + 200), this.a.dat[this.vecState === 1 ? 767 : 765] ?? '', 'Illuria', 17, -2);
    drawT3DIconButton(p, VDEST, 3320, this.incoming(s) > 0);
    drawSunkenText(p, rect(PL + 64, PT + 212, PL + 255, PT + 231), this.a.dat[this.vecState === 2 ? 770 : 768] ?? '', 'Illuria', 17, -2);
    drawSunkenText(p, rect(PL + 64, PT + 232, PL + 255, PT + 251), this.a.dat[this.vecState === 2 ? 771 : 769] ?? '', 'Illuria', 17, -2);
    // the current vector target on the overview (a yellow 2px line)
    const vt = c.vector ?? -1;
    if (vt >= 0 && vt < s.cityCount) {
      const tc = s.cities[vt]!;
      const saved = p.foreColorIndex();
      p.rgbForeColor(0xffff, 0xffff, 0);
      p.penSize(2, 2);
      p.moveTo(OVER.left + c.x * 2 + 2, OVER.top + c.y * 2 + 2);
      p.lineTo(OVER.left + tc.x * 2 + 2, OVER.top + tc.y * 2 + 2);
      p.penSize(1, 1);
      p.foreIndex(saved);
    }
  }

  /** main.c ShowCityWindow's `incoming`: the cities vectored to this one. */
  private incoming(s: GameState): number {
    let n = 0;
    for (let ci = 0; ci < s.cityCount; ci++) if (s.cities[ci]!.vector === this.city) n++;
    return n;
  }

  // main.c ShowCityWindow (the redraw block)
  draw(p: Port, _active = true): void {
    const s = this.ctl.state, c = s.cities[this.city]!, w = this.ctl.w, player = s.current;
    drawSoftShadow(p, CITY_CONTENT);
    p.origin = { x: CITY_CONTENT.left, y: CITY_CONTENT.top };
    const all = rect(0, 0, W, H);
    drawMarble(p, W, H, EDGES);
    p.clip = all;

    // the overview (base map, the side's cities marked) in its T3DFrameAdorner
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, this.tab === TAB_RUINS ? 'dialog' : 'cityPane');
    // the viewed city's shield shows the anvil (PICT 30010 (64,94) 10x10) while a type is chosen
    // in the window: cityprod_t1_full.png, o_cityprod.png and wg_r1_city2.png show it before
    // Done; every shot with nothing chosen shows the plain shield (96,94). Unverified: whether
    // the original marks the side's other producing cities the same way.
    if (this.selected >= 0 && this.tab !== TAB_RUINS) {
      const dx = OVER.left + c.x * 2 - 2, dy = OVER.top + c.y * 2 - 1;
      drawKeyed(p, 30010, rect(64, 94, 74, 104), rect(dx, dy, dx + 10, dy + 10));
    }
    p.clip = all;

    // the city's name (the SCN record +4); the ruin pane writes its own
    if (this.tab !== TAB_RUINS) drawSunkenText(p, TITLE, c.name, 'Illuria', 36, 1);

    // the tabs (the current one pressed: art lifted from the original) and Done
    for (let i = 0; i < 4; i++) {
      if (i === this.tab) drawPaletteArt(p, kTabPressedArt[i]!, TABS[i]!.left, TABS[i]!.top);
      else drawT3DIconButton(p, TABS[i]!, 3300 + i, this.tab !== TAB_RUINS);
    }
    drawDefaultRing(p, DONE_OUTER);
    drawT3DButton(p, DONE_BTN, this.str(1000, 5, 'Done'));

    // the pane (View 3301 Info / 3302 Build / 3303 Production / 3304 Vectoring)
    if (this.tab === TAB_RUINS) drawSitePane(p, this.a, this.ctl, this.city);
    else if (this.tab === INFO_TAB) this.drawInfo(p, s, c);
    else if (this.tab === BUILD_TAB) this.drawBuild(p, s, c);
    else if (this.tab === VECTOR_TAB) this.drawVectoring(p, s, c, player);
    else {
    // View 3303: the CAPITAL banner when this city is any side's capital, in that side's colours
    for (let side = 0; side < 8; side++) {
      const cap = capitalXY(s, side);
      if (cap.x === c.x && cap.y === c.y) { this.drawCapitalBanner(p, side, PL + 8, PT + 50); break; }
    }
    drawSunkenText(p, rect(PL + 48, PT + 51, PL + 48 + 61, PT + 51 + 19), this.a.dat[760] ?? 'Current:', 'Illuria', 17, -2);
    const sel = this.selected;
    drawProdView(p, this.a, PL + 112, PT + 44, player, sel, w.units.length);
    const turns = sel >= 0 ? (this.a.dat[761] ?? '%dt').replace('%d', String(citySlotStat(s, w, this.city, sel, 1))) : '-';
    drawSunkenText(p, rect(PL + 151, PT + 51, PL + 151 + 100, PT + 51 + 19), turns, 'Illuria', 17, -2);
    this.types.forEach((t, i) => drawProdView(p, this.a, ARM[i]!.left, ARM[i]!.top, player, t, w.units.length));
    // the selected build item's ring is the WHITE one (ABITS owner-1 column), not the
    // player's colour (the golden cityprod_t1_full.png: white outer, lavender inner)
    if (sel >= 0) {
      const k = this.types.indexOf(sel);
      if (k >= 0) drawSelectedRing(p, this.a, ARM[k]!.left, ARM[k]!.top, player, sel, w.units.length);
    }
    drawT3DIconButton(p, STOP, 3310, sel >= 0);

    if (sel >= 0) {
      p.drawPicture(3300, BUILD_PICT.left + 1, BUILD_PICT.top + 1);
      drawT3DFrame(p, BUILD_PICT);
      drawSunkenText(p, rect(PL + 151, PT + 122, PL + 151 + 104, PT + 122 + 19), w.units[sel]?.name ?? '', 'Illuria', 17, -2);
      // FUN_1000ba58: the city's own slot stats (turns, cost, strength, moves)
      const lines: [string, number][] = [['Time: ', 1], ['Cost: ', 2], ['Strength: ', 0], ['Move: ', 3]];
      lines.forEach(([label, which], k) => {
        const y = PT + 152 + 20 * k;
        drawSunkenText(p, rect(PL + 151, y, PL + 151 + 104, y + 19), label + citySlotStat(s, w, this.city, sel, which), 'Illuria', 17, -2);
      });
    }
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }

  private local(e: MouseEv): [number, number] { return [e.x - CITY_CONTENT.left, e.y - CITY_CONTENT.top]; }

  /** The window asks through a modal (main.c AskText / AskYesNo inside ShowCityWindow's loop):
   *  the flow installs this to pose an AskWindow and resolve with its answer. */
  ask: ((lines: string[], name?: string) => Promise<{ yes: boolean; text?: string }>) | null = null;
  private showNearest(x: number, y: number): void {
    const best = nearestOwnCity(this.ctl, { x: Math.trunc((x - OVER.left) / 2), y: Math.trunc((y - OVER.top) / 2) });
    if (best < 0 || best === this.city) return;
    this.commit();                     // the original writes the choice as it is made
    this.city = best;
    this.reload();
    this.ctl.onChange();
  }

  /** Sends the window's choice when it differs from the shown own city's production. */
  private commit(): boolean {
    const s = this.ctl.state, c = s.cities[this.city]!;
    if (c.sType >= 2 || c.owner !== s.current || this.selected === c.production) return false;
    this.ctl.send({ type: 'setProduction', city: this.city, unitType: this.selected });
    return true;
  }

  /** main.c's vecState: 0 idle, 1 picking a vector target on the overview, 2 picking a new
   *  destination for armies in transit (the prompts swap, the overview click acts). */
  vecState = 0;

  /** Opens View 3310 Build Production over this window (installed by the flow). */
  openShop: ((city: number) => Promise<void>) | null = null;

  private async buildProduction(): Promise<void> {
    if (!this.openShop) return;
    await this.openShop(this.city);
    this.reload();
    this.ctl.onChange();
  }

  /** Build > Rename (PPC FUN_10025e44): View 3400 AskText, at most 15 characters; an empty
   *  answer or Cancel keeps the name. The name is UI state (the original writes sCityNames[]
   *  directly), so the window edits a clone through the controller's state field. */
  private async renameCity(): Promise<void> {
    if (!this.ask) return;
    const ans = await this.ask(['Rename City', 'Type the new name for', 'this city'], this.ctl.state.cities[this.city]!.name);
    const name = ans.yes ? (ans.text ?? '').trim() : '';
    if (name.length > 0) {
      const clone = structuredClone(this.ctl.state);
      clone.cities[this.city]!.name = name.slice(0, 15);
      this.ctl.state = clone;
    }
    this.ctl.onChange();
  }

  /** Build > Raze (PPC FUN_1004f388): only when the game option allows razing "always", the
   *  AskYesNo "raze <city>?", then the engine's raze command; the window closes without
   *  committing production (main.c: done = true, cancelled = true). */
  private async razeCity(): Promise<void> {
    const s = this.ctl.state, c = s.cities[this.city]!;
    if (!this.ask || s.options.razing !== 'always') return;
    const ans = await this.ask(['Raze City', 'Are you sure that you', 'want to', `raze ${c.name}?`, "You won't be popular!"]);
    if (!ans.yes) { this.ctl.onChange(); return; }
    this.ctl.send({ type: 'raze', city: this.city });
    this.razed = true;
    this.finish(false);
  }

  mouseDown(e: MouseEv): void {
    if (this.settled) return;
    const [x, y] = this.local(e);
    this.pressed = null;
    if (inside(DONE_BTN, x, y)) { this.pressed = { kind: 'done', i: 0 }; return; }
    if (this.selected >= 0 && inside(STOP, x, y)) { this.pressed = { kind: 'stop', i: 0 }; return; }
    const ti = TABS.findIndex(r => inside(r, x, y));
    if (ti >= 0) { if (this.tab !== TAB_RUINS && ti !== this.tab) this.pressed = { kind: 'tab', i: ti }; return; }
    const mine = this.ctl.state.cities[this.city]!.owner === this.ctl.state.current;
    // the Build pane's three buttons (main.c: bldR[0] Rename, bldR[1] Raze, bldR[2] Build Prod;
    // only for the player's own city)
    if (this.tab === BUILD_TAB && mine) {
      const bi = BLD.findIndex(r => inside(r, x, y));
      if (bi >= 0) { this.pressed = { kind: 'build', i: bi }; return; }
    }
    // the Vectoring pane (main.c: vToR toggles vecState 1, vDestR vecState 2 — only own cities
    // and with the guards; while a state is armed, a click on the overview picks the target)
    if (this.tab === VECTOR_TAB && mine) {
      if (this.selected >= 0 && inside(VTO, x, y)) { this.pressed = { kind: 'vto', i: 0 }; return; }
      if (this.vecState === 0 && this.incoming(this.ctl.state) > 0 && inside(VDEST, x, y)) { this.pressed = { kind: 'vdest', i: 0 }; return; }
      if (this.vecState !== 0 && inside(OVER, x, y)) { this.pressed = { kind: 'over', i: 0 }; return; }
      // See all: jump the view to the vectored-to city (main.c: a city window open on it)
      if (inside(VSEE, x, y)) { this.pressed = { kind: 'vsee', i: 0 }; return; }
    }
    // a click on the map of the Production or Vectoring pane moves the pane to the own city
    // nearest the click (PPC FUN_10048138 / FUN_100489cc)
    if ((this.tab === PROD_TAB || (this.tab === VECTOR_TAB && this.vecState === 0)) && inside(OVER, x, y)) {
      this.showNearest(x, y);
      return;
    }
    // a slot (TProdView) takes the press
    const si = ARM.findIndex((r, i) => i < this.types.length && inside(r, x, y));
    if (si >= 0 && this.selected !== this.types[si]) { this.selected = this.types[si]!; this.ctl.onChange(); }
  }

  mouseUp(e: MouseEv): void {
    const b = this.pressed;
    this.pressed = null;
    if (!b || e.cancelled || this.settled) return;
    const [x, y] = this.local(e);
    if (b.kind === 'done' && inside(DONE_BTN, x, y)) this.finish(true);
    else if (b.kind === 'stop' && inside(STOP, x, y)) { this.selected = -1; this.ctl.onChange(); }
    else if (b.kind === 'tab' && inside(TABS[b.i]!, x, y)) this.pickTab(b.i);
    else if (b.kind === 'build' && inside(BLD[b.i]!, x, y)) {
      // main.c: Rename -> ShowBuildProduction is bldR[2]; Raze -> bldR[1]; Build Prod -> bldR[2]
      if (b.i === 2) void this.buildProduction();
      else if (b.i === 0) void this.renameCity();
      else if (b.i === 1) void this.razeCity();
    }
    else if (b.kind === 'vto' && inside(VTO, x, y)) { this.vecState = this.vecState === 1 ? 0 : 1; this.ctl.onChange(); }
    else if (b.kind === 'vdest' && inside(VDEST, x, y)) { this.vecState = this.vecState === 2 ? 0 : 2; this.ctl.onChange(); }
    else if (b.kind === 'over' && inside(OVER, x, y)) this.pickVectorTarget(x, y);
    else if (b.kind === 'vsee' && inside(VSEE, x, y)) {
      // See all: the window jumps to the vectored-to city (the target's production view)
      const vt = this.ctl.state.cities[this.city]!.vector ?? -1;
      if (vt >= 0 && vt < this.ctl.state.cityCount) {
        this.city = vt;
        const t = this.ctl.state.cities[vt]!.production;
        this.selected = t >= 0 ? t : -1;
      }
      this.ctl.onChange();
    }
  }

  /** The overview click while vecState is armed (main.c PPC FUN_10048138): the player's city
   *  nearest the click — the clicked city itself cancels vectoring; a planted Standard closer
   *  than the nearest own city takes it (-2, at most 4 cities vectored there); an own city
   *  takes the vector when fewer than 4 point at it. vecState ends. */
  private pickVectorTarget(x: number, y: number): void {
    const s = this.ctl.state;
    const tx = Math.trunc((x - OVER.left) / 2), ty = Math.trunc((y - OVER.top) / 2);
    let best = -1, bd = Infinity;
    for (let ci = 0; ci < s.cityCount; ci++) {
      const c2 = s.cities[ci]!;
      if (c2.sType >= 2 || c2.owner !== s.current) continue;
      const dx = tx - c2.x, dy = ty - c2.y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = ci; }
    }
      if (best >= 0) {
        const bc = s.cities[best]!;
      const dcx = tx - bc.x, dcy = ty - bc.y;
      let target = best;
      const std = standardPlanted(s, s.current);
      if (std) {
        const dsx = tx - std.x, dsy = ty - std.y;
        if (dsx * dsx + dsy * dsy < dcx * dcx + dcy * dcy) target = VECTOR_STANDARD;
      }
      const clone = structuredClone(s);
      if (target === VECTOR_STANDARD) {
        const nstd = clone.cities.filter((cc, i) => i < clone.cityCount && cc.owner === s.current && cc.vector === VECTOR_STANDARD).length;
        if (nstd < 4) clone.cities[this.city]!.vector = VECTOR_STANDARD;
      } else if (best === this.city) {
        clone.cities[this.city]!.vector = -1;
      } else {
        const in4 = clone.cities.filter((cc, i) => i < clone.cityCount && cc.vector === best).length;
        if (in4 < 4) clone.cities[this.city]!.vector = best;
      }
      this.ctl.state = clone;
      }
    this.vecState = 0;
    this.ctl.onChange();
  }

  /** main.c ShowCityWindow's key handling: Return / Enter = Done, Escape cancels. */
  key(e: KeyEv): boolean {
    if (this.settled) return false;
    if (this.speed === 'original' && this.now() - this.opened < KEY_GUARD_MS) return true;
    if (e.mods.command) return false;
    if (e.key === 'Enter' || e.key === 'Return') { this.finish(true); return true; }
    if (e.key === 'Escape') { this.finish(false); return true; }
    return false;
  }
}
