// The app shell without the DOM: the 1024x768 game desktop Port, the menu bar, and the boot
// flow picker -> Game Setup -> the game (main.c:35247 ShowScenarioSelection, main.c:8147
// ShowGameSetup, BeginNewGame: GameInit with the chosen options, the game windows, turn 1). The screens are modal windows in the window manager (src/ui/wm.ts); input
// goes through it, so keys reach only the top modal and one key press never reaches two
// windows. The menu bar comes first: a press in it (or anywhere while a menu is open) belongs
// to the menu tracker (src/ui/menus.ts) even with a modal up, as on the Mac (MenuSelect runs
// from the modal filter too, so File and Game work at the picker). src/main.ts connects it to the canvas, the pointer and the keyboard.
import { makeGamePort } from '../gfx/gameport';
import { Port } from '../gfx/port';
import { rect } from '../gfx/bitmap';
import type { Assets, MenuDef, MenuItemDef } from '../data/assets';
import { newSetup, type SetupState } from '../engine/setup';
import type { Rect } from '../gfx/bitmap';
import type { ZoomLevel } from './game/wide';
import { apply, type Command, type GameEvent } from '../engine/commands';
import { MapInput } from './game/mapinput';
import { loadWorld } from '../data/world';
import { randomFile, randomInfo } from '../data/randomMap';
import type { ScenarioInfo } from '../data/assets';
import { RandomWorldScreen } from './randomworld';
import { decodeSave } from '../engine/save';
import { NoticeWindow } from './game/notice';
import { mapTitle, savedScenario } from './files';
import type { World } from '../data/world';
import type { GameState } from '../engine/state';
import { newGame } from '../engine/init';
import { GameController, openGameWindows } from './game/controller';
import { PANEL_COMMANDS, panelHidden } from './game/panels';
import { gameLayout } from './game/layout';
import { GameFlow } from './game/flow';
import { commandEnabled as gameCommandEnabled, menuTitles , CMD } from './game/menus';
import { MenuBar } from './menubar';
import { MenuTracker } from './menus';
import { PickerScreen } from './picker';
import { SetupScreen } from './setup';
import { WindowManager } from './wm';
import { NO_MODS, type KeyEv, type Mods, type MouseEv } from './events';
import { Files, type PickOpen } from './files';
import { MemorySaveStore, type SaveStore } from './saves';
import { exportSaveFile, type SaveFileDeps } from './savefile';
import { TouchAdapter } from './touch';
import { AskWindow } from './game/askwin';
import { AUTOSAVE_SLOT, autosaveOn, setAutosave } from './autosave';
import { encodeSave } from '../engine/save';
import { MUSIC, musicEnabled, selectMusic, setMusicEnabled } from '../audio/music';
import { playVoice, voiceSeconds, VOICE } from '../audio/voice';
import { drawHelmet, showHelmet, hideHelmet, voiceSecondsToTicks, type HelmetDeps } from './game/helmet';
import { SoundVolumesWindow } from './game/volumewin';
import { LobbyScreen } from './lobby';
import { openRelay, resolveHubUrl } from '../net/relay';
import { Lobby, roomCode } from '../net/multi';
import { NetSession } from '../net/session';

export const SCREEN_W = 1024, SCREEN_H = 768;
/** main.c:35132: at the picker Edit..History (menus 3-8) are disabled; File, Game stay enabled. */
const MENU_IDS_DISABLED_MODAL = [3, 4, 5, 6, 7, 8];
/** The music switch's command. Not one of the original's: its music level is the Music slider
 *  ('musi') of Game > Sound Volumes… (command 1908, View 2010, PPC FUN_10074f40), which the
 *  replica does not build; the switch is its item, right under Sound Volumes… in the Game menu.
 *  Its text says what choosing it does, as the original's own toggles do ("Hide Strategy Map
 *  Window"). The choice persists (wl.music, src/audio/music.ts). */
export const CMD_MUSIC = 1909;
/** The web-only Autosave switch (ui/autosave.ts). */
export const CMD_AUTOSAVE = 3613;
/** The web-only Clear Cache & Reload (the original has no such item): drops this
 *  game's caches (the browser HTTP caches and the audio decode cache) and reloads
 *  the page, so a stale asset fix reaches the running game. */
export const CMD_CLEAR_CACHE = 3610;
/** The web-only save-file commands (the original has no such items, the plan's mobile ask 5):
 *  Export Save File serialises the current game to a .w2save (the share sheet where the
 *  platform takes files, else a download); Import Save File reads one back (no store slot). */
export const CMD_EXPORT_SAVE_FILE = 3611, CMD_IMPORT_SAVE_FILE = 3612;
const GAME_MENU = 9, FILE_MENU = 2, CMD_SOUND_VOLUMES = 1908;

