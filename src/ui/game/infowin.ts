// The info window (main.c gStatusWindow: View 1003 TInfoArea): bottom-aligned marble, then by
// GameController.panelState(): the AI progress strip, the stack panel (View 1006 "Stack view
// 2"), the idle treasury, or nothing. Transliterates the info-area branch of main.c HandleUpdate
// with BlitAbits, DrawAbitsNumber, DrawStackPanel (DrawArmySpriteAt is gfx/sprites
// drawArmySprite) and StackPanelClick's hit areas. main.c DrawInfoStackUI / HandleInfoStackClick
// are dead code there and not ported. The window only reads engine state.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import type { RGB } from '../../gfx/clut';
import { drawFloatWindow, floatFrame } from '../../gfx/chrome';
import { CREAM, drawEmbossedString, drawSunkenTextColor, type C16 } from '../../gfx/controls';
import { drawArmySprite, drawKeyed, sheetKeyRgb } from '../../gfx/sprites';
import { MAX_STACK, stackChecks } from '../../engine/stack';
import { PABIL_FOREST, PABIL_HILLS, PMODE_FLYING, pathBuildStack } from '../../engine/move';
import type { GameState } from '../../engine/state';
import type { World } from '../../data/world';
import { playerIncome, playerUpkeep } from '../../engine/turnstart';
import type { Win } from '../wm';
import type { MouseEv } from '../events';
import type { StackSlot } from '../../engine/stack';
import type { GameController } from './controller';
import { intersect } from './controlwin';

const ABITS = 10004;
const EMBARKED = 0x10;   // Army.status (main.c ARMY_EMBARKED_BIT)

/** main.c BlitAbits: ABITS (PICT 10004, key at (0,0)) (sx,sy) w x h to (dx,dy), mode 36. */
function blitAbits(p: Port, sx: number, sy: number, w: number, h: number, dx: number, dy: number): void {
  p.foreIndex(0xff);
  drawKeyed(p, ABITS, rect(sx, sy, sx + w, sy + h), rect(dx, dy, dx + w, dy + h));
}

/** main.c DrawAbitsNumber: ABITS digits (64 + 8d, 30) 8x10, at least two ("08"). */
function drawAbitsNumber(p: Port, n: number, x: number, y: number): void {
  const s = String(Math.max(0, n)).padStart(2, '0');
  for (const ch of s) { blitAbits(p, 64 + 8 * (ch.charCodeAt(0) - 48), 30, 8, 10, x, y); x += 8; }
}

/** main.c DrawViewText: a MacApp static-text view, centred (just 1), baseline at top + ascent. */
function drawViewTextCentred(p: Port, v: Rect, s: string): void {
  const w = p.stringWidth(s), fi = p.fontInfo();
  p.moveTo(Math.trunc((v.left + v.right - w + 1) / 2), v.top + fi.ascent);
  p.drawString(s);
}

/** Where slot i of the stack panel sits (window-local): the ring and sprite, the move points,
 *  the check/X (its art at check.x, its hit box `box` wide). `compact` is the touch view's
 *  shorter panel: the same art with the margins closed up, the check beside the move points. */
export function stackSpots(i: number, compact: boolean) {
  const x = 8 + 47 * (i % 4);
  if (compact) {
    const y = i < 4 ? 0 : 49;
    return { ring: { x, y }, digits: { x, y: y + 34 }, check: { x: x + 18, y: y + 31 }, box: 22 };
  }
  const y = i < 4 ? 2 : 66;
  return { ring: { x, y }, digits: { x: x + 8, y: y + 31 }, check: { x: x - 4, y: i < 4 ? 46 : 110 }, box: 33 };
}
/** The panel is the shortened one (the touch view). */
const compactPanel = (ctl: GameController): boolean => !!ctl.layout.places;

/** ABITS row 30, the movement icons' left edges. */
const MOVE_ICON_X = { hills: 152, fly: 184, both: 216, forest: 248, boat: 424 } as const;

/** PPC FUN_100810e8's 'fly ' slot: how the selected records move. Wings when they fly (all fly,
 *  a hero with flyers only, or a flight item), else the boat when all are embarked, else the
 *  hills / forest bonus they share; null for plain walking (and ships). */
