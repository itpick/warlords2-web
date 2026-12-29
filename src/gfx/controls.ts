// MacApp "3D" look (T3DButton, T3DCluster, T3DRadio, T3DCheckBox, T3DPopup, TSunkenText),
// transliterated 1:1 from the C remake ($DEC/src/main.c), which is pixel-verified against the
// original on Mac OS 8.6. All coordinates are port-local.
import type { Port } from './port';
import { rect, insetRect, type Rect } from './bitmap';
import { kRadioOff, kRadioOn, kPopupArt, POPUP_ART_W, POPUP_ART_H } from './art';

export type C16 = [number, number, number];
export const CREAM: C16 = [0xffff, 0xffff, 0xcccc];
export const BLACK: C16 = [0, 0, 0];

const fg = (p: Port, c: C16) => p.rgbForeColor(c[0], c[1], c[2]);
const grey = (v: number): C16 => [v, v, v];
const line = (p: Port, x0: number, y0: number, x1: number, y1: number) => { p.moveTo(x0, y0); p.lineTo(x1, y1); };

/* MacApp T3DButton, pixel-exact from the original (Game Setup / picker),
 * drawn over the whole view rect (L,T)-(R,B):
 *   black outline with cut corners: rows T and B-1 span L+3..R-4, the next
 *   rows in have L+1..L+2 / R-3..R-2, then L+1 / R-2, sides at L and R-1;
 *   face 0xBBBB; white highlight on row T+2 and column L+2; shadows 0x7777
 *   (column R-3, row B-3) and 0x5555 (column R-2, row B-2); 0x8888 where the
 *   highlight meets the shadow; label Chicago 12 black over a 0xDDDD emboss. */

// main.c:5838 FrameT3DOutline — the cut-corner outline shared by enabled (black) and
// disabled (0x5555) T3D buttons.
export function frameT3DOutline(p: Port, L: number, T: number, R: number, B: number) {
  line(p, L + 3, T, R - 4, T);         line(p, L + 3, B - 1, R - 4, B - 1);
  line(p, L + 1, T + 1, L + 2, T + 1); line(p, R - 3, T + 1, R - 2, T + 1);
  line(p, L + 1, B - 2, L + 2, B - 2); line(p, R - 3, B - 2, R - 2, B - 2);
  line(p, L + 1, T + 2, L + 1, T + 2); line(p, R - 2, T + 2, R - 2, T + 2);
  line(p, L + 1, B - 3, L + 1, B - 3); line(p, R - 2, B - 3, R - 2, B - 3);
  line(p, L, T + 3, L, B - 4);         line(p, R - 1, T + 3, R - 1, B - 4);
}

// main.c:5849 DrawT3DDisabledFace — disabled T3D button / icon button: 0x5555 outline, flat 0xCCCC face.
export function drawT3DDisabledFace(p: Port, r: Rect) {
  const f = rect(r.left + 1, r.top + 1, r.right - 1, r.bottom - 1);
  fg(p, grey(0xcccc)); p.paintRect(f);
  fg(p, grey(0x5555));
  frameT3DOutline(p, r.left, r.top, r.right, r.bottom);
}

// main.c:5860 DrawT3DButton
export function drawT3DButton(p: Port, r: Rect, label: string) {
  drawT3DBevel(p, r);
  // TxSt 1002 names Chicago explicitly; on 8.5+ font 0 is Charcoal
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  const w = p.stringWidth(label);
  // MacApp centres Chicago 12 in the view: baseline top+13 for the 20- and 21-high buttons
  // (picker / Game Setup, measured)
  const x = Math.trunc((r.left + r.right - w + 1) / 2) - 1;   // measured (picker, Game Setup, city Done)
  drawEmbossedStringIn(p, label, x, Math.trunc((r.top + r.bottom) / 2) + 3, BLACK, 0x8888, 0xdddd);
}

// main.c:5879 DrawT3DBevel
export function drawT3DBevel(p: Port, r: Rect) {
  const { left: L, top: T, right: R, bottom: B } = r;
  fg(p, grey(0xbbbb)); p.paintRect(rect(L + 1, T + 1, R - 1, B - 1));
  fg(p, BLACK);
  frameT3DOutline(p, L, T, R, B);
  fg(p, grey(0xffff));
  line(p, L + 2, T + 2, R - 4, T + 2); line(p, L + 2, T + 3, L + 2, B - 4);
  fg(p, grey(0x7777));
  line(p, L + 3, B - 3, R - 4, B - 3); line(p, R - 3, T + 3, R - 3, B - 4);
  line(p, R - 4, B - 4, R - 4, B - 4);
  fg(p, grey(0x5555));
  line(p, L + 3, B - 2, R - 4, B - 2); line(p, R - 2, T + 3, R - 2, B - 4);
  line(p, R - 3, B - 3, R - 3, B - 3);
  fg(p, grey(0x8888));
  line(p, R - 3, T + 2, R - 3, T + 2); line(p, R - 4, T + 3, R - 4, T + 3);
  line(p, L + 3, B - 4, L + 3, B - 4); line(p, L + 2, B - 3, L + 2, B - 3);
  fg(p, BLACK);
}

