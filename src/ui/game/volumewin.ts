// Game > Sound Volumes… (command 1908, main.c ShowSoundVolumesDialog, PPC FUN_10074f40):
// a plainDBox at (200,140) sized 280x220 with the three sliders Master Volume / Sound
// Effects / Music. Each track is (20, y+8)-(220, y+22) (y = 52 + i*44): a 0xAAAA rounded
// well, the fill 0x4444,0x8888,0xFFFF, 20px per step of the 0..10 value, the number at
// x 228. "Drag sliders to adjust volume" (STR_MISC 75) in grey at (50,175), OK at
// (105,185)-(175,207). A click in a track sets the slider at once (the music's
// TuneSetVolume applied live, main.c:20780); Return / Enter / Escape close like the
// original's keyDown, and every value is live on the audio modules while the dialog is up.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import type { Assets } from '../../data/assets';
import { setVolumes, volumes, type Volumes } from '../../audio';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';

const W = 280, H = 220;
const TRACK = { left: 20, right: 220, top: 8, bottom: 22 };   // relative to each row's y
const ROW0 = 52, ROW_PITCH = 44, PX_PER_STEP = 20;
const OK_BTN = rect(105, 185, 175, 207);
const LABELS: Array<keyof Volumes> = ['master', 'effects', 'music'];
const LABEL_TEXT = ['Master Volume', 'Sound Effects', 'Music'];
/** The dialog's title, from the Game menu's own item (STR_COMMON_BUTTONS 5 in the original). */
export function soundVolumesTitle(a: Assets): string {
  const game = a.menus.find(m => m.id === 9);
  return game?.items.find(it => it.command === 1908)?.text?.replace(/…$/, '') ?? 'Sound Volumes';
}

/** The track columns 20..219 map a click to (x-20)/20 like main.c:20771 — but the original's
 *  PtInRect test uses `<= 220` (mp.h <= 220), so the well's frame column still hits and
 *  trunc((220-20)/20) = 10: the full right end is clickable. */
const TRACK_RIGHT_INCLUSIVE = 220;

export class SoundVolumesWindow implements Win {
  readonly name = 'volumes';
  readonly layer = 'modal' as const;
  readonly closed: Promise<void>;
  readonly content: Rect;
  private settle!: () => void;
  private settled = false;

  constructor(private readonly a: Assets) {
    this.closed = new Promise(res => { this.settle = res; });
    // main.c NewCWindow(NULL, winRect at (200,140)): the original pins the dialog there,
    // the replica's other dialogs centre (placeDialog); the original's spot wins.
    this.content = rect(200, 140, 200 + W, 140 + H);
  }

  frame(): Rect { return this.content; }

