// Edit Options (View 3021 "Game Options"), transliterated from the C remake's ShowEditOptions
// ($DEC/src/main.c:9555-9740). Saving and deleting named settings is not built there either:
// 'Delete Setting' is dimmed and 'Create New Setting' does nothing.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import {
  drawT3DButton, drawT3DButtonDisabled, drawT3DCluster, drawT3DRadio, drawT3DCheckBox, drawSunkenText,
  drawEmbossedString, drawDefaultRing, drawInactiveVScrollBar, CREAM,
} from '../gfx/controls';
import type { Assets } from '../data/assets';
import { PRESETS, matchPreset, type Options } from '../engine/setup';
import { drawAltDBox, altDBoxFrame } from '../gfx/chrome';
import { MBAR_HEIGHT } from './menubar';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';
import { drawMarble, type MarbleEdge } from './game/dialogs';

const W = 512, H = 352;
const EDGES: MarbleEdge[] = [
  [1004, 0, 0, W, 7], [1005, 0, 7, 7, H], [1006, 0, H - 7, W, H], [1008, W - 7, 0, W, H],
];
const PRESET_KEYS = ['beginner', 'intermediate', 'advanced'] as const;
const PRESET_NAMES = ['Beginner', 'Intermediate', 'Advanced'];
const NEUTRAL_LABELS = [4, 5, 6];       // STR# 3021: Average, Strong, Active
const RAZE_LABELS = [8, 9, 10];         // Always, On Capture, Never
const RAZE = ['always', 'onCapture', 'never'] as const;
type Flag = { [K in keyof Options]: Options[K] extends boolean ? K : never }[keyof Options];
/** [key, v, h, STR# 3021 index]: the 'affe' cluster at (73,194), 'nota' at (249,194). */
const CHECKS: [Flag, number, number, number][] = [
  ['quests', 164, 208, 3], ['viewEnemies', 185, 208, 12], ['hiddenMap', 206, 208, 13],
  ['diplomacy', 164, 344, 14], ['viewProduction', 185, 344, 15],
  ['intenseCombat', 271, 208, 18], ['militaryAdvisor', 292, 208, 20],
  ['quickStart', 271, 344, 19], ['randomTurns', 292, 344, 17],
];
const LIST = rect(20, 75, 158, 187);
const NAME = rect(18, 233, 175, 255);
const DELETE = rect(26, 200, 167, 220);
const NEW = rect(26, 267, 167, 287);
const CANCEL = rect(26, 300, 90, 320);
const OK = rect(99, 296, 171, 324);

const inR = (r: Rect, x: number, y: number) => x >= r.left && x < r.right && y >= r.top && y < r.bottom;
const radio = (col: number, i: number) => rect(col, 110 + 17 * i, col + 120, 126 + 17 * i);

export class EditOptionsScreen implements Win {
  readonly name = 'editoptions';
  readonly layer = 'modal' as const;
  private finish!: (o: Options | null) => void;
  private finished = false;
  /** The edited options on OK, null on Cancel. */
  readonly done: Promise<Options | null> = new Promise(res => { this.finish = res; });
  /** MacApp's alert position: a third of the way down ((253,150) at 1024x768). */
  readonly origin = { x: Math.trunc((1024 - (W + 2)) / 2) - 2, y: MBAR_HEIGHT + Math.trunc((768 - MBAR_HEIGHT - (H + 2)) / 3) - 1 };
  options: Options;

  constructor(private readonly a: Assets, options: Options) { this.options = { ...options }; }

  frame(): Rect {
    const { x, y } = this.origin;
    return altDBoxFrame(rect(x, y, x + W, y + H));
  }

  private str(i: number, fallback: string): string { return this.a.strings['3021']?.[i - 1] || fallback; }