/** The app's menus with the music switch after Sound Volumes… (the assets' menus are not changed). */
function withMusicItem(menus: MenuDef[]): MenuDef[] {
  return menus.map(m => {
    if (m.id !== GAME_MENU) return m;
    const items = [...m.items];
    const at = items.findIndex(it => it.command === CMD_SOUND_VOLUMES);
    const item: MenuItemDef = {
      get text() { return musicEnabled() ? 'Turn Music Off' : 'Turn Music On'; },
      key: '', enabled: true, command: CMD_MUSIC, mark: 0, style: 0,
    };
    const autosave: MenuItemDef = {
      get text() { return autosaveOn() ? 'Turn Autosave Off' : 'Turn Autosave On'; },
      key: '', enabled: true, command: CMD_AUTOSAVE, mark: 0, style: 0,
    };
    items.splice(at < 0 ? items.length : at + 1, 0, item, autosave);
    return { ...m, items };
  });
}

/** The Game menu's three window items read Show or Hide (STR# 2010, PPC FUN_1007e314). */
function withWindowItems(menus: MenuDef[], str: readonly string[], game: () => GameController | undefined): MenuDef[] {
  return menus.map(m => m.id !== GAME_MENU ? m : {
    ...m,
    items: m.items.map(it => {
      const command = it.command ?? 0, panel = PANEL_COMMANDS[command];
      if (!panel) return it;
      const at = 2 * (command - CMD.overviewWindow);
      return {
        key: it.key, enabled: it.enabled, command: it.command, mark: it.mark, style: it.style,
        get text() { const c = game(); return (c && panelHidden(c, panel) ? str[at] : str[at + 1]) ?? it.text; },
      };
    }),
  });
}

/** The app's File menu with Clear Cache & Reload after Quit (web-only, the assets are unchanged). */
function withClearCacheItem(menus: MenuDef[]): MenuDef[] {
  return menus.map(m => {
    if (m.id !== FILE_MENU) return m;
    const items = [...m.items];
    const at = items.findIndex(it => it.command === 36);   // Quit
    const item: MenuItemDef = { text: 'Clear Cache & Reload', key: '', enabled: true, command: CMD_CLEAR_CACHE, mark: 0, style: 0 };
    items.splice(at < 0 ? items.length : at + 1, 0, item);
    // the save-file commands after Revert, before the Quit group (web-only, the plan's ask 5)
    const saveFile: MenuItemDef = { text: 'Export Save File', key: '', enabled: true, command: CMD_EXPORT_SAVE_FILE, mark: 0, style: 0 };
    const importFile: MenuItemDef = { text: 'Import Save File', key: '', enabled: true, command: CMD_IMPORT_SAVE_FILE, mark: 0, style: 0 };
    const revert = items.findIndex(it => it.command === 34);   // Revert
    items.splice(revert >= 0 ? revert + 1 : items.length, 0, saveFile, importFile);
    return { ...m, items };
  });
}

/** Largest uniform scale that keeps the desktop inside the viewport.
 *  Fractional, so a window that is not a multiple of the screen does not letterbox down
 *  to the next integer. Aspect ratio is preserved (the tighter axis wins). */
export function fitScale(viewW: number, viewH: number, screenW = SCREEN_W, screenH = SCREEN_H): number {
  return Math.min(viewW / screenW, viewH / screenH);
}

/** A touch device's wide desktop: the smallest one of at least 1024x768 with the screen's own
 *  shape, so it fills the screen upright or turned. */
export function touchDesktop(viewW: number, viewH: number): { w: number; h: number } {
  const k = Math.max(SCREEN_W / viewW, SCREEN_H / viewH);
  return { w: Math.round(viewW * k), h: Math.round(viewH * k) };
}

/** The touch view's close-up of a window: the scale that fits it (with a margin) in the screen,
 *  and where the canvas's centre goes so the window's centre lands mid-screen. */
export function focusView(win: Rect, desk: { w: number; h: number }, view: { w: number; h: number }):
  { scale: number; x: number; y: number } {
  const gw = win.right - win.left + 16, gh = win.bottom - win.top + 16;
  const scale = Math.min(view.w / gw, view.h / gh);
  const dx = ((win.left + win.right) / 2 - desk.w / 2) * scale, dy = ((win.top + win.bottom) / 2 - desk.h / 2) * scale;
  return { scale, x: view.w / 2 - dx, y: view.h / 2 - dy };
}

/** A client (CSS pixel) position on the scaled canvas back to game coordinates. */
export function toGame(clientX: number, clientY: number, canvasRect: DOMRect, scale: number): { x: number; y: number } {
  return { x: Math.trunc((clientX - canvasRect.left) / scale), y: Math.trunc((clientY - canvasRect.top) / scale) };
}

export type ScreenName = 'boot' | 'picker' | 'setup' | 'lobby' | 'game' | 'randomworld';

/** The seed when none is pinned: the Mac's GetDateTime (seconds since 1904), masked to 31 bits
 *  (the original seeds randSeed from it). The one place outside the engine that makes a seed. */
export function macSeed(ms = Date.now()): number {
  return (Math.trunc(ms / 1000) + 2082844800) & 0x7fffffff;
}

/** Random() (Park-Miller, mod 2^31-1) never leaves a seed of 0 (or 2^31-1, the same residue):
 *  every roll would be 0 and the new game's placement loops would never end. Such a seed, pinned
 *  or from the clock, becomes 1; every other seed is kept. */
export function gameSeed(n: number): number {
  return n % 2147483647 === 0 ? 1 : n;
}

export type AppOptions = { seed?: number; store?: SaveStore; pickOpen?: PickOpen };

