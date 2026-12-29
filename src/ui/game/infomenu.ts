// The Reports and History menus' commands: which window each opens. 1500 / 1800 are "Show
// Report" / "Show History": the last tab looked at.
import type { Win, WindowManager } from '../wm';
import type { GameController } from './controller';
import { ReportWindow } from './reportwin';
import { HistoryWindow } from './historywin';
import { TriumphsWindow } from './triumphswin';
import { DiplomacyWindow } from './diplowin';
import { QuestWindow } from './questwin';
import { NoticeWindow } from './notice';

export const isInfoCommand = (cmd: number): boolean =>
  (cmd >= 1500 && cmd <= 1507) || (cmd >= 1800 && cmd <= 1805);

export class InfoMenus {
  private reportTab = 0;
  private historyTab = 0;

  /** The window for `cmd`, its promise resolving when it closes. */
  window(ctl: GameController, cmd: number, wm: WindowManager): { win: Win; done: Promise<void> } {
    const made = this.make(ctl, cmd);
    const win = made as Win & { closed: Promise<void>; onChange?: () => void };
    if ('onChange' in win) win.onChange = () => { ctl.onChange(); wm.onInvalidate(); };
    return { win, done: win.closed };
  }

  private make(ctl: GameController, cmd: number) {
    const a = ctl.a;
    if (cmd === 1506) return new DiplomacyWindow(ctl, 'report');
    if (cmd === 1507) return new QuestWindow(ctl.a, ctl);
    if (cmd === 1805) return new TriumphsWindow(ctl);
    if (cmd >= 1800) {
      // FUN_10037fe4: nothing to show on turn one
      if (ctl.state.turn < 2 || !ctl.state.history?.length) return new NoticeWindow([a.dat[442] ?? '', a.dat[443] ?? '']);
      if (cmd > 1800) this.historyTab = cmd - 1801;
      return new HistoryWindow(ctl, this.historyTab, t => { this.historyTab = t; });
    }
    if (cmd > 1500) this.reportTab = cmd - 1501;
    return new ReportWindow(ctl, this.reportTab, t => { this.reportTab = t; });
  }
}