  draw(p: Port): void {
    const { x: ox, y: oy } = this.origin, o = this.options;
    drawAltDBox(p, rect(ox, oy, ox + W, oy + H));
    p.origin = { x: ox, y: oy };
    drawMarble(p, W, H, EDGES);
    p.clip = rect(0, 0, W, H);
    drawSunkenText(p, rect(7, 21, W - 7, 61), this.str(11, 'Game Options'), 'Illuria', 36, 1);

    // the TScroller frame round the setting list
    const g = (v: number) => p.rgbForeColor(v, v, v);
    g(0x9696); p.frameRect(rect(14, 69, 179, 193));
    g(0); p.penSize(2, 2); p.frameRect(rect(15, 70, 178, 192)); p.penSize(1, 1);
    g(0x8888); p.moveTo(17, 190); p.lineTo(17, 72); p.lineTo(176, 72); p.moveTo(18, 190); p.lineTo(176, 190); p.lineTo(176, 73);
    g(0x6666); p.moveTo(18, 189); p.lineTo(18, 73); p.lineTo(175, 73);
    g(0xc0c0); p.moveTo(19, 189); p.lineTo(175, 189); p.lineTo(175, 74);
    g(0); p.frameRect(rect(19, 74, 175, 189));
    g(0xffff); p.paintRect(LIST);
    const match = PRESET_KEYS.indexOf(matchPreset(o) as typeof PRESET_KEYS[number]);
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    PRESET_NAMES.forEach((n, i) => {
      if (i === match) { p.rgbForeColor(0xdada, 0xdada, 0xffff); p.paintRect(rect(LIST.left, LIST.top + 18 * i, LIST.right, LIST.top + 18 * i + 18)); }
      g(0); p.moveTo(LIST.left + 3, LIST.top + 18 * i + 13); p.drawString(n);
    });
    drawInactiveVScrollBar(p, rect(158, 74, 174, 188));

    drawT3DButtonDisabled(p, DELETE, this.str(23, 'Delete Setting'));
    // the name field: a sunken bevel round a black-framed white box
    g(0x6666); p.moveTo(NAME.left, NAME.bottom - 2); p.lineTo(NAME.left, NAME.top); p.lineTo(NAME.right - 2, NAME.top);
    g(0xc0c0); p.moveTo(NAME.left + 1, NAME.bottom - 1); p.lineTo(NAME.right - 1, NAME.bottom - 1); p.lineTo(NAME.right - 1, NAME.top + 1);
    g(0); p.frameRect(rect(NAME.left + 1, NAME.top + 1, NAME.right - 1, NAME.bottom - 1));
    g(0xffff); p.paintRect(rect(NAME.left + 2, NAME.top + 2, NAME.right - 2, NAME.bottom - 2));
    g(0); p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    p.moveTo(NAME.left + 5, NAME.top + 15); p.drawString(match >= 0 ? PRESET_NAMES[match]! : 'Custom');
    drawT3DButton(p, NEW, this.str(24, 'Create New Setting'));

    drawT3DCluster(p, rect(194, 73, 495, 235), this.str(2, 'Affecting Difficulty'));
    drawT3DCluster(p, rect(194, 249, 495, 321), this.str(16, 'Not Affecting Difficulty'));
    drawSunkenText(p, rect(208, 94, 303, 110), this.str(1, 'Neutral Cities'), 'Chicago', 12, 0);
    drawSunkenText(p, rect(344, 94, 439, 110), this.str(7, 'Razing Cities'), 'Chicago', 12, 0);
    const label = (s: string, x: number, y: number) => { p.textFont('Chicago'); p.textSize(12); p.textFace(0); drawEmbossedString(p, s, x, y, CREAM); };
    for (let i = 0; i < 3; i++) {
      drawT3DRadio(p, 219, 110 + 17 * i, i === o.neutral);
      label(this.str(NEUTRAL_LABELS[i]!, ''), 236, 121 + 17 * i);
      drawT3DRadio(p, 355, 110 + 17 * i, RAZE[i] === o.razing);
      label(this.str(RAZE_LABELS[i]!, ''), 372, 121 + 17 * i);
    }
    for (const [key, v, h, s] of CHECKS) {
      drawT3DCheckBox(p, h, v, o[key]);
      label(this.str(s, key), h + 17, v + 11);
    }

    drawT3DButton(p, CANCEL, this.a.strings['3010']?.[1] || 'Cancel');
    drawDefaultRing(p, match >= 0 ? OK : rect(NEW.left - 4, NEW.top - 4, NEW.right + 4, NEW.bottom + 4));
    drawT3DButton(p, rect(OK.left + 4, OK.top + 4, OK.right - 4, OK.bottom - 4), this.a.strings['3010']?.[0] || 'OK');
    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  private close(o: Options | null) { if (!this.finished) { this.finished = true; this.finish(o); } }

  mouseDown(e: MouseEv): void {
    const x = e.x - this.origin.x, y = e.y - this.origin.y;
    for (let i = 0; i < 3; i++) {
      if (inR(rect(LIST.left, LIST.top + 18 * i, LIST.right, LIST.top + 18 * i + 18), x, y)) this.options = { ...PRESETS[PRESET_KEYS[i]!] };
      if (inR(radio(219, i), x, y)) this.options = { ...this.options, neutral: i as 0 | 1 | 2 };
      if (inR(radio(355, i), x, y)) this.options = { ...this.options, razing: RAZE[i]! };
    }
    for (const [key, v, h] of CHECKS) {
      if (inR(rect(h, v, h + 130, v + 16), x, y)) this.options = { ...this.options, [key]: !this.options[key] };
    }
    if (inR(OK, x, y)) this.close(this.options);
    else if (inR(CANCEL, x, y)) this.close(null);
  }

  key(e: KeyEv): boolean {
    if (e.key === 'Enter') this.close(this.options);
    else if (e.key === 'Escape') this.close(null);
    else return false;
    return true;
  }
}