export function moveIcon(s: GameState, w: World, armies: number[]): keyof typeof MOVE_ICON_X | null {
  if (armies.length === 0) return null;
  const m = pathBuildStack(s, w, armies);
  if (m.mode === PMODE_FLYING) return 'fly';
  if (armies.every(i => (s.armies[i]!.status & EMBARKED) !== 0)) return 'boat';
  const hills = !!(m.flags & PABIL_HILLS), forest = !!(m.flags & PABIL_FOREST);
  return hills && forest ? 'both' : hills ? 'hills' : forest ? 'forest' : null;
}

/** main.c DrawStackPanel (PPC FUN_100810e8 / FUN_1000873c), content at (L0, T0): eight rings
 *  ABITS (((player + group) & 7) + 1) * 32 (empty 512) with the sprite (faded when not
 *  selected) and its MP in ABITS digits; the check/X of each group's first slot; "Group"
 *  "Move" (STR# 1005) and the selected slots' least MP in Geneva 9; the Grp button; the
 *  movement icon (moveIcon). */
function drawStackPanel(p: Port, ctl: GameController, L0: number, T0: number): void {
  const s = ctl.infoState();
  // While a battle freezes the info state, the slots are the pre-battle ones saved with it.
  // The live lead index has slid (removeArmy) and would show a different record.
  const slots = (ctl.display?.info ? ctl.display.selection : ctl.selection)?.slots;
  if (!slots) return;
  const player = s.current;
  const C = stackChecks(slots), compact = compactPanel(ctl);
  let groupMove = 999, allSel = true;
  for (let i = 0; i < MAX_STACK; i++) {
    const at = stackSpots(i, compact), L = L0 + at.ring.x, T = T0 + at.ring.y;
    const sl = slots[i], a = sl ? s.armies[sl.army] : undefined;
    if (!sl || !a) { blitAbits(p, 512, 0, 31, 30, L, T); continue; }
    blitAbits(p, (((player + sl.group) & 7) + 1) * 32, 0, 31, 30, L, T);
    drawArmySprite(p, ctl.a, a.owner, a.sprite, L, T, !sl.selected);
    drawAbitsNumber(p, a.mp, L0 + at.digits.x, T0 + at.digits.y);
    if (C[i] !== 'hidden') blitAbits(p, 456, C[i] === 'check' ? 16 : 0, 20, 16, L0 + at.check.x + (compact ? 0 : 8), T0 + at.check.y);
    if (sl.selected) groupMove = Math.min(groupMove, a.mp);
    else allSel = false;
  }
  if (groupMove === 999) groupMove = 0;
  const str = ctl.a.strings['1005'] ?? [];
  p.foreIndex(0xff);
  p.textFont('Geneva'); p.textSize(9); p.textFace(0);
  drawViewTextCentred(p, rect(L0 + 188, T0 + 44, L0 + 188 + 27, T0 + 44 + 12), str[0] ?? 'Group');
  drawViewTextCentred(p, rect(L0 + 189, T0 + 52, L0 + 189 + 25, T0 + 52 + 12), str[1] ?? 'Move');
  // two digits, as the stack's MP ("01" in step3_t1_full.png; main.c NumToString shows "1")
  drawViewTextCentred(p, rect(L0 + 185, T0 + 63, L0 + 185 + 33, T0 + 63 + 12), String(groupMove).padStart(2, '0'));
  {   // the Grp art at (188,77), clipped to View 1006 'grou' (186,77) 32x19: ABITS' last column
      // does not show; its two frames are 19 rows apart, the pressed one from (290,19), not
      // main.c's (290,20) (select_t1_full.png, step3_t1_full.png)
    const saved = p.clip;
    p.clip = intersect(rect(L0 + 186, T0 + 77, L0 + 218, T0 + 96), saved);
    blitAbits(p, 290, allSel ? 19 : 0, 32, 19, L0 + 188, T0 + 77);
    p.clip = saved;
  }
  const icon = moveIcon(s, ctl.w, slots.filter(sl => sl.selected && s.armies[sl.army]).map(sl => sl.army));
  if (icon) blitAbits(p, MOVE_ICON_X[icon], 30, 32, 10, L0 + 185, T0 + 35);   // View 1006 'fly ' (185,35) 32x10
}

