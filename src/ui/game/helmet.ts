// The talking head: the helmet advisor who says "prepare thyself" at Begin Game. main.c
// HelmetVoice (32005-32075): PICT 1050 (309x431, the helmet on the desktop's green) keyed
// onto the bare screen at (357,124), clipped to 'Rgn ' 1001 "Talking head"; the eyes blink
// from PICT 1051 (three 47-row frames at (78,246), 158 wide) while the voice line plays on
// the voice channel; then 18 ticks more (Wait(6)) and the head goes.
//
// On the web it is not a window (the original sets the WMgr port and clips, drawing on the
// bare screen under no window): the app draws it in App.render after the WM and before the
// menu bar, and the flow drives it (show -> show -> hide). The blink runs on its own cadence
// read from the clock (the original's WaitNextEvent loop), so the render loop does not tick it.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';

/** main.c HelmetVoice's X, Y. */
export const HELM_X = 357, HELM_Y = 124;
/** PICT 1050. */
export const HELM_W = 309, HELM_H = 431;
/** The blink frames of PICT 1051: source rows, drawn at X+78, Y+246, 158x47 (main.c's
 *  rows[4] = {47, 94, 47, 0}). */
export const BLINK_ROWS = [47, 94, 47, 0] as const;
export const BLINK_X = 78, BLINK_Y = 246, BLINK_W = 158, BLINK_H = 47;
/** The blink counter's roll: HelmetVoice's Dice(1,30,10) (main.c:32045) — 10..40. The
 *  counter starts there and the first blink comes (40 - roll) loop bumps later. */
export const blinkCycleTicks = (n: number): number => n;
/** Frames advance every 6 ticks (main.c's Wait(2) = 6/60 s each between the four frames). */
export const BLINK_FRAME_TICKS = 6;
/** The HelmetVoice loop bumps the blink counter once per 3 ticks (its WaitNextEvent(3)
 *  gate, main.c:32053-32056). */
export const BLINK_LOOP_TICKS = 3;
/** The head lingers 18 ticks after the voice ends (main.c's Wait(6) = 18/60 s). */
export const AFTER_TICKS = 18;
/** A tick, HelmetVoice's clock (the flow's). */
export const TICK_MS = 1000 / 60;

/** The region's scanline spans, assets/data/rgn1001.json (tools/convert.py extracted
 *  'Rgn ' 1001 "Talking head"; its IoU against PICT 1050's ink is 0.999). Rows are the
 *  region's own 431, each a list of [left, right) in picture coordinates. */
type Rgn = { bbox: [number, number, number, number]; rows: Record<string, [number, number][]> };
let rgn: Rgn | null = null;

/** Loads the region (the app's asset fetcher; tests may pass a parsed object). */
export function loadRgn(json: unknown): void {
  rgn = json as Rgn;
}

/** True when picture-space (x, y) is inside the silhouette: the clip the original gets
 *  from SetClip(OffsetRgn(maskRgn, X, Y)). */
export function rgnInside(x: number, y: number): boolean {
  if (!rgn) return true;                      // no region asset: the PICT's own bounds
  const row = rgn.rows[String(y)] ?? [];
  for (const [l, r] of row) if (x >= l && x < r) return true;
  return false;
}

/** The helmet's screen rect (the region's bbox placed at X, Y): what a test paints over. */
export function helmetRect() {
  return rect(HELM_X, HELM_Y, HELM_X + HELM_W, HELM_Y + HELM_H);
}

export type HelmetState = {
  /** The head is up. */
  showing: boolean;
  /** Ticks since it came up (drives the blink cycle's first blink). */
  tick: number;
  /** The blink counter rolled at the line's call: HelmetVoice's Dice(1,30,10). */
  cycle: number;
  /** Ticks left of the linger after the voice ended (-1 while the voice plays). */
  after: number;
  /** The voice's length in ticks (the flow sizes it from the audio buffer). */
  voiceTicks: number;
  /** The screen point the head is centred on; the original's fixed spot without one. */
  at?: { x: number; y: number };
};

/** The left (or top) edge of a span centred on `c` and kept inside `0..limit`; a span larger
 *  than the screen is centred on the screen. */
export const onScreen = (c: number, size: number, limit: number): number =>
  size >= limit ? Math.trunc((limit - size) / 2) : Math.max(0, Math.min(limit - size, Math.round(c - size / 2)));

/** A window's content moved so that its frame is centred on the screen point `at` and stays on
 *  the screen. */
export function centredContent(content: Rect, frame: Rect, at: { x: number; y: number }, screen: { width: number; height: number }): Rect {
  const w = content.right - content.left, h = content.bottom - content.top;
  const left = onScreen(at.x, frame.right - frame.left, screen.width) + content.left - frame.left;
  const top = onScreen(at.y, frame.bottom - frame.top, screen.height) + content.top - frame.top;
  return rect(left, top, left + w, top + h);
}

export type HelmetDeps = {
  /** PICT 1050 / 1051 (the app's assets). */
  head: () => import('../../gfx/bitmap').Bitmap;
  blink: () => import('../../gfx/bitmap').Bitmap;
};

/** The state one app owns (the module-less way: App constructs Helmet with it). */
export function newHelmetState(cycle: number, voiceTicks = 0): HelmetState {
  return { showing: false, tick: 0, cycle, after: -1, voiceTicks };
}