/** The page's query (?net=1&room=CODE at the network lobby; main.ts owns the params object). */
function devParams(): URLSearchParams {
  return typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);
}

export class App {
  port: Port;
  readonly menuBar: MenuBar;
  readonly wm = new WindowManager();
  readonly menus: MenuTracker;
  /** The current press belongs to the menu tracker (its release and cancel go there). */
  private menuPress = false;
  /** The top modal's name last seen ('boot' before the first window). */
  private lastName: ScreenName = 'boot';
  /** The screen last drawn into the port (a window takes keys once it has been drawn). */
  drawnName: ScreenName = 'boot';
  setup: SetupState | null = null;
  /** The running game (null before Begin Game). */
  game: { ctl: GameController; flow: GameFlow } | null = null;
  /** A game is up, before its first turn plays (main.ts fits the screen to the window). */
  onGameStart: () => void = () => {};
  /** The game's seed (?seed=N in development builds, else the clock at Begin Game). */
  seed: number | null = null;
  /** Called whenever the port needs redrawing (main.ts schedules a frame). */
  onInvalidate: () => void = () => {};
  /** PICT 1050 / 1051 for the helmet (the app's assets). */
  private helmetDeps: HelmetDeps;
  /** The pointer's cursor: crsr id (1000 + map cursor type; -1 = the game's arrow). main.ts
   *  turns it into a CSS cursor; the game's controller reports through setCursor (Task 18 sets
   *  GameController.onCursor = id => app.setCursor(id)). */
  onCursor: (id: number) => void = () => {};
  /** A game flow failed (main.ts shows it like a boot error). */
  onError: (err: unknown) => void = err => { console.error(err); };
  /** The save store (in-memory for tests; IndexedDB in the browser, Task 14). */
  readonly store: SaveStore;
  /** The current save slot's name, or null until the first Save As / Open. */
  saveName: string | null = null;
  /** The save-file deps (the share sheet / download and the import file input; the tests and
   *  main.ts override the DOM bits). */
  saveFileDeps: Partial<SaveFileDeps> = {};
  /** The wide mode's state: the game desktop's viewport (the classic 1024x768 unless the page
   *  resizes it) and the map zoom (1 = the original's 40 px tiles). main.ts sets them from the
   *  persisted choices and the window; the running controller follows (the layout, the zoom). */
  viewport: { width: number; height: number } = { width: SCREEN_W, height: SCREEN_H };
  zoom: ZoomLevel = 1;
  /** Resizes the game desktop (wide mode): a fresh Port, the running controller relaid out with
   *  the zoom kept. No-op when the size is unchanged. */
  setViewport(width: number, height: number): void {
    if (width === this.viewport.width && height === this.viewport.height) return;
    this.viewport = { width, height };
    this.port = makeGamePort(this.a, width, height);
    const ctl = this.game?.ctl;
    if (ctl) { ctl.layout = gameLayout(this.viewport, this.zoom, this.docked); }
    this.menuBarLaidOut = false;
    this.onInvalidate();
  }

  /** Sets the map zoom (the +/− control, a wheel or a pinch): the running controller follows. */
  setZoom(z: ZoomLevel): void {
    if (z === this.zoom) return;
    this.zoom = z;
    const ctl = this.game?.ctl;
    if (ctl) { ctl.setZoom(z); }
    this.onInvalidate();
  }

  /** Zooms one step in / out around the view-local focus (a pinch's centre or the wheel). */
  zoomStep(dir: 1 | -1, focus?: { x: number; y: number } | null): void {
    const ctl = this.game?.ctl;
    if (!ctl || !ctl.zoomStep(dir, focus ?? null)) return;
    this.zoom = ctl.zoom;
    this.onInvalidate();
  }

  /** A resized port needs the menu bar's StringWidth pass again (its laid-out flag is sticky). */
  private menuBarLaidOut = false;
  /** The touch adapter (ui/touch.ts): one-finger pans, taps through the pad, the pinch zooms
   *  (main.ts feeds it the canvas's touch pointer stream; the mouse stream is untouched). */
  readonly touch = new TouchAdapter({
    viewOf: () => (this.game ? { ...this.game.ctl.view } : { x: 0, y: 0 }),
    setView: (x, y) => { this.game?.ctl.setView(x, y); },
    mouseDown: e => { this.mouseDown(e); },
    mouseUp: e => { this.mouseUp(e); },
    invalidate: () => this.onInvalidate(),
    trackpad: () => this.trackpad,
    mouseMove: e => { this.mouseMove(e); },
    inspect: e => { this.inspect(e); },
    direct: (x, y) => {
      const r = this.game?.ctl.layout.places?.overview;
      return !this.focusRect() && (this.onEsc(x, y) || (!!r && x >= r.left && x < r.right && y >= r.top && y < r.bottom));
    },
    bounds: () => this.pointerArea ?? { x: 0, y: 0, ...this.viewport },
    zoomStep: (dir, focus) => {
      const ctl = this.game?.ctl;
      if (!ctl) return this.zoom;
      // the pinch's centre is in game px; the controller takes it in the map view's
      const L = ctl.layout, f = { x: focus.x - L.mapContent.left, y: focus.y - L.mapContent.top };
      ctl.zoomStep(dir, f.x >= 0 && f.x < L.mapViewW && f.y >= 0 && f.y < L.mapViewH ? f : null);
      this.zoom = ctl.zoom;
      return this.zoom;
    },
  });
  /** The window a small screen should zoom in on: the front dialog or pre-game screen. */
  focusRect(): Rect | null { return this.wm.topModal()?.frame() ?? null; }
  /** What the touch pointer is kept inside while zoomed in (main.ts sets it). */
  pointerArea: { x: number; y: number; width: number; height: number } | null = null;
  /** Touch view: the panels in a fixed right-hand column (main.ts sets it on touch devices). */
  docked = false;
  /** Touch trackpad mode (ui/mobile.ts; main.ts sets it). */
  trackpad = false;
  /** A long press on the map: the details of the ruin, temple or city there. */
  inspect(e: MouseEv): void {
    if (this.menus.open || this.wm.topModal()) return;
    const ctl = this.game?.ctl;
    if (ctl) new MapInput(ctl).inspect(e);
  }
  /** File menu flows against `store`. */
  readonly files: Files;
  setCursor(id: number): void { this.onCursor(id); }