/** main.c StackPanelClick's hit areas (window-local): a ring (32x42 from the slot's top-left),
 *  a shown check/X box (33x16), the Grp button (186..217, 77..95); null elsewhere. */
export function stackPanelHit(ctl: GameController, x: number, y: number): { kind: 'ring' | 'check'; slot: number } | { kind: 'grp' } | null {
  const slots = ctl.selection?.slots ?? [];
  const C = stackChecks(slots), compact = compactPanel(ctl);
  for (let i = 0; i < slots.length; i++) {
    const at = stackSpots(i, compact), L = at.ring.x, T = at.ring.y, c = at.check;
    if (C[i] !== 'hidden' && x >= c.x && x < c.x + at.box && y >= c.y && y < c.y + 16) return { kind: 'check', slot: i };
    if (x >= L && x < L + 32 && y >= T && y < T + (compact ? 47 : 42)) return { kind: 'ring', slot: i };
  }
  if (x >= 186 && x < 218 && y >= 77 && y < 96) return { kind: 'grp' };
  return null;
}

/** main.c StackToggleSlot: an unselected slot joins the selected group; a selected one leaves
 *  it for the first unused group number unless it is the group's last member. */
export function stackToggleSlot(slots: StackSlot[], i: number): StackSlot[] {
  const out = slots.map(sl => ({ ...sl })), sl = out[i];
  if (!sl) return out;
  if (!sl.selected) {
    sl.group = out.find(o => o.selected)?.group ?? 0;
    sl.selected = true;
  } else if (out.filter(o => o.group === sl.group).length > 1) {
    let g = 0;
    while (g < MAX_STACK && out.some(o => o.group === g)) g++;
    sl.group = g;
    sl.selected = false;
  }
  return out;
}

/** main.c StackGroupAll: one group, every slot selected. */
export const stackGroupAll = (slots: StackSlot[]): StackSlot[] => slots.map(sl => ({ ...sl, group: 0, selected: true }));

/** main.c StackUngroupAll: each slot its own group, only the first selected. */
export const stackUngroupAll = (slots: StackSlot[]): StackSlot[] => slots.map((sl, i) => ({ ...sl, group: i, selected: i === 0 }));

/** main.c StackPanelClick (window-local): a ring toggles its slot, a check/X selects exactly
 *  its group, Grp groups all (ungroups all when every slot is selected); then StackCommitGroups
 *  (the setGroups command). false when nothing was hit. */
export function stackPanelClick(ctl: GameController, x: number, y: number): boolean {
  const sel = ctl.selection;
  if (!sel || sel.slots.length === 0) return false;
  const hit = stackPanelHit(ctl, x, y);
  if (!hit) return false;
  let slots: StackSlot[];
  if (hit.kind === 'ring') slots = stackToggleSlot(sel.slots, hit.slot);
  else if (hit.kind === 'check') {
    const g = sel.slots[hit.slot]!.group;
    slots = sel.slots.map(sl => ({ ...sl, selected: sl.group === g }));
  } else slots = sel.slots.every(sl => sl.selected) ? stackUngroupAll(sel.slots) : stackGroupAll(sel.slots);
  // the lead stays the first selected slot (main.c keeps sSelectedArmy among the selected)
  const first = slots.find(sl => sl.selected)!;
  const lead = slots.some(sl => sl.selected && sl.army === sel.lead) ? sel.lead : first.army;
  ctl.selection = { lead, slots };
  ctl.send({ type: 'setGroups', slots: slots.map(sl => ({ army: sl.army, group: sl.group, selected: sl.selected })) });
  return true;
}

/** The idle treasury (main.c HandleUpdate, info area): ABITS castle / chest / coins / hand and
 *  the current side's cities (sType < 2), gold, income and upkeep in embossed cream Illuria 17. */
