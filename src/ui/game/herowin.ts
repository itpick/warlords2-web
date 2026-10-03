// The hero offer: View 3200 "A Hero!" (main.c ShowHeroHire; PPC FUN_10032a24 makes the offer, the
// engine's heroOfferCheck). A WDEF 128 variant 7 window (no frame, a soft shadow) over the game:
// the marble with View 3200's edge pictures, the overview in dialog mode, the portrait with the
// offer's lines, the name field (a MacApp TEditText), Male / Female, Hire and, on a paid offer,
// Don't Hire. The answer goes to the engine as answerHero (the caller sends it with `done`).
// The hero music (RINT11) and the THERO tutorial page are milestone 5; the allies notice ("And
// the hero brings N allies!", DAT 462/463) follows the hire (turn 2 on) and is the caller's.
import type { Port } from '../../gfx/port';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawSoftShadow, softShadowFrame } from '../../gfx/chrome';
import {
  CREAM, drawDefaultRing, drawEmbossedString, drawSunkenText, drawT3DButton, drawT3DRadio,
} from '../../gfx/controls';
import type { Assets } from '../../data/assets';
import type { HeroOffer } from '../../engine/state';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { speed as currentSpeed, type Speed } from '../speed';
import { CARET_TICKS, TextField } from '../textfield';
import { drawOverview, drawOverviewMarker } from './overview';
import type { GameController } from './controller';

const W = 504, H = 352;   // HIRE_WIN_W / HIRE_WIN_H
/** main.c ShowHeroHire: (1024 - 510) / 2, 20 + (748 - 358) / 3 on the 1024x768 desktop. */
export const HERO_CONTENT = rect(257, 150, 257 + W, 150 + H);

// View 3200 subviews (content coordinates)
const OVER = rect(20, 20, 20 + 224, 20 + 312);            // 'over'
const PICT = rect(258, 64, 258 + 226, 64 + 172);          // 'pict'
const NAME = rect(266, 241, 266 + 210, 241 + 22);         // 'name'
const HIRE_OUTER = rect(406, 307, 406 + 82, 307 + 29);    // 'hire' (with its 'outl' ring)
const HIRE_BTN = insetRect(HIRE_OUTER, 4, 4);
const DONT = rect(323, 311, 323 + 74, 311 + 21);          // 'dont'
const MALE = rect(296, 269, 296 + 75, 269 + 16);          // 'sex ' (268,295) + 'male' (1,1)
const FEMALE = rect(372, 269, 372 + 75, 269 + 16);        //                + 'fema' (1,77)
const TITLE = rect(245, 20, 245 + 252, 20 + 35);          // TSunkenText, TxSt 1005
/** The edge pictures of View 3200: [PICT, left, top, right, bottom]. */
const EDGES: [number, number, number, number, number][] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H]];
/** main.c ShowHeroHire: keys are ignored for the first 30 ticks after the window opens. */
const KEY_GUARD_MS = 30 * 1000 / 60;
const TICK_MS = 1000 / 60;

const inside = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;

/** main.c DrawT3DFrame — MacApp T3DFrameAdorner over the view: 0x4444 top row and left column,
 *  0xAAAA bottom row and right column, a black ring 1 px inside. The dark lines own both far
 *  corners (measured on hero_t1_full.png: 'pict' (740,214) and (515,385), 'name' (732,391) and
 *  (523,412) are 0x4444; main.c gives them to 0xAAAA). */
function drawT3DFrame(p: Port, v: Rect): void {
  p.rgbForeColor(0x4444, 0x4444, 0x4444);
  p.moveTo(v.left, v.bottom - 1); p.lineTo(v.left, v.top); p.lineTo(v.right - 1, v.top);
  p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
  p.moveTo(v.right - 1, v.top + 1); p.lineTo(v.right - 1, v.bottom - 1); p.lineTo(v.left + 1, v.bottom - 1);
  p.rgbForeColor(0, 0, 0);
  p.frameRect(insetRect(v, 1, 1));
}

/** main.c FormatHeroLine: %s = the city, %d = `num`. */
function formatHeroLine(fmt: string, city: string, num: number): string {
  return fmt.replace(/%([sd])/g, (_m, k: string) => (k === 's' ? city : String(num)));
}

export type HeroAnswer = { hire: boolean; name: string; female: boolean };
export type HeroWindowOptions = { speed?: Speed; now?: () => number };

