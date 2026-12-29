// Game Setup "More Choices" (View 3020), transliterated from the C remake's RunMoreGameSetup
// ($DEC/src/main.c:9936-10418): eight side boxes (portrait and a roller cycling Human, Knight,
// Lord, Warlord, Off), each computer side's 'Character' box (View 3022, sidesetup.ts) and the
// Options column with "Select Random Characters". E-mail games are not built here, so those
// controls stay dimmed.
import type { Port } from '../gfx/port';
import { rect, type Rect } from '../gfx/bitmap';
import {
  drawT3DButton, drawT3DButtonDisabled, drawT3DCluster, drawT3DClusterColor, drawT3DCheckBox,
  drawT3DButton2, drawT3DPopup, drawSunkenText, drawEmbossedString, drawDefaultRing, CREAM,
} from '../gfx/controls';
import type { Assets } from '../data/assets';
import { canBegin, isComputer, setupRating, type Level, type SetupState } from '../engine/setup';
import { drawT3DIconButton } from './game/controlwin';

export const MORE_W = 507, MORE_H = 348;
/** 'clu1'..'clu8' (v,h): two columns of four. */
const BOXES: [number, number][] = [[7, 3], [92, 3], [177, 3], [262, 3], [7, 172], [92, 172], [177, 172], [262, 172]];
/** Every shipped scenario's side colours (15,7,8,9,10,6,5,0) as measured on the original. */
export const SIDE_RGB: [number, number, number][] = [
  [0xffff, 0xffff, 0xffff], [0xffff, 0xffff, 0], [0xffff, 0x7f7f, 0], [0xc2c2, 0x1919, 0],
  [0x4f4f, 0xabab, 0x1919], [0, 0x5151, 0xcfcf], [0x4242, 0xbdbd, 0xffff], [0, 0, 0],
];
const ROLLER_TEXT: Record<Level, string> = { knight: 'Knight', lord: 'Lord', warlord: 'Warlord', off: 'Off', human: 'Human' };
/** The TRoller art (23x84) as pltt 1000 indices: columns 0-4, the fill of 5..80, then 81..83. */
const ROLLER_ART: number[][] = [
  [251, 251, 251, 251, 251, 251, 251, 251, 249], [251, 255, 255, 255, 255, 255, 255, 247, 249],
  [251, 255, 255, 3, 3, 3, 255, 247, 249], [251, 255, 255, 1, 1, 1, 255, 247, 249],
  [251, 255, 1, 255, 1, 1, 1, 255, 249], [251, 255, 1, 255, 247, 247, 247, 255, 249],
  [251, 255, 1, 255, 247, 247, 247, 255, 248], [251, 255, 1, 3, 255, 247, 247, 247, 255],
  [251, 255, 3, 3, 255, 0, 0, 0, 255], [251, 255, 3, 3, 255, 0, 0, 0, 255],
  [251, 255, 3, 3, 255, 247, 247, 247, 255], [251, 255, 3, 3, 255, 0, 0, 0, 255],
  [251, 255, 3, 3, 255, 247, 247, 247, 255], [251, 255, 3, 3, 255, 247, 247, 247, 255],
  [251, 255, 3, 3, 255, 247, 247, 247, 255], [251, 255, 1, 3, 255, 247, 247, 247, 255],
  [251, 255, 1, 255, 247, 247, 247, 255, 248], [251, 255, 1, 255, 1, 1, 1, 255, 249],
  [251, 255, 1, 255, 1, 1, 1, 255, 249], [251, 255, 255, 3, 3, 3, 255, 247, 249],
  [251, 255, 255, 3, 3, 3, 255, 247, 249], [251, 255, 255, 255, 255, 255, 255, 247, 249],
  [251, 247, 247, 247, 247, 247, 247, 247, 249],
];

export const MORE_POP = rect(356, 27, 488, 46);
export const MORE_EDIT = rect(356, 56, 488, 77);
export const MORE_GREAT = rect(354, 87, 492, 103);
export const MORE_FEWER = rect(356, 272, 488, 293);
export const MORE_GO = rect(352, 310, 492, 339);
export const MORE_RANDOM = rect(356, 218, 488, 255);
export const characterRect = (i: number): Rect => rect(BOXES[i]![1] + 64, BOXES[i]![0] + 48, BOXES[i]![1] + 154, BOXES[i]![0] + 64);
export const rollerRect = (i: number): Rect => rect(BOXES[i]![1] + 65, BOXES[i]![0] + 20, BOXES[i]![1] + 149, BOXES[i]![0] + 43);