/** The blink frame index to draw, -1 = none yet (the eyes open: the head PICT has them).
 *  main.c: cnt = Dice(1,30,10) (10..40); the loop bumps cnt once per 3 ticks (its
 *  WaitNextEvent(3) gate) and blinks when ++cnt > 40, so the first blink lands
 *  (40 - cycle) bumps after the head is up. The web folds the loop's 3 ticks in: the
 *  frames then step every 6 ticks through rows[0..3] and wrap (open, close, open). */
export function blinkFrame(st: HelmetState, nowTick: number): number {
  if (!st.showing || st.after >= 0) return -1;
  const t = nowTick - st.tick;
  const firstBlink = (40 - st.cycle) * BLINK_LOOP_TICKS;
  if (t < firstBlink) return -1;
  const k = Math.floor((t - firstBlink) / BLINK_FRAME_TICKS);
  return k % 4;                                // rows repeat: open, closing, closed, opening
}


/** The blink frame's source band in PICT 1051 (the source y: rows[k] of main.c's {47,94,47,0}). */
export function blinkSrcRow(k: number): number {
  return BLINK_ROWS[k]!;
}

/** HelmetVoice's tick clock: `n` ticks in ms (through the flow's pause, so fast speed
 *  skips the waits the way it skips the original's). */
export function helmetTickMs(ticks: number): number {
  return ticks * TICK_MS;
}

/** The voice's length in ticks (HelmetVoice loops until the channel idles, main.c:32050;
 *  the web reads the decoded buffer's seconds). */
export function voiceSecondsToTicks(seconds: number): number {
  return Math.ceil((seconds * 1000) / TICK_MS);
}

/** GWorldKeyColor (main.c:18112): each GWorld's key colour is its own pixel (0,0). */
function keyOf(b: import('../../gfx/bitmap').Bitmap): [number, number, number] {
  return [b.rgba[0]!, b.rgba[1]!, b.rgba[2]!];
}

/** Draws the helmet on `p` in screen coordinates (the app calls it after the WM, before
 *  the menu bar — the original draws on the WMgr port with no window over the desktop).
 *  Pixels of the picture's own key colour stay out (BlitKeyedColor's CopyBits mode 36),
 *  and everything is clipped to 'Rgn ' 1001 (the SetClip of main.c:32038). */
export function drawHelmet(p: Port, st: HelmetState, deps: HelmetDeps, nowTick: number): void {
  if (!st.showing) return;
  const head = deps.head();
  const key = keyOf(head);
  // over the starting city when the flow says where (kept on the screen), else the original's spot
  const at = st.at;
  const x0 = at ? onScreen(at.x, HELM_W, p.width) : HELM_X, y0 = at ? onScreen(at.y, HELM_H, p.height) : HELM_Y;
  for (let y = 0; y < HELM_H; y++) {
    for (let x = 0; x < HELM_W; x++) {
      if (!rgnInside(x, y)) continue;
      const o = (y * head.width + x) * 4;
      if (head.rgba[o] === key[0] && head.rgba[o + 1] === key[1] && head.rgba[o + 2] === key[2]) continue;
      const c: [number, number, number] = [head.rgba[o]!, head.rgba[o + 1]!, head.rgba[o + 2]!];
      p.setCPixel(x0 + x, y0 + y, p.clut.color2Index(c));
    }
  }
  const k = blinkFrame(st, nowTick);
  if (k >= 0) {
    const b = deps.blink();
    const bk = keyOf(b);
    const sy = blinkSrcRow(k);
    for (let y = 0; y < BLINK_H; y++) {
      for (let x = 0; x < BLINK_W; x++) {
        if (!rgnInside(BLINK_X + x, BLINK_Y + y)) continue;
        const o = ((sy + y) * b.width + x) * 4;
        if (b.rgba[o] === bk[0] && b.rgba[o + 1] === bk[1] && b.rgba[o + 2] === bk[2]) continue;
        const c: [number, number, number] = [b.rgba[o]!, b.rgba[o + 1]!, b.rgba[o + 2]!];
        p.setCPixel(x0 + BLINK_X + x, y0 + BLINK_Y + y, p.clut.color2Index(c));
      }
    }
  }
}

// --- the state rides the WindowManager (the head is a screen element, not a window) ---

declare module '../wm' {
  interface WindowManager {
    /** The talking head while a voice line runs (null after it), drawn by App.render. */
    helmet: HelmetState | null;
  }
}

/** HelmetVoice's draw (main.c:32035-32046): the head goes up at (357,124) with the blink
 *  counter the call rolled. `voiceTicks` sizes the show window (the flow passes the audio
 *  buffer's length); the flow's await still measures the real voice. */
export function showHelmet(wm: { helmet: HelmetState | null }, cycle: number, voiceTicks: number, at?: { x: number; y: number }): void {
  wm.helmet = { showing: true, tick: 0, cycle, after: -1, voiceTicks, ...(at ? { at } : {}) };
}

/** HelmetVoice's PaintBehind (main.c:32071): the head goes; the desktop repaints under it
 *  (the app's render redraws everything anyway). */
export function hideHelmet(wm: { helmet: HelmetState | null }): void {
  wm.helmet = null;
}