export class HeroWindow implements Win {
  readonly name = 'hero';
  readonly layer = 'modal' as const;
  readonly done: Promise<HeroAnswer>;
  private settle!: (r: HeroAnswer) => void;
  private settled = false;
  private female: boolean;
  private readonly field: TextField;
  private readonly speed: Speed;
  private readonly now: () => number;
  private readonly opened: number;
  /** The button pressed (it acts on the release inside it, TrackControl). */
  private pressed: 'hire' | 'dont' | null = null;
  /** The caret's blink phase starts at the last edit or click (TEIdle). */
  private blinkFrom: number;
  private blinkTimer: ReturnType<typeof setTimeout> | null = null;
  private removedFlag = false;

  constructor(private readonly a: Assets, private readonly ctl: GameController, private readonly offer: HeroOffer, opts: HeroWindowOptions = {}) {
    this.done = new Promise(res => { this.settle = res; });
    this.female = offer.female;
    this.speed = opts.speed ?? currentSpeed();
    this.now = opts.now ?? (() => performance.now());
    this.opened = this.blinkFrom = this.now();
    // TENew, TESetText, TESetSelect(0, 32767), TEActivate: the default name selected
    this.field = new TextField(NAME, offer.name, 19);
    this.field.selectAll();
  }

  frame(): Rect { return softShadowFrame(HERO_CONTENT); }
  takesText(): boolean { return true; }

  private stopBlink(): void {
    if (this.blinkTimer) { clearTimeout(this.blinkTimer); this.blinkTimer = null; }
  }
  /** WindowManager.remove: the window is gone, by whatever path (the caret timer stops). */
  removed(): void { this.removedFlag = true; this.stopBlink(); }

  private finish(hire: boolean): void {
    if (this.settled) return;
    this.settled = true;
    this.stopBlink();
    // main.c ShowHeroHire: an emptied field keeps the offered name
    this.settle({ hire, name: this.field.text.length > 0 ? this.field.text : this.offer.name, female: this.female });
  }

  /** The caret blinks on GetCaretTime while the selection is empty: redraw at each phase change. */
  private blink(): void {
    if (this.settled || this.removedFlag || this.blinkTimer || this.field.selStart !== this.field.selEnd) return;
    if (typeof setTimeout === 'undefined') return;
    const period = CARET_TICKS * TICK_MS;
    const wait = period - ((this.now() - this.blinkFrom) % period);
    this.blinkTimer = setTimeout(() => { this.blinkTimer = null; this.ctl.onChange(); this.blink(); }, wait);
  }