function drawRoller(p: Port, left: number, top: number, text: string) {
  ROLLER_ART.forEach((row, y) => {
    for (let x = 0; x < 5; x++) p.setCPixel(left + x, top + y, row[x]!);
    for (let x = 5; x < 81; x++) p.setCPixel(left + x, top + y, row[5]!);
    for (let x = 0; x < 3; x++) p.setCPixel(left + 81 + x, top + y, row[6 + x]!);
  });
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  p.rgbForeColor(0, 0, 0);
  p.moveTo(left + Math.trunc((84 - p.stringWidth(text) + 1) / 2), top + 15);
  p.drawString(text);
}

/** A dimmed T3DCheckBox with its 0xAAAA label (View 3020 'chaN' / 'mail'). */
export function drawDimCheck(p: Port, left: number, top: number, label: string) {
  p.rgbForeColor(0x8888, 0x8888, 0x8888); p.frameRect(rect(left + 2, top + 2, left + 14, top + 14));
  p.rgbForeColor(0xdddd, 0xdddd, 0xdddd); p.paintRect(rect(left + 3, top + 3, left + 13, top + 13));
  p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  p.moveTo(left + 18, top + 12); p.drawString(label);
}

/** The window's content; the port's origin is the window's. */
export function drawMore(p: Port, a: Assets, st: SetupState, popupText: string): void {
  const str = (id: string, i: number, fallback: string) => a.strings[id]?.[i - 1] || fallback;
  p.drawPicture(1001, 0, 0);
  BOXES.forEach(([v, h], i) => {
    const side = st.sides[i];
    const used = !!side?.used, level: Level = used ? side.level : 'off';
    drawT3DClusterColor(p, rect(h, v, h + 161, v + 75), used ? side.name : 'Not used', used ? SIDE_RGB[i]! : [0x6f6f, 0x6f6f, 0x6f6f]);
    // PPC FUN_10057e5c: cicn 3020 + level for a computer side (+7 with a character), 3024/3025 for a human
    const computer = { knight: 3020, lord: 3021, warlord: 3022, human: 0, off: 0 }[level];
    const icon = level === 'human' ? 3024 + (i & 1) : computer && computer + (side?.character ? 7 : 0);
    if (icon) drawT3DIconButton(p, rect(h + 14, v + 21, h + 55, v + 62), icon, true);
    drawRoller(p, h + 65, v + 20, ROLLER_TEXT[level]);
    if (!isComputer(level)) { drawDimCheck(p, h + 64, v + 48, str('3020', 9, 'Character')); return; }
    drawT3DCheckBox(p, h + 64, v + 48, !!side?.character);
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    drawEmbossedString(p, str('3020', 9, 'Character'), h + 81, v + 59, CREAM);
  });

  drawT3DCluster(p, rect(340, 7, 502, 115), str('3020', 4, 'Options'));
  drawT3DButton(p, MORE_EDIT, str('3010', 9, 'Edit Options…'));
  drawT3DCheckBox(p, 354, 87, st.greatest);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  drawEmbossedString(p, str('3020', 2, 'I am the Greatest'), 371, 98, CREAM);
  drawSunkenText(p, rect(340, 128, 502, 147), `Difficulty Rating ${setupRating(st)}%`, 'Illuria', 17, 1);
  drawDimCheck(p, 371, 164, str('3020', 10, 'E-mail game'));
  drawT3DButtonDisabled(p, rect(356, 181, 488, 201), str('3010', 15, 'Set Addresses'));
  const random = str('3010', 10, 'Select Random\rCharacters');
  if (st.sides.some(s => isComputer(s.level))) drawT3DButton2(p, MORE_RANDOM, random);
  else drawT3DButtonDisabled(p, MORE_RANDOM, random);
  drawT3DButton(p, MORE_FEWER, str('3010', 22, 'Fewer Choices'));
  drawDefaultRing(p, MORE_GO);
  const go = rect(MORE_GO.left + 4, MORE_GO.top + 4, MORE_GO.right - 4, MORE_GO.bottom - 4);
  if (canBegin(st)) drawT3DButton(p, go, str('3010', 11, 'Begin Game'));
  else drawT3DButtonDisabled(p, go, str('3010', 11, 'Begin Game'));
  drawT3DPopup(p, MORE_POP.left, MORE_POP.top, popupText);
}

