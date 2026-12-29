// The stack dialog (View 3620 "Stack Info"): View > Stack (1707) and the G key. Per army of the
// stack: its check or cross (in the moving group or not), its ring and picture, its medals,
// name, strength (and, when in the group, its strength in battle where the stack stands), move
// points, how it moves and its bonus. A click on a check or a ring toggles the army
// (StackToggleSlot); Group All / Ungroup All; OK commits the groups, Cancel leaves them.
// Positions: views.json 3620 and the PPC tables at data 0xc3d8 (rows), 0xc3b8 (medals), 0xc3a0
// (check / cross); the drawing is FUN_1005dd84, the battle strength FUN_1005d598.
import { scnMaxBonus } from '../../data/scenario';
import { HERO, S } from '../../data/units';
import type { Assets } from '../../data/assets';
import { heroItemBonus, terrainClass } from '../../engine/battle';
import { MAX_STACK, buildStack, stackChecks, type StackSlot } from '../../engine/stack';
import type { GameState } from '../../engine/state';
import type { World } from '../../data/world';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import { drawDefaultRing, drawSunkenText, drawT3DButton } from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import { drawArmySprite, drawKeyed } from '../../gfx/sprites';
import type { KeyEv, MouseEv } from '../events';
import { bonusText } from './bonuswin';
import type { GameController } from './controller';
import { drawMarble } from './dialogs';
import { stackToggleSlot, stackGroupAll, stackUngroupAll } from './infowin';
import { Buttons, edges, inside } from './sitewins';

const W = 520, H = 352;
const ABITS = 10004, EMBARKED = 0x10;
/** The leadership a hero gives by strength (data 0xb198, FUN_100ac0cc). */
const LEAD = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];
const GROUP = rect(152, 311, 232, 332), UNGROUP = rect(240, 311, 320, 332);
const CANCEL = rect(366, 311, 426, 332), OK = rect(436, 307, 504, 336);
const checkRect = (i: number): Rect => rect(20, 55 + 30 * i, 52, 71 + 30 * i);
const ringRect = (i: number): Rect => rect(52, 50 + 30 * i, 84, 80 + 30 * i);

/** FUN_1005d598: each selected army's strength in battle on the stack's tile: its own (at most
 *  9; 4 at sea in a boat; a hero with his items, the others with their own terrain bonus) plus
 *  the stack's bonus (every hero's leadership and command, the best terrain bonus carried, or
 *  +1 for the open-ground special), at most the scenario's maximum. */
export function stackStrengths(s: GameState, w: World, slots: readonly StackSlot[]): Map<number, number> {
  const chosen = slots.filter(sl => sl.selected && s.armies[sl.army]).map(sl => ({ rec: sl.army, a: s.armies[sl.army]! }));
  const out = new Map<number, number>();
  if (!chosen.length) return out;
  const { cls } = terrainClass(s, w, chosen[0]!.a.x, chosen[0]!.a.y);
  const stat = (t: number, k: number) => w.units[t]?.stats[k] ?? 0;
  let lead = 0, terrain = 0, special = 0;
  for (const { rec, a } of chosen) {
    if ((a.status & EMBARKED) !== 0) continue;
    const t = a.types[0]!;
    if (t === HERO) {
      const ib = heroItemBonus(s, rec);
      lead += LEAD[Math.min(9, a.strength[0]! + ib.battle)]! + ib.command;
    } else if (stat(t, S.STACK + cls) !== 0 && stat(t, S.STACK + cls) > terrain) terrain = stat(t, S.STACK + cls);
    else if (stat(t, S.SPECIAL) === 4) special = 1;
  }
  const bonus = Math.min(scnMaxBonus(w.scenario.scn), lead + terrain + special);
  for (const { rec, a } of chosen) {
    const t = a.types[0]!;
    let v = a.strength[0]!;
    if ((a.status & EMBARKED) !== 0) v = 4;
    else v += t === HERO ? heroItemBonus(s, rec).battle : stat(t, S.SITE + cls);
    out.set(rec, Math.min(9, v) + bonus);
  }
  return out;
}

export class StackWindow extends Buttons<boolean> {
  readonly name = 'stack';
  /** true = OK (committed), false = Cancel. */
  readonly closed: Promise<boolean>;
  /** The working copy: the groups are sent on OK only. */
  slots: StackSlot[];
  private readonly openLead: number;

  constructor(a: Assets, private readonly ctl: GameController) {
    super(a, W, H);
    this.closed = this.done;
    const sel = ctl.selection!;
    this.openLead = sel.lead;
    this.slots = sel.slots.map(sl => ({ ...sl }));
  }

  protected buttons(): Record<string, Rect> {
    return { group: GROUP, ungroup: UNGROUP, cancel: CANCEL, ok: OK };
  }

  protected press(id: string): void {
    if (id === 'group') this.slots = stackGroupAll(this.slots);
    else if (id === 'ungroup') this.slots = stackUngroupAll(this.slots);
    else this.close(id === 'ok');
    this.ctl.onChange();
  }

