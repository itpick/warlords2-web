// The stack group dialog (main.c ShowStackDialog, 68k CODE_079 a2Stack, main.c:23917): the G
// key over a tile with more than one record opens it — the stack's slots, each a 30px row
// (unit sprite, name, strength, move, its group tag), a click toggling the row in or out of
// the active group (StackToggleSlot), Group All / Ungroup All, OK committing the tags through
// the engine's setGroups (StackCommitGroups) and Cancel restoring (nothing to restore here:
// the dialog edits a working copy and sends only on OK). The original centres a 340x320
// dBox on the screen; the replica centres on the 1024x768 desk like its other dialogs.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import type { Assets } from '../../data/assets';
import type { StackSlot } from '../../engine/stack';
import { MAX_STACK, buildStack } from '../../engine/stack';
import { stackToggleSlot, stackGroupAll, stackUngroupAll, flagColour } from './infowin';
import { drawArmySprite } from '../../gfx/sprites';
import type { GameController } from './controller';
import type { KeyEv, MouseEv } from '../events';
import type { Win } from '../wm';

const W = 340, H = 320;
const SLOT_H = 30, SLOT_Y0 = 60, SLOT_L = 10, SLOT_R = W - 10;
const BTN_W = 80, BTN_H = 22;
const BTN_Y = SLOT_Y0 + MAX_STACK * SLOT_H + 6;
const GRP_BTN = rect(10, BTN_Y, 10 + BTN_W, BTN_Y + BTN_H);
const UNGRP_BTN = rect(10 + BTN_W + 10, BTN_Y, 10 + 2 * BTN_W + 10, BTN_Y + BTN_H);
const CANCEL_BTN = rect(W - 10 - 2 * BTN_W - 10, BTN_Y, W - 10 - BTN_W - 10, BTN_Y + BTN_H);
const OK_BTN = rect(W - 10 - BTN_W, BTN_Y, W - 10, BTN_Y + BTN_H);

const slotR = (i: number): Rect => rect(SLOT_L, SLOT_Y0 + i * SLOT_H, SLOT_R, SLOT_Y0 + i * SLOT_H + SLOT_H - 2);

export class StackWindow implements Win {
  readonly name = 'stack';
  readonly layer = 'modal' as const;
  readonly closed: Promise<boolean>;          // true = OK (committed), false = Cancel
  readonly content: Rect;
  private settle!: (ok: boolean) => void;
  private settled = false;
  /** The working copy (the original edits sStackSelected / sStackGroupId with the backup
   *  arrays for Cancel; the replica edits a copy and sends only on OK). */
  slots: StackSlot[];
  private readonly lead: number;
  /** The selection at open, for the lead's restore on Cancel. */
  private readonly openLead: number;

  constructor(private readonly a: Assets, private readonly ctl: GameController) {
    this.closed = new Promise(res => { this.settle = res; });
    const left = Math.trunc((1024 - W) / 2), top = 20 + Math.trunc((768 - 20 - H) / 2);
    this.content = rect(left, top, left + W, top + H);
    const sel = ctl.selection!;
    this.lead = sel.lead;
    this.openLead = sel.lead;
    this.slots = sel.slots.map(sl => ({ ...sl }));
  }

  frame(): Rect { return this.content; }