  draw(p: Port, _active = true): void {
    p.origin = { x: this.content.left, y: this.content.top };
    p.clip = rect(0, 0, W, H);
    // plainDBox: the 1-px frame, then the dialog's 0xDDDD face (main.c's bg)
    p.rgbForeColor(0, 0, 0);
    p.frameRect(rect(0, 0, W, H));
    p.rgbForeColor(0xdddd, 0xdddd, 0xdddd);
    p.paintRect(rect(1, 1, W - 1, H - 1));
    p.penSize(1, 1);

    // Title "Sound Volumes" (STR_COMMON_BUTTONS 5): the original's Geneva 14 bold at
    // (65,24) — the replica's strikes carry Geneva 9/10/12, so the 12 draws (bold, 1:1
    // glyphs); the position is the original's.
    p.textFont('Geneva'); p.textSize(12); p.textFace(1);
    p.rgbForeColor(0, 0, 0);
    p.moveTo(65, 24);
    p.drawString(soundVolumesTitle(this.a));

    // The three sliders (the original's vals[] point at the globals: reads are live)
    for (let i = 0; i < 3; i++) {
      const y = ROW0 + i * ROW_PITCH;
      const val = volumes()[LABELS[i]!];
      p.textFont('Geneva'); p.textSize(9); p.textFace(0);
      p.rgbForeColor(0, 0, 0);
      p.moveTo(20, y);
      p.drawString(LABEL_TEXT[i]!);

      // the track: 0xAAAA rounded well, black frame, the fill to val*20 px
      const t = rect(TRACK.left, y + TRACK.top, TRACK.right, y + TRACK.bottom);
      p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
      p.paintRoundRect(t, 6, 6);
      p.rgbForeColor(0, 0, 0);
      p.frameRoundRect(t, 6, 6);
      if (val > 0) {
        p.rgbForeColor(0x4444, 0x8888, 0xffff);
        p.paintRoundRect(rect(20, y + TRACK.top, 20 + val * PX_PER_STEP, y + TRACK.bottom), 6, 6);
      }

      // the value at x 228, baseline y+19 (NumToString at (228, y+19))
      p.rgbForeColor(0, 0, 0);
      p.moveTo(228, y + 19);
      p.drawString(String(val));
    }

    // the grey hint line (STR_MISC 75) at (50,175) — the original's TextSize(8) note in
    // the captured Geneva 9 (the small strike)
    p.textFont('Geneva'); p.textSize(9); p.textFace(0);
    p.rgbForeColor(0x6666, 0x6666, 0x6666);
    p.moveTo(50, 175);
    p.drawString('Drag sliders to adjust volume');

    // OK: the 0xCCCC rounded button, black frame, bold label centred at (126,201)
    p.rgbForeColor(0xcccc, 0xcccc, 0xcccc);
    p.paintRoundRect(OK_BTN, 8, 8);
    p.rgbForeColor(0, 0, 0);
    p.frameRoundRect(OK_BTN, 8, 8);
    p.textFont('Geneva'); p.textSize(12); p.textFace(1);
    p.moveTo(126, 201);
    p.drawString('OK');
    p.origin = { x: 0, y: 0 };
    p.clip = null;
  }

  private inTrack(e: MouseEv): number | null {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    for (let i = 0; i < 3; i++) {
      const ry = ROW0 + i * ROW_PITCH;
      if (y >= ry + TRACK.top && y < ry + TRACK.bottom && x >= TRACK.left && x <= TRACK_RIGHT_INCLUSIVE) {
        return i;
      }
    }
    return null;
  }

  /** The slider a click in track i lands on: (x - 20) / 20 clamped to 0..10 (main.c:20771). */
  private valueFor(i: number, e: MouseEv): number {
    const x = e.x - this.content.left;
    return Math.min(10, Math.max(0, Math.trunc((x - TRACK.left) / PX_PER_STEP)));
  }

  mouseDown(e: MouseEv): void {
    const i = this.inTrack(e);
    if (i === null) {
      const x = e.x - this.content.left, y = e.y - this.content.top;
      if (x >= OK_BTN.left && x < OK_BTN.right && y >= OK_BTN.top && y < OK_BTN.bottom) this.finish();
      return;
    }
    this.apply(i, this.valueFor(i, e));
    this.dragRow = i;
  }

  /** The row a press started on, for the drag (the original only samples mouseDowns, but the
   *  hint says drag; a press-move-release rounds to the pointer each move). */
  private dragRow: number | null = null;

  private apply(i: number, val: number): void {
    setVolumes({ [LABELS[i]!]: val });   // live: the audio modules read it on the very next play
  }

  mouseMove(e: MouseEv, down: boolean): void {
    if (!down || this.dragRow === null) return;
    this.apply(this.dragRow, this.valueFor(this.dragRow, e));
  }

  mouseUp(_e: MouseEv): void { this.dragRow = null; }

  key(e: KeyEv): boolean {
    // Return / Enter / Escape close (main.c's keyDown on \r, 3, 27)
    if (e.key === 'Return' || e.key === 'Enter' || e.key === 'Escape') { this.finish(); return true; }
    return true;   // a modal dialog: every key is taken
  }

  private finish(): void {
    if (this.settled) return;
    this.settled = true;
    this.settle();
  }
}