  override mouseDown(e: MouseEv): void {
    const x = e.x - this.content.left, y = e.y - this.content.top;
    for (let i = 0; i < this.slots.length; i++) {
      if (inside(checkRect(i), x, y) || inside(ringRect(i), x, y)) {
        this.slots = stackToggleSlot(this.slots, i);
        this.ctl.onChange();
        return;
      }
    }
    super.mouseDown(e);
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'Return' || e.key === 'Enter') { this.close(true); return true; }
    if (e.key === 'Escape') { this.close(false); return true; }
    return true;
  }

  private close(ok: boolean): void {
    if (ok) {
      // the lead stays the army the dialog opened on while it is still in the group
      const lead = this.slots.some(sl => sl.selected && sl.army === this.openLead)
        ? this.openLead
        : (this.slots.find(sl => sl.selected)?.army ?? this.openLead);
      this.ctl.selection = { lead, slots: this.slots };
      this.ctl.send({ type: 'setGroups', slots: this.slots.map(sl => ({ army: sl.army, group: sl.group, selected: sl.selected })) });
      this.ctl.selection = { lead, slots: buildStack(this.ctl.state, this.ctl.w, lead) };
    }
    this.finish(ok);
    this.ctl.onChange();
  }

  private abits(p: Port, sx: number, sy: number, w: number, h: number, x: number, y: number): void {
    p.foreIndex(0xff);
    drawKeyed(p, ABITS, rect(sx, sy, sx + w, sy + h), rect(x, y, x + w, y + h));
  }

  protected paint(p: Port): void {
    const s = this.ctl.state, w = this.ctl.w;
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    const text = (x: number, y: number, width: number, str: string, size = 17) =>
      drawSunkenText(p, rect(x, y, x + width, y + (size > 17 ? 39 : 19)), str, 'Illuria', size, -2);
    text(23, 11, 180, this.str(3600, 3, 'Stack Info'), 36);
    // TxSt 1023 asks for Illuria 20; the replica's fonts have 17, 24 and 36
    text(214, 24, 39, this.str(3600, 6, 'Str'));
    text(274, 24, 52, this.str(3600, 7, 'Move'));
    text(354, 24, 56, this.str(3600, 8, 'Bonus'));
    text(418, 25, 82, `(max +${scnMaxBonus(w.scenario.scn)})`);

    const checks = stackChecks(this.slots), strength = stackStrengths(s, w, this.slots);
    this.slots.slice(0, MAX_STACK).forEach((sl, i) => {
      const a = s.armies[sl.army];
      if (!a) return;
      const y = 50 + 30 * i, t = a.types[0]!, hero = t === HERO, u = w.units[t];
      if (checks[i] !== 'hidden') this.abits(p, 448, checks[i] === 'check' ? 16 : 0, 32, 16, 20, 55 + 30 * i);
      this.abits(p, (((s.current + sl.group) & 7) + 1) * 32, 0, 31, 30, 52, y);
      drawArmySprite(p, this.a, a.owner, a.sprite, 52, y, !sl.selected);
      if (!hero && !u?.stats[S.ALLY]) {
        for (let n = 0; n < Math.min(4, a.medals[0] ?? 0); n++)
          this.abits(p, n === 3 ? 456 : 424 + 8 * n, n === 3 ? 32 : 22, 8, 8, 84 + 8 * (n >> 1), y + 8 + 9 * (n & 1));
      }
      text(100, y + 5, 118, hero ? a.name || (u?.name ?? '') : (u?.name ?? ''));
      const ib = hero ? heroItemBonus(s, sl.army) : null;
      text(220, y + 5, 16, String(Math.min(9, a.strength[0]! + (ib?.battle ?? 0))));
      if (sl.selected) text(236, y + 5, 36, `(${strength.get(sl.army) ?? 0})`);
      text(284, y + 5, 22, String(a.mp));

      const boat = (a.status & EMBARKED) !== 0;
      const fly = !!u?.stats[S.FLY] || !!ib?.flying;
      const forest = !!u?.stats[S.FOREST], hills = !!u?.stats[S.HILLS];
      const at = fly ? 184 : boat ? 424 : forest && hills ? 216 : forest ? 248 : hills ? 152 : null;
      if (at !== null) this.abits(p, at, 30, 32, 10, 308, y + 8);

      let bonus = u ? bonusText(u, this.a.dat) : '';
      if (boat) bonus = this.a.dat[793] ?? '';
      else if (ib) {
        const n = LEAD[Math.min(9, a.strength[0]! + ib.battle)]! + ib.command;
        bonus = (this.a.dat[794] ?? '+%d hero bonus').replace('%d', String(Math.min(n, scnMaxBonus(w.scenario.scn))));
      }
      text(356, y + 5, 150, bonus);
    });

    drawT3DButton(p, GROUP, this.str(3600, 4, 'Group All'));
    drawT3DButton(p, UNGROUP, this.str(3600, 5, 'Ungroup All'));
    drawT3DButton(p, CANCEL, this.str(1000, 1, 'Cancel'));
    drawDefaultRing(p, insetRect(OK, -4, -4));
    drawT3DButton(p, OK, this.str(1000, 2, 'OK'));
  }
}