  constructor(private readonly a: Assets, private readonly opts: AppOptions = {}) {
    this.port = makeGamePort(a, SCREEN_W, SCREEN_H);
    this.menuBar = new MenuBar(withWindowItems(withClearCacheItem(withMusicItem(a.menus)), a.strings['2010'] ?? [], () => this.game?.ctl));
    for (const id of MENU_IDS_DISABLED_MODAL) this.menuBar.setEnabled(id, false);
    this.wm.onInvalidate = () => this.onInvalidate();
    this.wm.onPlainPointer = () => this.game?.ctl.setCursor(-1);
    this.helmetDeps = { head: () => a.pict(1050), blink: () => a.pict(1051) };
    this.menus = new MenuTracker(this.menuBar, c => this.commandEnabled(c));
    this.store = opts.store ?? new MemorySaveStore();
    this.files = new Files({
      store: this.store,
      a,
      wm: this.wm,
      getCtl: () => this.game?.ctl ?? null,
      getFlow: () => this.game?.flow ?? null,
      getName: () => this.saveName,
      setName: n => {
        this.saveName = n;
        if (this.game) this.game.ctl.saveName = n;
      },
      pickOpen: opts.pickOpen,
    });
  }

  /** Whether menu command `cmd` is enabled: the music switch and Sound Volumes… always (their
   *  menu decides — the original opens the dialog from the picker too); during a game the
   *  phase rules (ui/game/menus.ts); before one, none. */
  commandEnabled(cmd: number): boolean {
    if (cmd === CMD.newGame) return true;
    if (cmd === CMD_MUSIC || cmd === CMD_AUTOSAVE || cmd === CMD_SOUND_VOLUMES) return true;   // whenever the Game menu is enabled
    if (cmd === CMD_CLEAR_CACHE) return !!this.menuBar.isEnabled(FILE_MENU);
    // on the scenario list, a saved game can be opened before any game is running
    if (!this.game && (cmd === CMD.open || cmd === CMD_IMPORT_SAVE_FILE)) return this.atPicker();
    // a network game's seats are the lobby's: no Game Settings there
    if (cmd === CMD.gameSettings && this.netSession) return false;
    return this.game ? gameCommandEnabled(this.game.ctl, cmd) : false;
  }
  /** A chosen menu command (mouse or Command key): file commands go to Files, the rest to the flow. */
  command(cmd: number): void {
    if (cmd === CMD_MUSIC) { setMusicEnabled(!musicEnabled()); this.onInvalidate(); return; }
    if (cmd === CMD_CLEAR_CACHE) { clearCachesAndReload(); return; }
    if (cmd === CMD_AUTOSAVE) { setAutosave(!autosaveOn()); this.onInvalidate(); return; }
    if (cmd === CMD_SOUND_VOLUMES) { this.showSoundVolumes(); return; }
    if (cmd === CMD.newGame) { void this.newGame().catch(err => this.onError(err)); return; }
    if (!this.game) {
      if (cmd === CMD_IMPORT_SAVE_FILE && this.atPicker()) this.onImportSaveFile();
      else if (cmd === CMD.open && this.atPicker()) void this.openFromPicker().catch(err => this.onError(err));
      return;
    }
    if (cmd === CMD_EXPORT_SAVE_FILE) {
      // the current game as a device file: the share sheet where files are sharable, else the
      // download (ui/savefile.ts); the store's slots are untouched
      void exportSaveFile({
        exportText: () => this.files.exportText(),
        importText: t => this.files.importText(t),
        saveName: () => this.saveName,
        ...this.saveFileDeps,
      }).catch(err => this.onError(err));
      return;
    }
    if (cmd === CMD_IMPORT_SAVE_FILE) { this.onImportSaveFile(); return; }
    if (cmd === 20 || cmd === 30 || cmd === 32 || cmd === 34 || cmd === 1907) {
      this.files.command(cmd);
      return;
    }
    this.game.flow.command(cmd);
  }
  /** The scenario list, while it is up. */
  private picker: PickerScreen | null = null;
  private atPicker(): boolean { return !!this.picker && this.wm.topModal() === this.picker; }