function drawTreasury(p: Port, ctl: GameController, L: number, T: number): void {
  if (compactPanel(ctl)) T -= 4;   // the lower row clear of the shortened panel's edge
  const s = ctl.infoState(), cur = s.current;
  const cities = s.cities.filter(c => c.sType < 2 && c.owner === cur).length;
  const vals = [cities, s.players[cur]!.gold, playerIncome(s, cur), playerUpkeep(s, cur)];
  const cells = [[344, 0, 36, 22], [344, 20, 124, 22], [384, 0, 36, 78], [384, 20, 114, 78]];
  // pen x measured on map_t1_full.png ("1", "234gp", "38gp", "4gp"): main.c's {78, 149, 67, 149}
  // put each value right of the original (cities by 2, the others by 1)
  const penX = [76, 148, 66, 148], base = [33, 33, 89, 89];
  for (const [sx, sy, dx, dy] of cells) blitAbits(p, sx!, sy!, 40, 20, L + dx!, T + dy!);
  p.textFont('Illuria'); p.textSize(17); p.textFace(0);
  vals.forEach((v, k) => drawEmbossedString(p, k > 0 ? `${v}gp` : `${v}`, L + penX[k]!, T + base[k]!, CREAM));
}

/** The side's flag colour: the most common colour of PICT 30030+p, without the key, black and
 *  white. main.c counts row 9, x 133..314 only, which gives Stone Giants orange; the original's
 *  name is yellow (ai_t3s_full.png: 0xFFDE1C, the strip's most common colour overall) and
 *  Kingdoms blue (ai_t10s_full.png: 0x0051CF). */
