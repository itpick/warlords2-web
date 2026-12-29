// Game > Game Settings (View 3030, PPC FUN_1007b218): per side Human, Enhanced and Observe. OK
// answers the new flags, Cancel null. The 'PowerMac' box (Fast Hidden map, Speed Limit) tunes
// the Mac's drawing and the 'E-mail Game' box sets addresses: both are dimmed.
import type { Assets } from '../../data/assets';
import { rect, insetRect, type Rect } from '../../gfx/bitmap';
import {
  drawDefaultRing, drawEmbossedString, drawT3DButton, drawT3DButtonDisabled, drawT3DCheckBox, drawT3DCluster, drawT3DClusterColor, CREAM,
} from '../../gfx/controls';
import type { Port } from '../../gfx/port';
import type { GameState } from '../../engine/state';
import type { World } from '../../data/world';
import { techFlag } from '../../engine/turnstart';
import type { KeyEv } from '../events';
import { drawDimCheck, SIDE_RGB } from '../setupmore';
import { drawT3DIconButton } from './controlwin';
import type { GameController } from './controller';
import { drawMarble } from './dialogs';
import { Buttons, edges } from './sitewins';

const W = 520, H = 364;
const OK = rect(433, 318, 505, 346), CANCEL = rect(360, 322, 424, 342);
/** 'clu1'..'clu8': two columns of four, 161x75. */
const box = (i: number) => ({ x: i < 4 ? 10 : 179, y: [14, 99, 184, 269][i % 4]! });
const FLAGS = ['human', 'enhanced', 'observe'] as const;
export type SideFlags = Record<(typeof FLAGS)[number], boolean>;

export function sideFlags(s: GameState, w: World): SideFlags[] {
  return s.players.map((p, i) => ({ human: p.human, enhanced: techFlag(w, i, s), observe: p.observe ?? false }));
}

export class SettingsWindow extends Buttons<SideFlags[] | null> {
  readonly name = 'settings';
  readonly flags: SideFlags[];

  constructor(a: Assets, private readonly ctl: GameController) {
    super(a, W, H);
    this.flags = sideFlags(ctl.state, ctl.w);
  }

  protected buttons(): Record<string, Rect> {
    const b: Record<string, Rect> = { ok: OK, cancel: CANCEL };
    this.ctl.state.players.forEach((pl, i) => {
      if (!pl.alive) return;
      const at = box(i);
      FLAGS.forEach((f, k) => { b[`${f}:${i}`] = rect(at.x + 59, at.y + 16 + 17 * k, at.x + 149, at.y + 32 + 17 * k); });
    });
    return b;
  }

  protected press(id: string): void {
    if (id === 'ok') { this.finish(this.flags); return; }
    if (id === 'cancel') { this.finish(null); return; }
    const [f, i] = id.split(':') as [(typeof FLAGS)[number], string];
    const side = this.flags[+i]!;
    // one human side has to stay: this replica's turn loop needs one
    if (f === 'human' && side.human && !this.ctl.state.players.some((pl, k) => k !== +i && pl.alive && this.flags[k]!.human)) {
      this.ctl.onUi({ kind: 'beep' });
      return;
    }
    side[f] = !side[f];
    this.ctl.onChange();
  }

  override key(e: KeyEv): boolean {
    if (e.key === 'Escape') { this.finish(null); return true; }
    if (e.key === 'Enter' || e.key === 'Return') { this.finish(this.flags); return true; }
    return !e.mods.command;
  }

  private label(p: Port, s: string, x: number, y: number): void {
    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    drawEmbossedString(p, s, x, y, CREAM);
  }

  protected paint(p: Port): void {
    const players = this.ctl.state.players;
    drawMarble(p, W, H, edges(W, H, 1008));
    p.clip = rect(0, 0, W, H);
    players.forEach((pl, i) => {
      const at = box(i);
      drawT3DClusterColor(p, rect(at.x, at.y, at.x + 161, at.y + 75), pl.name, SIDE_RGB[i]!);
      // cicn 3020 + level for a computer, 3024/3025 for a human, 3026 for a dead side
      const level = Math.max(0, Math.min(2, pl.level));
      const icon = !pl.alive ? 3026 : this.flags[i]!.human ? 3024 + (i & 1) : 3020 + level;
      drawT3DIconButton(p, rect(at.x + 16, at.y + 25, at.x + 49, at.y + 58), icon, true);
      if (!pl.alive) { this.label(p, this.str(3040, 2, 'Deceased!'), at.x + 62, at.y + 45); return; }
      FLAGS.forEach((f, k) => {
        drawT3DCheckBox(p, at.x + 59, at.y + 16 + 17 * k, this.flags[i]![f]);
        this.label(p, this.str(3030, k + 1, f), at.x + 77, at.y + 27 + 17 * k);
      });
    });
    this.text(p, 347, 17, 162, this.str(3040, 3, 'Settings'), 36, 1);
    drawT3DCluster(p, rect(347, 99, 509, 174), this.str(3040, 5, 'E-mail Game'));
    drawT3DButtonDisabled(p, rect(362, 130, 494, 150), this.str(3010, 16, 'Set Addresses'));
    drawT3DCluster(p, rect(347, 184, 509, 259), this.str(3040, 4, 'PowerMac'));
    drawDimCheck(p, 373, 208, this.str(3030, 4, 'Fast Hidden map'));
    drawDimCheck(p, 373, 225, this.str(3030, 5, 'Speed Limit'));
    drawDefaultRing(p, insetRect(OK, -4, -4));
    drawT3DButton(p, OK, this.str(1000, 5, 'Done'));
    drawT3DButton(p, CANCEL, this.str(1000, 1, 'Cancel'));
  }
}