  private async openFromPicker(): Promise<void> {
    const name = await this.files.choose();
    if (name === null) return;
    const text = await this.store.read(name);
    if (text !== undefined) await this.openSaveText(text, name);
  }

  /** A save document from a slot or a device file: loaded into the running game, or, from the
   *  scenario list, it starts one. A file that is no save of ours says so and changes nothing. */
  async openSaveText(text: string, name: string | null): Promise<void> {
    try {
      decodeSave(text, loadWorld(this.a, this.saveMap(text).file));
    } catch (err) {
      console.warn('open failed', err);
      if (this.game) loadWorld(this.a, this.game.ctl.w.scenario.file);   // the check picked its art sets
      const n = new NoticeWindow(['That file cannot be opened.', 'It is not a saved game.']);
      await this.wm.run(n, n.closed);
      return;
    }
    if (this.game) await this.files.applyLoaded(text, name);
    else this.picker?.load(text, name);
  }

  private saveMap(text: string): { file: string; name: string } {
    const file = savedScenario(text);
    return { file, name: mapTitle(this.a, file) };
  }

  /** The game a save was made in: its map and windows, then the save applied as File > Open does. */
  private startLoaded(text: string, name: string | null): void {
    const map = this.saveMap(text), world = loadWorld(this.a, map.file);
    this.openGame(world, decodeSave(text, world), map.name);
    selectMusic(MUSIC.turn);
    this.game!.flow.spawn(this.files.applyLoaded(text, name));
  }

  /** Back to the scenario picker: the page starts over (its stored saves and settings stay). */
  restart: () => void = () => location.reload();
  /** Keeps the running game in the Autosave slot before the page reloads. True when there is
   *  nothing to lose or it was written. */
  async keepGame(): Promise<boolean> {
    const s = this.game?.ctl.state;
    if (!s || s.over) return true;
    if (s.pending || s.decision) return false;
    try { await this.store.write(AUTOSAVE_SLOT, encodeSave(s)); return true; } catch { return false; }
  }
  private asking = false;
  /** File > New: with a game running, Save / Don't Save / Cancel first. */
  private async newGame(): Promise<void> {
    if (!this.game) { this.restart(); return; }
    if (this.asking) return;
    this.asking = true;
    try {
      const s = this.game.ctl.state, savable = !s.over && !s.pending && !s.decision;
      const ask = savable
        ? new AskWindow(['New Game', 'Save this game first?'], undefined, { yes: 'Save', no: 'Cancel', other: "Don't Save" })
        : new AskWindow(['New Game', 'Leave this game?']);
      const answer = await this.wm.run(ask, ask.closed);
      if (!answer.yes && !answer.other) return;
      // the Autosave slot is the next game's to overwrite: saving from it takes a name
      if (answer.yes && savable && !(await this.files.save(this.saveName === AUTOSAVE_SLOT))) return;
      this.restart();
    } finally { this.asking = false; }
  }
  /** A turn has ended: the game as it now stands goes to the Autosave slot (not the player's
   *  own save). A failed write (storage full, private mode) must not stop the game. */
  private autosave(): void {
    const s = this.game?.ctl.state;
    if (!s || !autosaveOn() || s.over || s.pending || s.decision) return;
    void this.store.write(AUTOSAVE_SLOT, encodeSave(s)).catch(err => console.warn('autosave failed', err));
  }

  /** Import Save File: the hidden file input's picker (main.ts owns the input and feeds the
   *  text back through Files.importText). */
  onImportSaveFile: () => void = () => {};

  /** Game > Sound Volumes… (main.c ShowSoundVolumesDialog, command 1908): the modal slider
   *  dialog. The audio modules read the values live, so the music shifts as a slider moves;
   *  the dialog holds the flow exactly like the original's modal loop. */
  private showSoundVolumes(): void {
    const win = new SoundVolumesWindow(this.a);
    void this.wm.run(win, win.closed).then(() => this.onInvalidate());
    this.onInvalidate();
  }

  /** The network lobby (File > New with ?net=1, the Phase A screen; ui/lobby.ts): the host
   *  opens a room (the code shows for sharing), a joiner lands in the same room by code
   *  (?room=). Start resolves with the broadcast seed+setup; both devices then run the same
   *  newGame (startGame takes the seed override). The lobby stays under the game (its relay
   *  lives on for Phase B's turn relay). */
  private async runLobby(joinRoom: string | null): Promise<void> {
    const code = joinRoom ?? roomCode();
    const relay = openRelay({ room: code, name: this.netName(), url: resolveHubUrl() });
    const screen = new LobbyScreen(this.a);
    screen.code = code;
    const seed = gameSeed(this.opts.seed ?? macSeed());
    // build the machine once the relay knows us (the roster carries our peer id); the host
    // (the tab that opened the room, not a ?room= joiner) publishes the first config: the
    // default scenario, the first used side claimable
    let lobby: Lobby | null = null;
    const firstRoster = new Promise<void>(res => {
      relay.onroster = peersList => {
        const me = peersList.find(p => p.id === relay.selfId);
        if (!me) return;
        if (!lobby) {
          lobby = new Lobby(relay, me, peersList);
          screen.lobby = lobby;
          screen.selfId = me.id;
          screen.seed = seed;
          // every machine change redraws through the screen (its pump stores the view)
          lobby.onView = v => { screen.pump(v); this.onInvalidate(); };
          if (joinRoom === null) {
            const idx = 0;
            const info = this.a.scenarios[idx]!;
            const firstUsed = Math.max(0, info.sides.findIndex(s => s.used));
            lobby.publishConfig({ scenario: idx, scenarioName: info.name, claimable: [firstUsed] });
          }
          res();
        }
        screen.pump(lobby.view());
        this.onInvalidate();
      };
    });
    this.wm.add(screen);
    this.onInvalidate();
    await firstRoster;
    // the machine's changes pump the screen (wired at construction); the screen resolves
    // its done with wl2:lobby:start (or cancels)
    const result = await screen.done;
    if (result.kind !== 'lobbyStart' || !lobby) { relay.close(); this.wm.remove(screen); return; }
    this.startNetGame(result.view.started!.setup, result.view.started!.seed, lobby, relay);
  }