export function flagColour(p: Port, player: number): RGB | null {
  const id = 30030 + player, b = p.pictures(id), key = sheetKeyRgb(id, b);
  const counts = new Map<number, number>();
  for (let i = 0; i < b.width * b.height; i++) {
    const o = i * 4, r = b.rgba[o]!, g = b.rgba[o + 1]!, bl = b.rgba[o + 2]!;
    if (r === key[0] && g === key[1] && bl === key[2]) continue;
    if ((r | g | bl) < 0x20) continue;
    if (r > 0xe0 && g > 0xe0 && bl > 0xe0) continue;
    const k = (r << 16) | (g << 8) | bl;
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  let best = -1;
  for (const [k, n] of counts) if (best < 0 || n > counts.get(best)!) best = k;
  return best < 0 ? null : [best >> 16, (best >> 8) & 0xff, best & 0xff];
}

/** Flag strip column i (0..181) -> PICT 30030+p column: the strip shows the flag's left end
 *  (columns 5..169) and its right cap (298..314), measured column by column on
 *  ai_t3s_full.png (main.c copies 133..314, which loses the left point). */
const STRIP_W = 182, CAP_W = 17;
const stripSrc = (i: number): number => (i < STRIP_W - CAP_W ? 5 + i : 315 - STRIP_W + i);

/** The AI progress strip (main.c HandleUpdate, sAITurnPlayer >= 0): the side's name (14 chars)
 *  sunken Illuria 17 in its flag colour, centred in (-1,12)-(W-1,31); its flag strip, 182x18 at (21,90) (a
 *  'prog' control, PPC FUN_10080cf0, max 100), the part not yet done paled
 *  r=(r+0xDDDD)/2, g=(g+0xDDDD)/2, b=(b+0xFFFF)/2 (main.c; not yet seen in a shot). */
function drawAiStrip(p: Port, ctl: GameController, r: Rect): void {
  const { player, progress, msg } = ctl.ai!;
  if (msg) {
    // main.c HandleUpdate: sInfoMsg instead of the name, dark (0x1111), centred, wrapped at the
    // last space that fits the width less 20
    const dk: C16 = [0x1111, 0x1111, 0x1111];
    p.textFont('Illuria'); p.textSize(17); p.textFace(0);
    let a = msg, b = '';
    if (p.stringWidth(msg) > (r.right - r.left) - 20) {
      let sp = -1;
      for (let q = 1; q <= msg.length; q++) if (msg[q - 1] === ' ' && p.stringWidth(msg.slice(0, q)) <= (r.right - r.left) - 20) sp = q;
      if (sp >= 0) { a = msg.slice(0, sp - 1); b = msg.slice(sp); }
    }
    drawSunkenTextColor(p, rect(r.left, r.top + 10, r.right, r.top + 29), a, 'Illuria', 17, 1, dk);
    if (b) drawSunkenTextColor(p, rect(r.left, r.top + 30, r.right, r.top + 49), b, 'Illuria', 17, 1, dk);
  }
  const name = (ctl.state.players[player]?.name ?? '').slice(0, 14);
  const col = flagColour(p, player) ?? [0xff, 0xff, 0xff];
  const c16: C16 = [col[0] * 257, col[1] * 257, col[2] * 257];
  // the name's view, measured on both AI shots ("Stone Giants", "Kingdoms"): main.c's
  // (0,10)-(W,29) offset by (-1,+2)
  if (!msg) drawSunkenTextColor(p, rect(r.left - 1, r.top + 12, r.right - 1, r.top + 31), name, 'Illuria', 17, 1, c16);
  const id = 30030 + player, b = p.pictures(id), key = sheetKeyRgb(id, b);
  const w = Math.trunc((STRIP_W * Math.max(0, Math.min(100, progress))) / 100);
  const half = (v: number, t: number) => Math.trunc((v * 257 + t) / 2) >> 8;
  for (let y = 0; y < 18; y++) for (let x = 0; x < STRIP_W; x++) {
    const o = (y * b.width + stripSrc(x)) * 4, cr = b.rgba[o]!, cg = b.rgba[o + 1]!, cb = b.rgba[o + 2]!;
    if (cr === key[0] && cg === key[1] && cb === key[2]) continue;
    const c: RGB = x < w ? [cr, cg, cb] : [half(cr, 0xdddd), half(cg, 0xdddd), half(cb, 0xffff)];
    p.setCPixel(r.left + 21 + x, r.top + (compactPanel(ctl) ? 60 : 90) + y, p.clut.color2Index(c));
  }
}

/** The remote-turn strip (the multiplayer 'remote' phase, src/net/session.ts): the claimed
 *  side's name in its flag colour over the marble — the AI strip's name line without the
 *  progress bar (the side is not "progressing"; it is another player thinking). The turn
 *  strip on the map carries the highlight; this tells the player WHOSE turn it is. */
function drawRemoteStrip(p: Port, ctl: GameController, r: Rect): void {
  const player = ctl.remote!.player;
  const name = (ctl.state.players[player]?.name ?? '').slice(0, 14);
  const col = flagColour(p, player) ?? [0xff, 0xff, 0xff];
  const c16: C16 = [col[0] * 257, col[1] * 257, col[2] * 257];
  drawSunkenTextColor(p, rect(r.left - 1, r.top + 12, r.right - 1, r.top + 31), `${name} (remote)`, 'Illuria', 17, 1, c16);
}

/** main.c HandleUpdate, the info area: PICT 1001 aligned to the window's bottom, then the
 *  panel of ctl.panelState(). */
export function drawInfoArea(p: Port, ctl: GameController, r: Rect): void {
  const marble = p.pictures(1001);
  p.drawPicture(1001, r.left, r.bottom - marble.height);
  switch (ctl.panelState()) {
    case 'ai': drawAiStrip(p, ctl, r); break;
    case 'remote': drawRemoteStrip(p, ctl, r); break;
    case 'stack': drawStackPanel(p, ctl, r.left, r.top); break;
    case 'treasury': drawTreasury(p, ctl, r.left, r.top); break;
    case 'blank': break;
  }
}

/** The info floater (main.c:35700-35790 gStatusWindow, "Info Window"): the layout places it
 *  (right-pinned in wide mode, the classic rect otherwise). */
export class InfoWindow implements Win {
  readonly name = 'info';
  readonly layer = 'floating' as const;
  constructor(readonly ctl: GameController) {}
  private content(): Rect { return this.ctl.layout.info; }
  frame(): Rect { return floatFrame(this.content()); }
  /** main.c HandleMouseDown, status window: stack panel clicks while the controls are live. */
  mouseDown(e: MouseEv): void {
    const c = this.content();
    if (!this.ctl.controlsLive || this.ctl.panelState() !== 'stack') return;
    stackPanelClick(this.ctl, e.x - c.left, e.y - c.top);
  }
  draw(p: Port, active: boolean): void {
    void active;
    const c = this.content();
    if (!this.ctl.layout.dock) drawFloatWindow(p, c, true);   // the floaters always look active in M2
    const saved = p.clip;
    p.clip = intersect(c, saved);
    drawInfoArea(p, this.ctl, c);
    p.clip = saved;
  }
}
