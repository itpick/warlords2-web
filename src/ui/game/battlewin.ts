// View 4400 (main.c ShowBattle, FUN_10031594). altDBox placement, not placeDialog.
// Shields are PICT 30011, source (side*32, 0) 32x36, keyed on the sheet's bottom-right
// (the first shield's outline owns (0,0); neutral is plate 8). Not PICT 30023 or 30024.
import type { Port } from '../../gfx/port';
import { insetRect, rect, type Rect } from '../../gfx/bitmap';
import { altDBoxFrame, drawAltDBox } from '../../gfx/chrome';
import { drawSunkenText, drawT3DFrame } from '../../gfx/controls';
import { drawArmySprite, drawKeyed } from '../../gfx/sprites';
import type { Assets } from '../../data/assets';
import type { GameEvent } from '../../engine/commands';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';
import { speed as currentSpeed, type Speed } from '../speed';
import { formatLine } from './dialogs';

const W = 320;
const BASE_H = 312;
const SHIELD = 30011;
const BOOM = 30010;
const DEF_Y = [26, 56, 86, 116];

export type BattleEvent = Extract<GameEvent, { type: 'battle' }>;

/** What the window is showing. `fast` speed is `result` from the first draw. */
export type BattlePhase =
  | { kind: 'units' }
  | { kind: 'boom'; kill: number }
  | { kind: 'gap'; kill: number }
  | { kind: 'result' };

/** FUN_1002cfbc: a human attack holds PICT 10003 for 123 ticks before the window. Fast skips it.
 *  Computer attacks get no hold. There is no WAR golden. */
export function warIntro(human: boolean, speed: Speed): { pict: 10003; ticks: 123 } | null {
  if (!human || speed === 'fast') return null;
  return { pict: 10003, ticks: 123 };
}

const rowsOf = (n: number): number => n <= 0 ? 0 : Math.ceil(n / 8);

/** A full row of 8 is x = 50 + 32*i. A shorter row is centred. */
function slotX(i: number, n: number): number {
  const row = Math.trunc(i / 8), k = i % 8;
  const m = Math.min(8, n - row * 8);
  return m >= 8 ? 50 + 32 * k : 178 - 16 * m + 32 * k;
}

export class BattleWindow implements Win {
  readonly name = 'battle';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  private settle!: () => void;
  private settled = false;
  private tick = 0;
  /** Tick of the click or key that cuts the current wait. Later waits are 10 then 15. */
  private aborted: number | null = null;
  private readonly speed: Speed;
  private readonly extra: number;
  private readonly height: number;

  constructor(
    private readonly a: Assets,
    private readonly ev: BattleEvent,
    opts: { speed?: Speed; now?: () => number } = {},
  ) {
    this.speed = opts.speed ?? currentSpeed();
    this.closed = new Promise(res => { this.settle = res; });
    const rows = rowsOf(ev.defSprites.length);
    this.extra = Math.max(0, rows - 4) * 30;
    this.height = BASE_H + this.extra;
    // altDBox, not NewMacAppWindow: (sw-(w+4))/2+1, menu + (sh-menu-(h+4))/3+1.
    // battle_c09.png has the port at (351, 165); placeDialog(320, 312) is (349, 163).
    const x = Math.trunc((1024 - (W + 4)) / 2) + 1;
    const y = 20 + Math.trunc((768 - 20 - (this.height + 4)) / 3) + 1;
    this.content = rect(x, y, x + W, y + this.height);
  }

  frame(): Rect { return altDBoxFrame(this.content); }

  /** Advance the kill clock by `ticks` (1 tick = 1/60 s). Fast speed ignores it. */
  elapse(ticks: number): void { this.tick += ticks; }

  phase(): BattlePhase {
    if (this.speed === 'fast') return { kind: 'result' };
    const kills = this.ev.kills;
    if (kills.length === 0) return { kind: 'result' };
    let t = 0;
    let sped = false;
    const wait = (long: number, short: number): boolean => {
      const dur = sped ? short : long;
      let end = t + dur;
      const cut = !sped && this.aborted != null && this.aborted >= t && this.aborted < end;
      if (cut) end = this.aborted!;
      if (this.tick < end) return true;
      if (cut || (this.aborted != null && this.aborted <= t)) sped = true;
      t = end;
      return false;
    };
    if (wait(25, 25)) return { kind: 'units' };
    for (let i = 0; i < kills.length; i++) {
      if (wait(25, 10)) return { kind: 'boom', kill: i };
      if (wait(40, 15)) return { kind: 'gap', kill: i };
    }
    return { kind: 'result' };
  }