// main.c:7879 DrawT3DButtonDisabled — disabled T3DButton (View 3020 'addr' / 'sele'): the
// 0x5555 outline and flat 0xCCCC face of DrawT3DDisabledFace, the label 0x7777 over a 0xBBBB
// highlight (no dark layer). Lines split on '\r' sit 16px apart from the 21px-button baseline
// (top+13), as the two-line 'sele' shows.
export function drawT3DButtonDisabled(p: Port, r: Rect, label: string) {
  let base = r.top + 13;
  drawT3DDisabledFace(p, r);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  for (const ln of label.split('\r')) {
    const w = p.stringWidth(ln);
    const x = Math.trunc((r.left + r.right - w + 1) / 2) - 1;
    fg(p, grey(0xbbbb)); p.moveTo(x + 2, base + 2); p.drawString(ln);
    fg(p, grey(0x7777)); p.moveTo(x + 1, base + 1); p.drawString(ln);
    base += 16;
  }
}

// main.c DrawT3DButton2 (View 3302's Re-name / Raze / Build Prod, 3304's See all): a bevel
// button whose label may hold a '\r' — one line centred at the middle baseline + 3, two lines
// at top+13 / top+29 (measured on the original's 36-high 'rena').
export function drawT3DButton2(p: Port, r: Rect, label: string): void {
  drawT3DBevel(p, r);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  const lines = label.split('\r');
  const baselines = lines.length >= 2 ? [r.top + 13, r.top + 29] : [Math.trunc((r.top + r.bottom) / 2) + 3];
  lines.forEach((ln, i) => {
    const w = p.stringWidth(ln);
    const x = Math.trunc((r.left + r.right - w + 1) / 2) - 1;
    drawEmbossedStringIn(p, ln, x, baselines[i]!, BLACK, 0x8888, 0xdddd);
  });
}

/* ===================================================================
 * MacApp "3D" look helpers (pixel-verified against the original on 8.6)
 * =================================================================== */

// main.c:7058 DrawEmbossedStringIn — embossed text: dark at (x,y), light at (x+2,y+2), colour
// at (x+1,y+1). Each shadow layer is smeared one pixel to the right (drawn twice, so the
// advance widths stay plain); the face is plain -- measured on every embossed label of the original.
export function drawEmbossedStringIn(p: Port, s: string, x: number, baseline: number, col: C16, darkV: number, lightV: number) {
  fg(p, grey(lightV)); p.moveTo(x + 1, baseline + 2); p.drawString(s);
                       p.moveTo(x + 2, baseline + 2); p.drawString(s);
  fg(p, grey(darkV));  p.moveTo(x, baseline);         p.drawString(s);
                       p.moveTo(x + 1, baseline);     p.drawString(s);
  fg(p, col);          p.moveTo(x + 1, baseline + 1); p.drawString(s);
}

// main.c:7075 DrawEmbossedString — labels and sunken texts: dark 0x4444, light 0xAAAA. Other
// MacApp elements use the same three layers with their own pair (cluster titles 0x5555/0xBBBB,
// button labels 0x8888/0xDDDD), all measured on the original.
export function drawEmbossedString(p: Port, s: string, x: number, baseline: number, col: C16) {
  drawEmbossedStringIn(p, s, x, baseline, col, 0x4444, 0xaaaa);
}

