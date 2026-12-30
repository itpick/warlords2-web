// The scenario picker (View 3000), transliterated from the C remake's ShowScenarioSelection
// ($DEC/src/main.c:6218-6555), which matches the original on 1024x768.
import type { Port } from '../gfx/port';
import { rect, insetRect, type Rect } from '../gfx/bitmap';
import { drawT3DButton, drawInactiveVScrollBar } from '../gfx/controls';
import type { Assets } from '../data/assets';
import { MBAR_HEIGHT } from './menubar';
import { Done, type ScreenResult } from './screen';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';

const SCREEN_W = 1024, SCREEN_H = 768;
/** View 3000 'lstg' row height (main.c:6230). */
const LINE_HEIGHT = 18;
/** List rows area: View 3000 scroller (111,16) 162x154; 18px rows from y=111 (main.c:6278). */
const LIST: Rect = rect(16, 111, 170, 274);
/** View 3000 'Rand' (292,15) 20x172 and 'Star' (321,11) 28x180 (main.c:6427-6436). */
const RAND: Rect = rect(15, 292, 187, 312);
const STAR: Rect = rect(11, 321, 191, 349);
/** View 3000 'vScr' (main.c:6265). */
const VSCROLL: Rect = rect(170, 110, 186, 274);

/** main.c:5907 DrawViewText — MacApp static text in its view rect: centred (1, MacApp rounds
 *  up), right (-1), or left (-2, x = left+1, measured on the picker's 'Ruins'). */
function drawViewText(p: Port, r: Rect, s: string, just: number) {
  const fi = p.fontInfo(), w = p.stringWidth(s);
  const x = just === 1 ? Math.trunc((r.left + r.right - w + 1) / 2) : just === -1 ? r.right - w : r.left + 1;
  p.moveTo(x, r.top + fi.ascent);
  p.drawString(s);
}

export class PickerScreen implements Win {
  readonly name = 'picker';
  readonly layer = 'modal' as const;
  /** Default selection: last scenario (Tutoria), matching the original (main.c:6241). */
  selected: number;
  scrollOffset = 0;
  private readonly finish = new Done();
  readonly done: Promise<ScreenResult> = this.finish.promise;
  /** File > Open or Import Save File while the scenario list is up: the picker gives way to the
   *  saved game. */
  load(text: string, name: string | null): void { this.finish.resolve({ kind: 'load', text, name }); }
  /** Content origin on screen: main.c:6247-6251 (271,213) on 1024x768. */
  readonly origin: { x: number; y: number };
  private readonly visibleItems = Math.trunc((LIST.bottom - LIST.top) / LINE_HEIGHT);   // main.c:6280

  constructor(private readonly a: Assets) {
    this.selected = a.scenarios.length - 1;
    const top = MBAR_HEIGHT + Math.trunc((SCREEN_H - MBAR_HEIGHT - 360) / 2);
    const left = Math.trunc((SCREEN_W - 480) / 2);
    this.origin = { x: left - 1, y: top - 1 };
  }