  // main.c ShowHeroHire (the needsRedraw block)
  draw(p: Port, _active = true): void {
    this.removedFlag = false;
    drawSoftShadow(p, HERO_CONTENT);
    p.origin = { x: HERO_CONTENT.left, y: HERO_CONTENT.top };
    const all = rect(0, 0, W, H);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    // the marble, then the edge pictures, each clipped to its strip
    p.clip = rect(7, 7, W - 7, H - 7);
    p.drawPicture(1001, 7, 7);
    for (const [id, l, t, r, b] of EDGES) {
      p.clip = rect(l, t, r, b);
      if (id !== 1008) { p.drawPicture(id, l, t); continue; }
      // PICT 1008's top corner: the triangle above its diagonal is outside the picture's clip
      // region (converted as (0xCF,0xFF,0xFF) fill), so PICT 1004 shows there (hero_t1_full.png (497..502, 0..5))
      const pic = this.a.pict(1008), saved = p.backColorIndex();
      p.copyBits(pic, rect(0, 7, pic.width, pic.height), rect(l, 7, l + pic.width, pic.height), 'copy', c => p.clut.color2Index(c));
      p.backIndex(p.clut.color2Index([0xcf, 0xff, 0xff]));
      p.copyBits(pic, rect(0, 0, pic.width, 7), rect(l, 0, l + pic.width, 7), 'transparent', c => p.clut.color2Index(c));
      p.backIndex(saved);
    }
    p.clip = all;

    // the overview with its T3DFrameAdorner (on the enclosing view, 'over' inset -1)
    drawT3DFrame(p, insetRect(OVER, -1, -1));
    drawOverview(p, this.ctl, OVER.left, OVER.top, 'dialog');
    // PPC FUN_1003442c: the knight at the offer's city (FUN_10061980(cityX, cityY, 1))
    const oc = this.ctl.state.cities[this.offer.city];
    if (oc) drawOverviewMarker(p, OVER.left, OVER.top, oc.x, oc.y, 1);
    p.clip = all;

    drawSunkenText(p, TITLE, this.str(3200, 1, 'A Hero!'), 'Illuria', 36, 1);

    // the portrait inset by 1 in 'pict', its frame, and the offer's lines over it (TxSt 1015)
    p.drawPicture(this.female ? 3201 : 3200, PICT.left + 1, PICT.top + 1);
    drawT3DFrame(p, PICT);
    const s = this.ctl.state, o = this.offer;
    const city = s.cities[o.city]?.name ?? '';
    const gold = s.players[o.player]?.gold ?? 0;
    const base = (this.female ? 472 : 464) + (o.initial ? 0 : 4);
    for (let li = 0; li < 4; li++) {
      // paid offer: line 2 "You have %d gold to spend.", the others the cost
      const line = formatHeroLine(this.a.dat[base + li] ?? '', city, li === 2 ? gold : o.cost);
      if (line === '') continue;
      const y = PICT.top + 90 + 16 * li;
      drawSunkenText(p, rect(PICT.left + 1, y, PICT.left + 1 + 224, y + 16), line, 'Illuria', 17, 1);
    }

    // the name field: T3DFrameAdorner, a white inner frame, then TextEdit
    drawT3DFrame(p, NAME);
    p.rgbForeColor(0xffff, 0xffff, 0xffff);
    p.frameRect(insetRect(NAME, 2, 2));
    const period = CARET_TICKS * TICK_MS;
    this.field.draw(p, Math.floor((this.now() - this.blinkFrom) / period) % 2 === 0);
    p.clip = all;

    // Male / Female (TxSt 1009: Chicago 12, cream, embossed)
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    drawT3DRadio(p, MALE.left, MALE.top, !this.female);
    drawEmbossedString(p, this.str(3021, 21, 'Male'), MALE.left + 17, MALE.top + 11, CREAM);
    drawT3DRadio(p, FEMALE.left, FEMALE.top, this.female);
    drawEmbossedString(p, this.str(3021, 22, 'Female'), FEMALE.left + 17, FEMALE.top + 11, CREAM);

    // Hire (the default, ringed) and Don't Hire (paid offers only)
    drawDefaultRing(p, HIRE_OUTER);
    drawT3DButton(p, HIRE_BTN, this.str(3200, 4, 'Hire'));
    if (!o.initial) drawT3DButton(p, DONT, this.str(3200, 5, 'Don’t Hire'));

    p.origin = { x: 0, y: 0 }; p.clip = null;
    this.blink();
  }

  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }

  private local(e: MouseEv): [number, number] { return [e.x - HERO_CONTENT.left, e.y - HERO_CONTENT.top]; }

  mouseDown(e: MouseEv): void {
    const [x, y] = this.local(e);
    this.pressed = null;
    if (inside(HIRE_BTN, x, y)) this.pressed = 'hire';
    else if (!this.offer.initial && inside(DONT, x, y)) this.pressed = 'dont';
    else if (inside(NAME, x, y)) { this.field.mouseDown(x, y); this.blinkFrom = this.now(); }
    else if ((inside(MALE, x, y) && this.female) || (inside(FEMALE, x, y) && !this.female)) {
      this.female = !this.female;   // swaps the portrait and the offer's lines
    }
  }

  mouseUp(e: MouseEv): void {
    const b = this.pressed;
    this.pressed = null;
    if (!b || e.cancelled) return;
    const [x, y] = this.local(e);
    if (b === 'hire' && inside(HIRE_BTN, x, y)) this.finish(true);
    else if (b === 'dont' && inside(DONT, x, y)) this.finish(false);
  }

  /** main.c ShowHeroHire's key handling. */
  key(e: KeyEv): boolean {
    if (this.settled) return false;
    // keys are ignored for the first 30 ticks (fast mode has no guard; it is a pacing pause)
    if (this.speed === 'original' && this.now() - this.opened < KEY_GUARD_MS) return true;
    // MacApp modal: command keys go to the (disabled) menus, never into the field; Cmd-. is the
    // cancel key ('dont', paid offers only)
    if (e.mods.command) {
      if (e.key === '.' && !this.offer.initial) { this.finish(false); return true; }
      return false;
    }
    if (e.key === 'Enter' || e.key === 'Return') { this.finish(true); return true; }
    if (e.key === 'Escape') {
      if (!this.offer.initial) this.finish(false);
      return true;
    }
    const used = this.field.key(e);
    if (used) this.blinkFrom = this.now();
    return used;
  }
}
