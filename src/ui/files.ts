// File menu flows: Open 20, Save 30, Save As 32, Revert 34, Save and End Turn 1907. The name
// window and the Revert question are AskWindow (Views 3400 / 3410). Open uses pickOpen until
// Task 14's Load Game window.
import type { Assets } from '../data/assets';
import { capitalXY } from '../engine/armies';
import { encodeSave, decodeSave } from '../engine/save';
import { AskWindow } from './game/askwin';
import type { GameController } from './game/controller';
import type { GameFlow } from './game/flow';
import type { WindowManager } from './wm';
import type { SaveStore } from './saves';

export type PickOpen = (names: string[]) => Promise<string | null>;

export type FilesDeps = {
  store: SaveStore;
  a: Assets;
  wm: WindowManager;
  getCtl: () => GameController | null;
  getFlow: () => GameFlow | null;
  getName: () => string | null;
  setName: (n: string | null) => void;
  pickOpen: PickOpen;
};

export class Files {
  constructor(private readonly d: FilesDeps) {}

  /** Menu commands 20 / 30 / 32 / 34 / 1907. */
  command(cmd: number): void {
    const flow = this.d.getFlow();
    if (!flow) return;
    flow.spawn(this.run(cmd));
  }

  private async run(cmd: number): Promise<void> {
    switch (cmd) {
      case 20: await this.open(); return;
      case 30: await this.save(false); return;
      case 32: await this.save(true); return;
      case 34: await this.revert(); return;
      case 1907: await this.saveAndEndTurn(); return;
    }
  }

  /** Save (false) or Save As (true). With no current name, or always for Save As, asks View 3400. */
  async save(as: boolean): Promise<boolean> {
    const ctl = this.d.getCtl();
    if (!ctl) return false;
    // The save command refuses over / pending / decision: catch that before opening a window.
    if (ctl.state.over || ctl.state.pending || ctl.state.decision) return false;
    let name = this.d.getName();
    if (as || !name) {
      const asked = await this.askName(name ?? 'untitled');
      if (!asked) return false;
      name = asked;
    }
    return this.writeSlot(ctl, name);
  }

  private writeSlot(ctl: GameController, name: string): boolean {
    try {
      ctl.send({ type: 'save' });
      this.d.store.write(name, encodeSave(ctl.state));
      this.d.setName(name);
      ctl.saveName = name;
      ctl.onChange();
      return true;
    } catch {
      // decision / pending / over: the command throws; write nothing and open no window
      return false;
    }
  }

  private async askName(initial: string): Promise<string | null> {
    const a = this.d.a;
    const lines = [a.dat[316] ?? 'Save Game', a.dat[317] ?? 'Type the name of the game', a.dat[318] ?? 'you wish to save'];
    const ask = new AskWindow(lines, initial);
    const ans = await this.d.wm.run(ask, ask.closed);
    if (!ans.yes) return null;
    const t = (ans.text ?? '').trim();
    return t.length > 0 ? t : null;
  }

  async open(): Promise<void> {
    const names = this.d.store.list();
    const chosen = await this.d.pickOpen(names);
    if (chosen === null) return;
    await this.loadName(chosen);
  }

  async loadName(name: string): Promise<void> {
    const text = this.d.store.read(name);
    if (text === undefined) return;
    await this.applyLoaded(text, name);
  }

  /** Replace the live state with a decoded save. `name` null means import with no slot. */
  async applyLoaded(text: string, name: string | null): Promise<void> {
    const ctl = this.d.getCtl(), flow = this.d.getFlow();
    if (!ctl || !flow) return;
    const state = decodeSave(text, ctl.w);
    ctl.state = state;
    ctl.display = null;
    ctl.selection = null;
    ctl.preview = null;
    ctl.anim = null;
    ctl.warAt = null;
    ctl.held = new Map();
    this.d.setName(name);
    ctl.saveName = name;
    const cap = capitalXY(state, state.current);
    ctl.centerOn(cap.x, cap.y);
    ctl.onChange();
    await flow.resumeFromSave();
  }

  async revert(): Promise<void> {
    const name = this.d.getName();
    if (!name) return;
    const lines = ['Revert', 'Revert to the last', 'saved version of', name];
    const ask = new AskWindow(lines);
    const ans = await this.d.wm.run(ask, ask.closed);
    if (!ans.yes) return;
    await this.loadName(name);
  }

  async saveAndEndTurn(): Promise<void> {
    const flow = this.d.getFlow();
    if (!flow) return;
    const ok = await this.save(false);
    if (!ok) return;
    await flow.endTurn();
  }
}