// main.c:7099 DrawT3DClusterColor — T3DCluster: 2px cream frame inset (8 top, 4 left, 2
// right/bottom) from the view rect, broken at the top by an embossed (0x5555/0xBBBB) cream
// Illuria 17 title drawn 16px in; the line resumes 13px past the title's pen end (measured on
// all three clusters of View 3024).
export function drawT3DClusterColor(p: Port, v: Rect, title: string, col: C16) {
  const f = rect(v.left + 4, v.top + 8, v.right - 2, v.bottom - 2);
  p.textFont('Illuria'); p.textSize(17); p.textFace(0);
  const fi = p.fontInfo();
  const tw = p.stringWidth(title);
  const tx = f.left + 16;
  // no title: the frame is closed
  const a0 = title ? tx - 4 : tx, b0 = title ? tx + tw + 13 : tx;
  const a1 = title ? tx - 3 : tx, b1 = title ? tx + tw + 12 : tx;
  const a2 = title ? tx - 2 : tx, b2 = title ? tx + tw + 13 : tx;
  fg(p, col);
  p.penSize(2, 2);
  line(p, f.left, f.top, a0, f.top);                  // top, left of title
  line(p, b0, f.top, f.right - 2, f.top);       // resumes 13px past the title
  line(p, f.left, f.top, f.left, f.bottom - 2);           // left
  line(p, f.left, f.bottom - 2, f.right - 2, f.bottom - 2);   // bottom
  line(p, f.right - 2, f.top, f.right - 2, f.bottom - 2);     // right
  p.penSize(1, 1);
  // the frame is embossed like the title (measured on Views 3024/3020): 0x5555 outside top/left
  // and inside bottom/right, 0xBBBB inside top/left and outside bottom/right, broken under the title too
  fg(p, grey(0x5555));
  line(p, f.left - 1, f.top - 1, a1, f.top - 1);
  line(p, b1, f.top - 1, f.right - 1, f.top - 1);
  line(p, f.left - 1, f.top - 1, f.left - 1, f.bottom - 1);
  line(p, f.left + 2, f.bottom - 3, f.right - 3, f.bottom - 3);
  line(p, f.right - 3, f.top + 2, f.right - 3, f.bottom - 3);
  fg(p, grey(0xbbbb));
  line(p, f.left + 2, f.top + 2, a2, f.top + 2);
  line(p, b2, f.top + 2, f.right - 4, f.top + 2);
  line(p, f.left + 2, f.top + 2, f.left + 2, f.bottom - 4);
  line(p, f.left, f.bottom, f.right, f.bottom);
  line(p, f.right, f.top, f.right, f.bottom);
  drawEmbossedStringIn(p, title, tx, v.top + fi.ascent, col, 0x5555, 0xbbbb);
}

// main.c:7143 DrawT3DCluster — the default cream cluster (View 3024); View 3020 frames each
// side's cluster in the side's colour through drawT3DClusterColor.
export function drawT3DCluster(p: Port, v: Rect, title: string) {
  drawT3DClusterColor(p, v, title, CREAM);
}

// main.c:7150 DrawSunkenTextColor — centred (1) / right (-1) / left (0) embossed text in a
// TSunkenText view rect.
export function drawSunkenTextColor(p: Port, v: Rect, s: string, family: string, size: number, just: number, col: C16) {
  p.textFont(family); p.textSize(size); p.textFace(0);
  const fi = p.fontInfo();
  const w = p.stringWidth(s);
  const x = just === 1 ? Math.trunc((v.left + v.right - w + 1) / 2) : (just === -1 ? v.right - w : v.left);
  drawEmbossedString(p, s, x, v.top + fi.ascent, col);
  p.debugText?.push({ rect: rect(v.left + p.origin.x, v.top + p.origin.y, v.right + p.origin.x, v.bottom + p.origin.y), s });
}

// main.c:7162 DrawSunkenText
export function drawSunkenText(p: Port, v: Rect, s: string, family: string, size: number, just: number) {
  drawSunkenTextColor(p, v, s, family, size, just, CREAM);
}

// main.c DrawSunkenText2 (View 3302's button captions): a '\r' break, the first line in the
// rect's top 19, the wrapped one 16 lower (measured, View 3302).
export function drawSunkenText2(p: Port, v: Rect, s: string, family: string, size: number, just: number) {
  const [a, b] = s.split('\r');
  drawSunkenText(p, rect(v.left, v.top, v.right, v.top + 19), a ?? '', family, size, just);
  if (b) drawSunkenText(p, rect(v.left, v.top + 16, v.right, v.top + 16 + 19), b, family, size, just);
}

// main.c:7199 DrawPaletteArt — pltt 1000 indices, -1 = transparent.
export function drawPaletteArt(p: Port, art: number[][], x: number, y: number) {
  for (let j = 0; j < art.length; j++) {
    const row = art[j]!;
    for (let i = 0; i < row.length; i++) {
      const idx = row[i]!;
      if (idx < 0) continue;
      p.setCPixel(x + i, y + j, idx);
    }
  }
}