  draw(p: Port, _active = true): void {
    const ox = this.content.left, oy = this.content.top;
    p.origin = { x: ox, y: oy };
    p.clip = rect(0, 0, W, H);
    // dBoxProc: the 1-px frame, then PICT 1001's marble over it (DrawMarbleBackground;
    // the marble's own edge darkens the frame row — the original's stack dialog shows the
    // same, its DrawMarbleBackground over the dBox)
    p.rgbForeColor(0, 0, 0);
    p.frameRect(rect(0, 0, W, H));
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.drawPicture(1001, 0, 0);
    p.penSize(1, 1);
    p.rgbForeColor(0, 0, 0);

    // Title "Army Stack" (STR_STACK_INFO 0), the original's Geneva 14 bold at (80,24) — the
    // strikes carry Geneva 9/10/12, so the 12 draws
    p.textFont('Geneva'); p.textSize(12); p.textFace(1);
    p.rgbForeColor(0, 0, 0);
    p.moveTo(80, 24);
    p.drawString('Army Stack');

    // Column headers "Unit         Str  Move  Grp" (STR_STACK_INFO 1), Geneva 10 bold at (60,50)
    p.textFont('Geneva'); p.textSize(10); p.textFace(1);
    p.moveTo(60, 50);
    p.drawString('Unit         Str  Move  Grp');

    // The slots
    const s = this.ctl.state, w = this.ctl.w;
    for (let i = 0; i < MAX_STACK; i++) {
      const r = slotR(i), yp = SLOT_Y0 + i * SLOT_H;
      const sl = this.slots[i];
      const a = sl ? s.armies[sl.army] : undefined;
      if (sl && a) {
        // the row: yellow when in the active group, 0xDDDD when not; the group colour bar at
        // the left (player colours mapped by group, main.c's sPlayerColors[(grp+owner)%8+1])
        p.rgbForeColor(sl.selected ? 0xffff : 0xdddd, sl.selected ? 0xffff : 0xdddd, sl.selected ? 0xaaaa : 0xdddd);
        p.paintRect(r);
        p.rgbForeColor(0, 0, 0);
        p.frameRect(r);
        // the left (player colours mapped by group, main.c sPlayerColors[(grp+owner)%8+1];
        // the web maps the side through its flag strip's dominant colour as flagColour does)
        const barCol = flagColour(p, a.owner) ?? [0xff, 0xff, 0xff];
        p.rgbForeColor(barCol[0] * 257, barCol[1] * 257, barCol[2] * 257);
        p.paintRect(rect(SLOT_L, yp, 18, yp + SLOT_H - 2));
        p.rgbForeColor(0, 0, 0);
        // the unit sprite at (22, yp+1) 32x29, the army sheet's own cell (mode 36)
        drawArmySprite(p, this.a, a.owner, a.sprite, 22, yp + 1);
        // the name (a hero's own, else the unit type's) at (52, yp+18)
        p.textFont('Geneva'); p.textSize(10); p.textFace(0);
        p.rgbForeColor(0, 0, 0);
        const name = a.types[0] === 0x1c && a.name ? a.name : (w.units[a.types[0]!]?.name ?? '');
        p.moveTo(52, yp + 18);
        p.drawString(name.slice(0, 15));
        // strength (main.c shows the record's power? the row's Str is strength[0] of the lead
        // type — the remake's *(short*)(army+0x2a) is the POWER short) at (180, yp+18)
        p.moveTo(180, yp + 18);
        p.drawString(String(a.power));
        // move at (220, yp+18)
        p.moveTo(220, yp + 18);
        p.drawString(String(a.mp));
        // the group tag at (270, yp+18): green when in the active group, grey when not
        p.rgbForeColor(sl.selected ? 0x0000 : 0x8888, sl.selected ? 0x6666 : 0x8888, 0x8888);
        p.moveTo(270, yp + 18);
        p.drawString(`Grp ${sl.group + 1}`);
      } else {
        // the empty slot: 0xBBBB, framed
        p.rgbForeColor(0xbbbb, 0xbbbb, 0xbbbb);
        p.paintRect(r);
        p.rgbForeColor(0, 0, 0);
        p.frameRect(r);
      }
    }

    // the buttons: 0xCCCC round-rects with a white top-left frame and 0x5555 shadow
    const btn = (r: Rect, label: string, lx: number) => {
      p.rgbForeColor(0xcccc, 0xcccc, 0xcccc);
      p.paintRoundRect(r, 6, 6);
      p.rgbForeColor(0xffff, 0xffff, 0xffff);
      p.frameRoundRect(r, 6, 6);
      p.rgbForeColor(0x5555, 0x5555, 0x5555);
      p.moveTo(r.right - 1, r.top + 2); p.lineTo(r.right - 1, r.bottom - 2);
      p.moveTo(r.left + 2, r.bottom - 1); p.lineTo(r.right - 2, r.bottom - 1);
      p.rgbForeColor(0, 0, 0);
      p.textFont('Geneva'); p.textSize(10); p.textFace(0);
      p.moveTo(r.left + lx, r.top + 16);
      p.drawString(label);
    };
    btn(GRP_BTN, 'Group All', 8);
    btn(UNGRP_BTN, 'Ungroup All', 4);
    btn(CANCEL_BTN, 'Cancel', 14);
    btn(OK_BTN, 'OK', 30);
    p.origin = { x: 0, y: 0 };
    p.clip = null;
  }

  private inSlot(e: MouseEv): number | null {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    for (let i = 0; i < this.slots.length; i++) {
      const r = slotR(i);
      if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return i;
    }
    return null;
  }

  private inR(r: Rect, e: MouseEv): boolean {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    return x >= r.left && x < r.right && y >= r.top && y < r.bottom;
  }

  /** StackToggleSlot's sound: the army bong per change (main.c PlaySound(SND_ARMY)). */
  private readonly changes: string[] = [];

  mouseDown(e: MouseEv): void {
    if (this.settled) return;
    const si = this.inSlot(e);
    if (si !== null) {
      this.slots = stackToggleSlot(this.slots, si);
      this.changes.push('army');
      this.ctl.onChange();
      return;
    }
    if (this.inR(GRP_BTN, e)) {
      this.slots = stackGroupAll(this.slots);
      this.ctl.onChange();
      return;
    }
    if (this.inR(UNGRP_BTN, e)) {
      this.slots = stackUngroupAll(this.slots);
      this.ctl.onChange();
      return;
    }
    if (this.inR(OK_BTN, e)) this.finish(true);
    else if (this.inR(CANCEL_BTN, e)) this.finish(false);
  }

  key(e: KeyEv): boolean {
    if (this.settled) return false;
    // Return / Enter commit, Escape restores (main.c 0x0D / 0x03 / 0x1B)
    if (e.key === 'Return' || e.key === 'Enter') { this.finish(true); return true; }
    if (e.key === 'Escape') { this.finish(false); return true; }
    return true;   // a modal dialog: the rest of the keys are taken
  }

  private finish(ok: boolean): void {
    if (this.settled) return;
    this.settled = true;
    if (ok) {
      // StackCommitGroups through the engine (the panel's own Grp path): the lead stays the
      // first selected slot (main.c keeps sSelectedArmy among the selected)
      const first = this.slots.find(sl => sl.selected);
      const lead = this.slots.some(sl => sl.selected && sl.army === this.openLead)
        ? this.openLead
        : (first?.army ?? this.lead);
      this.ctl.selection = { lead, slots: this.slots };
      this.ctl.send({ type: 'setGroups', slots: this.slots.map(sl => ({ army: sl.army, group: sl.group, selected: sl.selected })) });
      // the selection's slots re-read the committed groups (BuildStackArrays from the lead)
      this.ctl.selection = { lead, slots: buildStack(this.ctl.state, this.ctl.w, lead) };
    } else {
      // Cancel: the backup arrays restore the open state — the replica never applied, the
      // selection is put back as it was
      const sel = this.ctl.selection;
      if (sel && sel.lead !== this.openLead) this.ctl.selection = { ...sel, lead: this.openLead };
    }
    this.settle(ok);
    this.ctl.onChange();
  }
}
