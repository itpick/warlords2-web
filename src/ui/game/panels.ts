// The three floating windows the Game menu shows and hides (Strategy Map 1903, Control Window
// 1904, Info Window 1905) and Clean Up Windows (1906).
import type { Win, WindowManager } from '../wm';
import type { GameController } from './controller';
import type { PanelName } from './scaled';

export const PANEL_COMMANDS: Readonly<Record<number, PanelName>> = { 1903: 'overview', 1904: 'control', 1905: 'info' };

type Panels = { wm: WindowManager; wins: Record<PanelName, Win>; hidden: Set<PanelName> };
const games = new WeakMap<GameController, Panels>();

export function registerPanels(wm: WindowManager, ctl: GameController, wins: Record<PanelName, Win>): void {
  games.set(ctl, { wm, wins, hidden: new Set() });
}

export const panelHidden = (ctl: GameController, name: PanelName): boolean => games.get(ctl)?.hidden.has(name) ?? false;

export function togglePanel(ctl: GameController, name: PanelName): void {
  const g = games.get(ctl);
  if (!g) return;
  if (g.hidden.delete(name)) g.wm.add(g.wins[name]);
  else { g.hidden.add(name); g.wm.remove(g.wins[name]); }
  ctl.onChange();
}

/** The original puts its windows back where they belong (FUN_1007c7b4) and leaves hidden ones
 *  hidden. The floating windows cannot be dragged here, so only their stacking order is redone. */
export function cleanUpWindows(ctl: GameController): void {
  const g = games.get(ctl);
  if (!g) return;
  for (const name of ['overview', 'control', 'info'] as const) if (!g.hidden.has(name)) g.wm.add(g.wins[name]);
  ctl.onChange();
}