  draw(p: Port, _active = true): void {
    const h = this.height, ph = this.phase();
    drawAltDBox(p, this.content);
    p.origin = { x: this.content.left, y: this.content.top };
    // ShowBattle draws PICT 1001 at (-20,-10) across the whole port. The city window's edge
    // picts are not part of this window (battle_c09.png is marble to the port edge).
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.clip = rect(0, 0, W, h);
    p.drawPicture(1001, -20, -10);
    p.clip = rect(0, 0, W, h);
    const defN = this.ev.defSprites.length, attN = this.ev.attSprites.length;
    const defRows = rowsOf(defN);
    if (defRows > 0) this.band(p, 19, 50 + (defRows - 1) * 30);
    if (attN > 0) this.band(p, 179 + this.extra, 50);
    this.shield(p, this.ev.defSide, 16, 26);
    this.shield(p, this.ev.attSide, 16, 186 + this.extra);
    this.side(p, 0, this.ev.defSprites, this.ev.defSide, ph);
    this.side(p, 1, this.ev.attSprites, this.ev.attSide, ph);
    if (ph.kind === 'result') {
      const lines = [251 + this.extra, 271 + this.extra];
      this.ev.lines.forEach((line, i) => {
        if (!line) return;
        const y = lines[i]!;
        const s = formatLine(this.a.dat[line.dat] ?? '', line.name, line.n);
        if (!s) return;
        drawSunkenText(p, rect(0, y, W, y + 19), s, 'Illuria', 17, 1);
      });
    }
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  /** main.c DrawBattleBand: T3D frame around (9, top) 302 wide, grey 0xCCCC inset 2. */
  private band(p: Port, top: number, height: number): void {
    const b = rect(9, top, 9 + 302, top + height);
    drawT3DFrame(p, b);
    p.rgbForeColor(0xcccc, 0xcccc, 0xcccc);
    p.paintRect(insetRect(b, 2, 2));
  }

  /** FUN_10031594: plate `side` (0x0F and anything outside 0..8 → 8), 32×36 at the view. */
  private shield(p: Port, side: number, x: number, y: number): void {
    const plate = side >= 0 && side <= 8 ? side : 8;
    const pic = p.pictures(SHIELD);
    const o = ((pic.height - 1) * pic.width + (pic.width - 1)) * 4;
    const saved = p.backColorIndex();
    p.foreIndex(0xff);
    p.backIndex(p.clut.color2Index([pic.rgba[o]!, pic.rgba[o + 1]!, pic.rgba[o + 2]!]));
    const sx = plate * 32;
    p.copyBits(pic, rect(sx, 0, sx + 32, 36), rect(x, y, x + 32, y + 36), 'transparent', c => p.clut.color2Index(c));
    p.backIndex(saved);
  }

  private side(p: Port, side: 0 | 1, sprites: number[], owner: number, ph: BattlePhase): void {
    const removed = this.deathsDone(side, ph);
    const boom = ph.kind === 'boom' && this.ev.kills[ph.kill]?.side === side ? removed : -1;
    const n = sprites.length;
    for (let i = 0; i < n; i++) {
      if (i < removed) continue;
      const x = slotX(i, n);
      const y = this.slotY(side, i);
      if (i === boom) {
        drawKeyed(p, BOOM, rect(32, 0, 64, 29), rect(x, y, x + 32, y + 29));
        continue;
      }
      // main.c DrawArmySpriteAt, not the production ring. battle_c09.png has the bare sprite.
      drawArmySprite(p, this.a, owner, sprites[i]!, x, y + 4);
    }
  }

  private slotY(side: 0 | 1, i: number): number {
    if (side === 1) return 186 + this.extra;
    const row = Math.trunc(i / 8);
    return (DEF_Y[row] ?? 26 + 30 * row);
  }

  /** Kills of `side` already painted out. The exploding slot is not counted. */
  private deathsDone(side: 0 | 1, ph: BattlePhase): number {
    const done = ph.kind === 'units' ? 0
      : ph.kind === 'boom' ? ph.kill
      : ph.kind === 'gap' ? ph.kill + 1
      : this.ev.kills.length;
    let n = 0;
    for (let i = 0; i < done; i++) if (this.ev.kills[i]!.side === side) n++;
    return n;
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.settle();
  }

  /** A computer attacker's window closes on its own (main.c ShowBattle: BattleWait(50) after the
   *  result lines, no click). */
  close(): void { this.finish(); }

  mouseDown(_e: MouseEv): void { this.press(); }
  key(_e: KeyEv): boolean { this.press(); return true; }

  private press(): void {
    if (this.phase().kind === 'result') this.finish();
    else if (this.aborted == null) this.aborted = this.tick;
  }
}