  /** plainDBox: the 482x362 content and its 1-px frame. */
  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return rect(ox - 1, oy - 1, ox + 483, oy + 363);
  }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin;
    // plainDBox: a 1-px black frame outside the 482x362 content
    p.origin = { x: 0, y: 0 }; p.clip = rect(ox - 1, oy - 1, ox + 483, oy + 363);
    p.rgbForeColor(0, 0, 0); p.penSize(1, 1); p.frameRect(p.clip);
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, 482, 362);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);

    // PICT 3000: scenario selection background (crystal ball + dragons), main.c:6301
    p.drawPicture(3000, 0, 0);

    // List frame: T3DFrameAdorner around View 3000 (109,14) 166x173 — 0x4444/black on
    // top-left, black/0xAAAA on bottom-right — white rows (main.c:6311).
    const fr = rect(15, 110, 186, 274);
    p.rgbForeColor(0xffff, 0xffff, 0xffff); p.paintRect(fr);
    p.rgbForeColor(0, 0, 0); p.frameRect(fr);
    p.rgbForeColor(0x4444, 0x4444, 0x4444);
    p.moveTo(14, 274); p.lineTo(14, 109); p.lineTo(186, 109);
    p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
    p.moveTo(15, 274); p.lineTo(186, 274); p.lineTo(186, 110);

    // Rows: W2SC document icon (BNDL family 133) + name in the system font (main.c:6326).
    p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
    const icon = this.a.icon(133);
    for (let i = 0; i < this.visibleItems && i + this.scrollOffset < this.a.scenarios.length; i++) {
      const itemIdx = i + this.scrollOffset, rowTop = LIST.top + i * LINE_HEIGHT;
      p.copyBits(icon, rect(0, 0, 16, 16), rect(20, rowTop + 1, 36, rowTop + 17), 'copy', c => p.clut.color2Index(c));   // PlotIconID
      p.rgbForeColor(0, 0, 0);
      p.moveTo(37, rowTop + 13);
      p.drawString(this.a.scenarios[itemIdx]!.name);
      if (itemIdx === this.selected) {
        // the selection is a hilite-mode inversion of the row drawn on white (the smoothed
        // text keeps its white-blended fringe, as measured on the original); HiliteRGB 0xCCCC,0xCCCC,0xFFFF
        p.hiliteRect(rect(LIST.left, rowTop, LIST.right, rowTop + LINE_HEIGHT), p.clut.color2Index([0xcc, 0xcc, 0xff]));
      }
    }

    // Scenario info, View 3000 static texts, all TxSt 1011: Illuria 17pt in
    // (0x12B8,0x88A3,0xD000), each with its view's justification (main.c:6390-6410).
    // PICT 3000 already has the labels (Name, Description, Cities, Ruins, Players).
    const sc = this.a.scenarios[this.selected];
    if (sc) {
      const ts = this.a.txst['1011']!;
      p.textFont(ts.font); p.textSize(ts.size); p.textFace(ts.face);
      p.rgbForeColor(0x12b8, 0x88a3, 0xd000);
      drawViewText(p, rect(236, 55, 436, 72), sc.title, 1);
      drawViewText(p, rect(200, 130, 472, 147), sc.description, 1);
      drawViewText(p, rect(238, 189, 288, 206), String(sc.cities), -1);
      drawViewText(p, rect(392, 189, 442, 206), String(sc.ruins), -2);
      drawViewText(p, rect(311, 209, 361, 226), String(sc.players), 1);
    }

    // Buttons: 'Rand', and 'Star' whose 'outl' adorner is a 3px round-rect ring (TxSt 1001
    // colour) around a button inset 4px (main.c:6420-6437).
    drawT3DButton(p, RAND, this.str(3000, 3, 'Use Random Map…'));
    p.rgbForeColor(0xc28e, 0x1999, 0x0000);
    p.penSize(3, 3); p.frameRoundRect(STAR, 16, 16); p.penSize(1, 1);
    drawT3DButton(p, insetRect(STAR, 4, 4), this.str(3000, 2, 'Use Selected Scenario'));

    // spare right/bottom pixels of the 482x362 content (main.c:6448)
    p.rgbForeColor(0, 0, 0);
    p.paintRect(rect(480, 0, 482, 362)); p.paintRect(rect(0, 360, 482, 362));

    // 'vScr': inactive when every scenario fits, as in the original (main.c:6262, 6456)
    drawInactiveVScrollBar(p, VSCROLL);

    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  /** main.c:6475-6518: list click (re-click of the selected row loads it), Star, Rand. */
  mouseDown(e: MouseEv): void {
    if (this.finish.finished) return;
    const lx = e.x - this.origin.x, ly = e.y - this.origin.y;
    const inR = (r: Rect) => lx >= r.left && lx < r.right && ly >= r.top && ly < r.bottom;
    if (inR(LIST)) {
      const clicked = Math.trunc((ly - LIST.top) / LINE_HEIGHT) + this.scrollOffset;
      if (clicked >= 0 && clicked < this.a.scenarios.length) {
        if (clicked === this.selected) this.finish.resolve({ kind: 'scenario', index: this.selected });
        else this.selected = clicked;
      }
    }
    if (inR(STAR)) this.finish.resolve({ kind: 'scenario', index: this.selected });
    if (inR(RAND)) this.finish.resolve({ kind: 'random' });
  }

  /** main.c:6520-6548: Enter loads, Escape cancels, up/down arrows move the selection. */
  key(e: KeyEv): boolean {
    if (this.finish.finished) return false;
    const k = e.key;
    if (k === 'Enter') this.finish.resolve({ kind: 'scenario', index: this.selected });
    else if (k === 'Escape') this.finish.resolve({ kind: 'cancel' });
    else if (k === 'ArrowUp') {
      if (this.selected > 0) this.selected--;
      if (this.selected < this.scrollOffset) this.scrollOffset = this.selected;
    } else if (k === 'ArrowDown') {
      if (this.selected < this.a.scenarios.length - 1) this.selected++;
      if (this.selected >= this.scrollOffset + this.visibleItems) this.scrollOffset = this.selected - this.visibleItems + 1;
    } else return false;
    return true;
  }

  /** GetIndString(id, index) with the C remake's ViewString fallback. */
  private str(id: number, index: number, fallback: string): string {
    return this.a.strings[String(id)]?.[index - 1] || fallback;
  }
}