  /** The relay display name: the wl2 stored name, else 'Player'. */
  private netName(): string {
    try { return localStorage.getItem('wl2.name') ?? 'Player'; } catch { return 'Player'; }
  }

  /** The live multiplayer session (null outside a net game): the game's sends go through it
   *  (the host applies and broadcasts; a client relays), and every broadcast replays the
   *  engine's events through the flow while the turn runs on another device. */
  netSession: NetSession | null = null;

  /** Starts the network game (runLobby's tail): as startGame, with the host's seed, and the
   *  turn relay wired — the host's device applies every command (its own and the remotes');
   *  a client's device sends its claimed side's commands and renders the broadcasts. */
  private startNetGame(st: SetupState, seed: number, lobby: Lobby | null, relay: import('../net/relay').Relay | null): void {
    const info = this.a.scenarios[st.scenario]!;
    const world = loadWorld(this.a, info.file);
    this.seed = seed;
    this.saveName = null;
    const start = newGame(world, st, seed);
    const ctl = new GameController(this.a, world, start.state);
    ctl.layout = gameLayout(this.viewport, this.zoom, this.docked);
    ctl.minZoom = this.docked ? -1 : 1;
    ctl.zoom = Math.max(ctl.minZoom, this.zoom) as ZoomLevel;
    ctl.mapName = info.name;
    ctl.onChange = () => this.onInvalidate();
    ctl.onCursor = id => this.setCursor(id);
    openGameWindows(this.wm, ctl);
    const flow = new GameFlow(this.a, this.wm, ctl);
    flow.screen = () => this.viewport;
    this.game = { ctl, flow };
    this.onGameStart();
    flow.onSaveAndEndTurn = () => this.command(CMD.saveAndEndTurn);
    if (lobby && relay) {
      // the turn relay (Phase B): the host's device applies every command (its own and the
      // remotes'); a client's device sends its claimed side's commands and renders the
      // broadcasts. The session's sends replace the controller's local apply; the broadcasts
      // replay through the flow — the claimed side's own turns keep the controls, a remote
      // side's turn lands in the 'remote' phase (controls grey, the strips light the side).
      const session = new NetSession(relay, lobby, world, c => {
        const before = ctl.state, sel = ctl.selection;
        const r = apply(before, c, world);
        ctl.state = r.state;
        if (r.events.some(e => e.type === 'battle'))
          ctl.display = { map: before, info: before, selection: sel };
        else if (r.events.some(e => e.type === 'treaty'))
          ctl.display = { map: null, info: before, selection: null };
        ctl.onChange();
        return r;
      });
      this.netSession = session;
      session.begin(start.state);
      ctl.viewer = session.view().mySide ?? -1;   // the claimed side's fog (Phase C; -1 watches)
      ctl.send = (c: Command): GameEvent[] => session.send(c);
      session.onReplay = (state, events) => {
        // the broadcast's state is already ctl.state (the apply replaced it on the host;
        // the client's was decoded) — the events play exactly like a local turn's: the
        // claimed side's own turn keeps the controls, another side's lands in 'remote'
        const mine = session.view().mySide === state.current;
        ctl.viewer = session.view().mySide ?? -1;
        flow.spawn(flow.play(events, mine ? null : state.current));
      };
    }
    this.onInvalidate();
    flow.onError = err => this.onError(err);
    flow.onTurnEnded = () => this.autosave();
    flow.spawn(flow.play(start.events));
  }

  /** The current screen: 'game' while a game runs (its banner and windows are modals over it),
   *  else the top modal window's name (the last one between two windows). */
  get screenName(): ScreenName {
    if (this.game) return 'game';
    const m = this.wm.topModal();
    if (m) this.lastName = m.name as ScreenName;
    return this.lastName;
  }
  /** The helmet's tick counter, advanced once per rendered frame while it shows (the
   *  blink reads it; the flow's pause drives the timing, the render only samples it). */
  private helmetTicks = 0;
  /** Begin Game: GameInit with the chosen options (newGame), the game windows, then turn 1's
   *  events (banner, hero offer, production windows) play. The new controller takes the wide
   *  mode's state: the layout of the current viewport and the persisted zoom level. The seed
   *  override is the network lobby's (the host's broadcast seed; the local game rolls its own). */
  private startGame(st: SetupState, seedOverride?: number, info: ScenarioInfo = this.a.scenarios[st.scenario]!): void {
    const world = loadWorld(this.a, info.file);
    const seed = seedOverride ?? gameSeed(this.opts.seed ?? macSeed());
    this.seed = seed;
    this.saveName = null;
    const start = newGame(world, st, seed);
    const flow = this.openGame(world, start.state, info.name);
    flow.spawn(flow.play(start.events));
  }