// main.c:7215 DrawT3DCheckBox — MacApp T3DCheckBox, measured on the original: 12x12 black
// square filled 0xDDDD at (left+2,top+2), in a 1px bevel dark 0x5555 above/left and light
// 0xBBBB below/right.
export function drawT3DCheckBox(p: Port, left: number, top: number, on: boolean) {
  fg(p, grey(0x5555));
  p.moveTo(left + 1, top + 14); p.lineTo(left + 1, top + 1); p.lineTo(left + 14, top + 1);
  fg(p, grey(0xbbbb));
  p.moveTo(left + 2, top + 14); p.lineTo(left + 14, top + 14); p.lineTo(left + 14, top + 2);
  let b = rect(left + 2, top + 2, left + 14, top + 14);
  fg(p, BLACK); p.frameRect(b);
  b = insetRect(b, 1, 1);
  fg(p, grey(0xdddd)); p.paintRect(b);
  if (on) {   // corner-to-corner X across the 10x10 interior (captured)
    fg(p, BLACK);
    line(p, b.left, b.top, b.right - 1, b.bottom - 1);
    line(p, b.right - 1, b.top, b.left, b.bottom - 1);
  }
}

// main.c:7238 DrawT3DPopup — T3DPopup: frame art from the original plus the current item in
// the system font.
export function drawT3DPopup(p: Port, left: number, top: number, item: string) {
  for (let j = 0; j < POPUP_ART_H; j++)
    for (let i = 0; i < POPUP_ART_W; i++) p.setCPixel(left + i, top + j, kPopupArt[j]![i]!);
  // the system font: the original's popup label is smoothed and spaced like the list text
  p.textFont('Charcoal'); p.textSize(12); p.textFace(0);
  fg(p, BLACK);
  {   // the original clips the item to the text area (cuts the 'g' tail)
    const saved = p.clip;
    const c = rect(left + 4, top + 3, left + 105, top + 15);
    p.clip = saved ? rect(Math.max(c.left, saved.left), Math.max(c.top, saved.top),
      Math.min(c.right, saved.right), Math.min(c.bottom, saved.bottom)) : c;
    p.moveTo(left + 6, top + 13);
    p.drawString(item);
    p.clip = saved;
  }
}

// main.c:7263 DrawT3DRadio — MacApp T3DRadio art (12x12), drawn at the view's (left+2, top+2).
export function drawT3DRadio(p: Port, left: number, top: number, on: boolean) {
  drawPaletteArt(p, on ? kRadioOn : kRadioOff, left + 2, top + 2);
}

// main.c:7602 (RunEasyGameSetup) / main.c:14809 — the default button's 'outl' adorner: a 3px
// black round-rect ring (16x16 corners) around the button inset 4px.

/** main.c DrawT3DFrame — MacApp T3DFrameAdorner: 0x4444 top row and left column, 0xAAAA bottom
 *  row and right column, a black ring 1 px inside. The dark lines own both far corners. */
export function drawT3DFrame(p: Port, v: Rect): void {
  p.rgbForeColor(0x4444, 0x4444, 0x4444);
  p.moveTo(v.left, v.bottom - 1); p.lineTo(v.left, v.top); p.lineTo(v.right - 1, v.top);
  p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
  p.moveTo(v.right - 1, v.top + 1); p.lineTo(v.right - 1, v.bottom - 1); p.lineTo(v.left + 1, v.bottom - 1);
  p.rgbForeColor(0, 0, 0);
  p.frameRect(insetRect(v, 1, 1));
}

export function drawDefaultRing(p: Port, r: Rect) {
  fg(p, BLACK);
  p.penSize(3, 3); p.frameRoundRect(r, 16, 16); p.penSize(1, 1);
}

/* Mac OS 8.6 (Appearance, Platinum) vertical scroll bar, inactive (every item fits), as the
 * picker's 'vScr' draws it: main.c:6267 NewControl(scrollBarProc) + main.c:6456 Draw1Control.
 * Measured from the original (tests/golden/picker_full.png, bar (170,110)-(186,274) in View
 * 3000): black frame; face 0xEEEE; a 0x5555 line closing each 14-px arrow box (rows T+15 and
 * B-16); the arrows are 0x8888 triangles 2/4/6/8 px wide centred on columns L+7..L+8, rows
 * T+6..T+9 (up) and B-10..B-7 (down). No thumb. */
export function drawInactiveVScrollBar(p: Port, r: Rect) {
  const { left: L, top: T, right: R, bottom: B } = r;
  fg(p, BLACK); p.frameRect(r);
  fg(p, grey(0xeeee)); p.paintRect(rect(L + 1, T + 1, R - 1, B - 1));
  fg(p, grey(0x5555));
  p.paintRect(rect(L + 1, T + 15, R - 1, T + 16));
  p.paintRect(rect(L + 1, B - 16, R - 1, B - 15));
  fg(p, grey(0x8888));
  for (let k = 0; k < 4; k++) {
    p.paintRect(rect(L + 7 - k, T + 6 + k, L + 9 + k, T + 7 + k));
    p.paintRect(rect(L + 7 - k, B - 7 - k, L + 9 + k, B - 6 - k));
  }
}
