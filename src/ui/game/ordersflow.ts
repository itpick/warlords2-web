// The Orders menu's commands that are not a plain map order: Group Stack / Ungroup, Show current
// army / army's shadow, and the four that ask first (Disband Group, Fight Order, Change
// Signpost, Resign). GameFlow hands its command numbers here.
import type { Assets } from '../../data/assets';
import { rect } from '../../gfx/bitmap';
import { drawDefaultRing } from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import { signLines } from '../../engine/signposts';
import type { Win } from '../wm';
import { AskWindow } from './askwin';
import type { GameController } from './controller';
import { FightOrderWindow } from './fightwin';
import { stackGroupAll, stackUngroupAll } from './infowin';
import { CMD } from './menus';
import { ResignWindow } from './resignwin';
import { SignpostWindow } from './signwin';
import { HERO } from '../../data/units';

export interface OrdersHost {
  a: Assets;
  ctl: GameController;
  /** Runs `body` as one flow: the game's phase is 'dialog' until it ends. */
  flow(body: () => Promise<void>): void;
  modal<T>(w: Win, done: Promise<T>): Promise<T>;
  notice(lines: string[]): Promise<void>;
}

/** The Disband question (FUN_1002171c's strings, in the program itself). */
const DISBAND = ['Disband', 'Are you sure you', 'want to disband this', 'group?'];

/** View 3410's default ring round Yes ('rrct' with 'outl'), which the shared Yes / No window
 *  does not draw. */
class DisbandWindow extends AskWindow {
  override draw(p: Port, active = true): void {
    super.draw(p, active);
    const y = this.buttons.yes;
    p.origin = { x: this.content.left, y: this.content.top };
    drawDefaultRing(p, rect(y.left - 4, y.top - 4, y.right + 4, y.bottom + 4));
    p.origin = { x: 0, y: 0 };
  }
}

/** Group Stack / Ungroup (FUN_1005d240 / FUN_1005d2dc): every slot in one group, or each in its
 *  own with the first selected. */
function regroup(c: GameController, all: boolean): void {
  const sel = c.selection!;
  const slots = all ? stackGroupAll(sel.slots) : stackUngroupAll(sel.slots);
  c.send({ type: 'setGroups', slots: slots.map(sl => ({ army: sl.army, group: sl.group, selected: sl.selected })) });
  c.selection = { lead: all ? sel.lead : slots[0]!.army, slots };
  c.rebuildSelection();
  c.onChange();
}

/** A long press on a signpost: its two lines (FUN_1000b278, which the original shows in the
 *  map's balloon help). */
export function showSignpost(h: OrdersHost, x: number, y: number): void {
  h.flow(() => h.notice(signLines(h.ctl.state, h.ctl.w, x, y).filter(Boolean)));
}

/** True when `cmd` is one of these commands (GameFlow has checked that it is enabled). */
export function orderCommand(h: OrdersHost, cmd: number): boolean {
  const c = h.ctl, lead = c.selection ? c.state.armies[c.selection.lead] : undefined;
  switch (cmd) {
    case CMD.groupStack: regroup(c, true); return true;
    case CMD.ungroup: regroup(c, false); return true;
    case CMD.showArmy: case CMD.showShadow: {
      const to = cmd === CMD.showArmy ? lead! : lead!.dest;
      c.centerOn(to.x, to.y);
      c.onChange();
      return true;
    }
    case CMD.disband:
      h.flow(async () => {
        const armies = c.selectedArmies();
        const hero = armies.some(i => c.state.armies[i]!.types.includes(HERO));
        const ask = new DisbandWindow([...DISBAND, hero ? 'It contains heroes' : '']);
        if (!(await h.modal(ask, ask.closed)).yes) return;
        c.selection = null; c.preview = null;
        c.send({ type: 'disband', armies });
      });
      return true;
    case CMD.fightOrder:
      h.flow(async () => {
        const s = c.state, at = s.current * 29;
        const win = new FightOrderWindow(h.a, c.w, s.current, s.players[s.current]!.name,
          s.fightOrder.slice(at, at + 29), s.fightOrder.slice(8 * 29, 9 * 29), () => c.onChange());
        const order = await h.modal(win, win.closed);
        if (!order) return;
        c.send({ type: 'fightOrder', order });
        c.rebuildSelection();   // the stack's slots are listed by the fight order
      });
      return true;
    case CMD.signpost:
      h.flow(async () => {
        const army = c.selection!.lead, { x, y } = lead!;
        const win = new SignpostWindow(h.a, signLines(c.state, c.w, x, y), () => c.onChange());
        const lines = await h.modal(win, win.closed);
        if (lines) c.send({ type: 'signpost', army, line1: lines[0], line2: lines[1] });
      });
      return true;
    case CMD.resign:
      h.flow(async () => {
        const win = new ResignWindow(h.a);
        const choice = await h.modal(win, win.closed);
        if (choice === 'play') return;
        const dat = (i: number) => h.a.dat[i] ?? '';
        // FUN_1002b230: the gracious are answered first; the cities burn either way
        if (choice === 'gracious') {
          for (const i of [817, 818, 819]) await h.notice([dat(i)]);
          await h.notice([dat(820), dat(821)]);
        }
        c.selection = null; c.preview = null;
        c.send({ type: 'resign' });
        if (choice === 'ungracious') await h.notice([dat(815), dat(816)]);
      });
      return true;
    default:
      return false;
  }
}