  private openGame(world: World, state: GameState, mapName: string): GameFlow {
    const ctl = new GameController(this.a, world, state);
    ctl.layout = gameLayout(this.viewport, this.zoom, this.docked);
    ctl.minZoom = this.docked ? -1 : 1;
    ctl.zoom = Math.max(ctl.minZoom, this.zoom) as ZoomLevel;
    ctl.mapName = mapName;
    ctl.onChange = () => this.onInvalidate();
    ctl.onCursor = id => this.setCursor(id);
    openGameWindows(this.wm, ctl);
    const flow = new GameFlow(this.a, this.wm, ctl);
    flow.screen = () => this.viewport;
    this.game = { ctl, flow };
    this.onGameStart();
    flow.onSaveAndEndTurn = () => this.command(CMD.saveAndEndTurn);
    this.onInvalidate();
    flow.onError = err => this.onError(err);
    flow.onTurnEnded = () => this.autosave();
    return flow;
  }

  /** The boot flow; resolves when the game (or the random-map placeholder) is up. ?net=1
   *  routes the boot through the network lobby instead of the picker (the Phase A two-tab
   *  story: tab 1 ?net=1 hosts, tab 2 ?net=1&room=CODE joins; the seed and setup then make
   *  both tabs run the same newGame). */
  async run(): Promise<void> {
    // the title music under the picker and Game Setup (main.c:38905 LoadAndPlayMusic(
    // MUSIC_STATE_TITLE) before the splash; PPC FUN_1005887c SelectMusic(0)); it starts with
    // the first gesture (browsers keep the AudioContext silent until then) and loops
    selectMusic(MUSIC.title);
    const net = import.meta.env.DEV ? devParams().get('net') : null;
    if (net === '1') { await this.runLobby(devParams().get('room')); return; }
    for (;;) {
      const picker = new PickerScreen(this.a);
      this.picker = picker;
      const r = await this.wm.run(picker, picker.done);
      this.picker = null;
      if (r.kind === 'load') { this.startLoaded(r.text, r.name); return; }
      // Escape at the picker quits the original (its screens hide first, then the helmet says
      // vquit on the emptied screen, main.c:40290-40301); a page cannot quit, so the picker
      // stays — but the helmet says goodbye as the original would at Quit. With no game up
      // (the picker's Escape), the voice says it without the flow (no blink state to size).
      if (r.kind === 'cancel') {
        if (this.game) await this.game.flow.helmet('1026-vquit').catch(() => {});
        else { showHelmet(this.wm, 0, voiceSecondsToTicks(voiceSeconds(VOICE.vquit))); await playVoice(VOICE.vquit).catch(() => {}); hideHelmet(this.wm); }
        continue;
      }
      let info: ScenarioInfo | undefined, index = -1;
      if (r.kind === 'random') {
        // A Random World's sliders, then "One moment..." (HelmetVoice(SND_VMOMENT), PPC
        // FUN_10088724) while the map is generated
        const dialog = new RandomWorldScreen(this.a);
        const choices = await this.wm.run(dialog, dialog.done);
        if (!choices) continue;
        showHelmet(this.wm, 0, voiceSecondsToTicks(voiceSeconds(VOICE.vmoment)));
        await playVoice(VOICE.vmoment).catch(() => {});
        info = randomInfo(this.a, randomFile(gameSeed(this.opts.seed ?? macSeed()), choices, choices.sets, choices.allies));
        hideHelmet(this.wm);
      } else if (r.kind === 'scenario') { index = r.index; info = this.a.scenarios[index]!; this.a.useSets(null); }
      else continue;
      const st = newSetup(info, index);
      this.setup = st;
      const setup = new SetupScreen(this.a, st);
      setup.openDialog = (w, done) => this.wm.run(w, done);
      const r2 = await this.wm.run(setup, setup.done);
      if (r2.kind !== 'setup') continue;   // Escape in Game Setup: back to the picker
      // Game Setup returns a new state (its clicks go through applySetup); st is the defaults.
      this.setup = r2.state;
      this.startGame(r2.state, undefined, info);
      return;
    }
  }

  /** The desktop, the menu bar, then the windows back to front. Outside the windows the desktop is
   *  plain black: the original shows Mac OS's desktop there, which the replica leaves out. In
   *  wide mode the port is the viewport's size, so the menu bar stretches across the whole top
   *  (the menus stay left-anchored) and the desktop fills the rest; classic clips to 1024x768. */
  render(): void {
    const p = this.port, screen = rect(0, 0, p.width, p.height);
    p.origin = { x: 0, y: 0 }; p.clip = screen;
    p.rgbForeColor(0, 0, 0); p.paintRect(p.clip);
    if (this.game) {
      const t = menuTitles(this.game.ctl);
      for (const id of this.menuBar.menuIds()) this.menuBar.setEnabled(id, t[id] ?? false);
    }
    this.wm.draw(p);
    // the talking head while a voice line runs (HelmetVoice draws on the WMgr port, under
    // no window): after the windows, before the menu bar
    p.origin = { x: 0, y: 0 }; p.clip = null;
    if (this.wm.helmet) drawHelmet(p, this.wm.helmet, this.helmetDeps, this.helmetTicks++);
    // the menu bar after the windows: it stays in front of them, as on the Mac (its black bottom
    // line, row 19, over the inactive map window's top frame line: banner_t1_full.png)
    p.origin = { x: 0, y: 0 }; p.clip = screen;
    if (!this.menuBarLaidOut) { this.menuBar.layout(p); this.menuBarLaidOut = true; }
    if (!this.barHidden) this.menuBar.draw(p);
    p.origin = { x: 0, y: 0 }; p.clip = null;
    this.menus.draw(p);
    this.drawnName = this.screenName;
  }

  /** The touch view's game has no menu bar: the ⋯ button's sheet stands in (ui/menusheet.ts). */
  private get barHidden(): boolean { return !!this.game?.ctl.layout.dock; }

  /** 'beep' for a press outside the modal window (SysBeep; sound is milestone 5). */
  /** The press is on the touch view's title, which is its Escape key. */
  private onEsc(x: number, y: number): boolean {
    const t = this.game?.ctl.layout.title;
    return !!t && x >= t.left && x < t.right && y >= t.top && y < t.bottom;
  }
  mouseDown(e: MouseEv): 'beep' | void {
    if (this.onEsc(e.x, e.y)) { this.key({ key: 'Escape', repeat: false, mods: NO_MODS }); this.onInvalidate(); return; }
    if (!this.barHidden && this.menus.mouseDown(e)) { this.menuPress = true; this.onInvalidate(); return; }
    return this.wm.mouseDown(e);
  }
  mouseMove(e: MouseEv): void {
    if (this.menus.open) { this.menus.mouseMove(e); this.onInvalidate(); return; }
    this.wm.mouseMove(e);
  }
  mouseUp(e: MouseEv): void {
    if (!this.menuPress) { this.wm.mouseUp(e); return; }
    this.menuPress = false;
    const cmd = this.menus.mouseUp(e);
    this.onInvalidate();
    if (cmd !== null) this.command(cmd);
  }
  /** The pointer was cancelled: an open menu closes choosing nothing; a window drag ends
   *  (WindowManager.cancelDrag). */
  cancelDrag(): void {
    if (!this.menuPress) { this.wm.cancelDrag(); return; }
    this.menuPress = false;
    this.menus.cancel();
    this.onInvalidate();
  }
  /** A Shift / Option / Command change without pointer motion (the map cursor follows). */
  modifiers(mods: Mods): void { if (!this.menus.open) this.wm.modifiers(mods); }
  /** The idle pass: the map cursor is recomputed at the pointer (WindowManager.idle). */
  idle(): void { if (!this.menus.open) this.wm.idle(); }
  /** true = a menu or a window used the key. While a menu is open keys go nowhere (MenuSelect
   *  is modal); Escape closes it. Command keys go to the menus first (MenuKey). */
  key(e: KeyEv): boolean {
    if (this.menus.open) {
      if (e.key === 'Escape') { this.menus.cancel(); this.menuPress = false; this.onInvalidate(); }
      return true;
    }
    if (e.mods.command) {
      const cmd = this.menus.keyEquivalent(e);
      if (cmd !== null) { this.command(cmd); this.onInvalidate(); return true; }
    }
    return this.wm.key(e);
  }
  /** true while a text field owns the keyboard (app hotkeys such as F are off). */
  takesText(): boolean { return this.wm.takesText(); }

  /** Dev/test hook: the picker's selected scenario name (null away from the picker). */
  selectedScenarioName(): string | null {
    const s = this.wm.topModal();
    return s instanceof PickerScreen ? this.a.scenarios[s.selected]?.name ?? null : null;
  }

  /** Dev/test hook: select a scenario in the picker by name. */
  selectScenario(name: string): void {
    const s = this.wm.topModal();
    if (!(s instanceof PickerScreen)) throw new Error('selectScenario: not at the picker');
    const i = this.a.scenarios.findIndex(sc => sc.name === name);
    if (i < 0) throw new Error(`no scenario ${name}`);
    while (s.selected > i) s.key({ key: 'ArrowUp', repeat: false, mods: NO_MODS });
    while (s.selected < i) s.key({ key: 'ArrowDown', repeat: false, mods: NO_MODS });
    this.onInvalidate();
  }
}

/** Clear Cache & Reload: the browser's Cache Storage and HTTP cache for this origin, then a page
 *  reload (the running game is lost — the item's purpose is picking up a stale-asset fix). The
 *  audio module's decoded-buffer cache dies with the page. */
function clearCachesAndReload(): void {
  if (typeof caches !== 'undefined')
    void caches.keys().then(keys => Promise.all(keys.map(k => caches.delete(k))));
  location.reload();   // the audio decode cache dies with the page
}
