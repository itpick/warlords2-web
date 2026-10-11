// The network lobby screen (no original counterpart: Phase A of the websocket multiplayer
// spec, docs/superpowers/specs/2026-10-11-websocket-multiplayer.md). Functional-plain, built
// from the app's own controls: the host picks the scenario and marks the sides a human may
// claim, the room code shows for sharing, joiners claim a side (the shields, as in Game
// Setup), everyone readies, the host Starts — setup + seed broadcast, one newGame everywhere.
import type { Port } from '../gfx/port';
import { rect, insetRect, type Rect } from '../gfx/bitmap';
import { drawT3DButton, drawT3DButtonDisabled, drawSunkenText, drawEmbossedString, drawDefaultRing, CREAM } from '../gfx/controls';
import { drawAltDBox, altDBoxFrame } from '../gfx/chrome';
import type { Assets } from '../data/assets';
import { MBAR_HEIGHT } from './menubar';
import { Done, type ScreenResult } from './screen';
import type { KeyEv, MouseEv } from './events';
import type { Win } from './wm';
import { drawSmallShield } from './shields';
import type { Lobby, LobbyView } from '../net/multi';

const SCREEN_W = 1024, SCREEN_H = 768;
const W = 480, H = 360;

const TITLE_R = rect(0, 8, W, 40);
const CODE_R = rect(16, 48, 16 + 200, 48 + 22);
const PEERS_R = rect(16, 78, 16 + 200, 78 + 140);
const SCN_R = rect(16, 228, 16 + 200, 228 + 22);
const SCN_PREV_R = rect(16, 258, 16 + 200, 258 + 40);
const START_R = rect(320, 300, 320 + 140, 300 + 29);
const START_BTN = insetRect(START_R, 4, 4);
const READY_R = rect(320, 264, 320 + 140, 264 + 22);
const SIDES_R = rect(232, 48, 232 + 232, 48 + 240);

/** The side rows inside SIDES_R: one row per scenario side, 24 px tall. */
const SIDE_ROW_H = 24;

export class LobbyScreen implements Win {
  readonly name = 'lobby';
  readonly layer = 'modal' as const;
  private readonly finish = new Done();
  readonly done: Promise<ScreenResult> = this.finish.promise;
  readonly origin: { x: number; y: number };
  /** The lobby machine (src/net/multi.ts); the screen renders its view and feeds it clicks. */
  lobby: Lobby | null = null;
  /** The last view (pushed by onLobbyView; drawn until the next). */
  view: LobbyView | null = null;
  /** Set once wl2:lobby:start arrives: the screen resolves with it (the app starts the game). */
  onStart: ((v: LobbyView) => void) | null = null;
  /** The join flow: the room code this screen shows (the host's own code; a joiner's too). */
  code = '';
  /** Dev hook: the scenario list offset the host pages through (a plain < > pair). */
  scnOffset = 0;

  constructor(private readonly a: Assets) {
    this.origin = {
      x: Math.trunc((SCREEN_W - (W + 2)) / 2),
      y: MBAR_HEIGHT + Math.trunc((SCREEN_H - MBAR_HEIGHT - (H + 2)) / 2),
    };
  }

  frame(): Rect {
    const { x: ox, y: oy } = this.origin;
    return altDBoxFrame(rect(ox, oy, ox + W, oy + H));
  }

  private get v(): LobbyView { return this.view ?? { peers: [], host: null, amHost: false, config: null, claims: [], ready: new Map(), started: null }; }

  draw(p: Port, _active = true): void {
    const { x: ox, y: oy } = this.origin, v = this.v;
    drawAltDBox(p, rect(ox, oy, ox + W, oy + H));
    p.origin = { x: ox, y: oy }; p.clip = rect(0, 0, W, H);
    p.rgbBackColor(0xffff, 0xffff, 0xffff);
    p.drawPicture(1001, 0, 0);   // the marble, as Game Setup's

    p.textFont('Chicago'); p.textSize(12); p.textFace(0);
    drawSunkenText(p, TITLE_R, 'Network game', 'Illuria', 24, 1);
    drawSunkenText(p, CODE_R, `Room ${this.code}`, 'Illuria', 17, 1);

    // the players (seat order; the host first, marked)
    drawSunkenText(p, PEERS_R, v.peers.length
      ? v.peers.map(pp => `${pp.name}${pp.id === v.host?.id ? ' (host)' : ''}`).join(',  ')
      : 'waiting for players…', 'Geneva', 12, 0);

    // the sides: the shield, the claim's player name, and the host's claimable tick
    const info = v.config ? this.a.scenarios[v.config.scenario] : null;
    const rows = info ? info.sides.length : 0;
    for (let i = 0; i < rows; i++) {
      const rowTop = SIDES_R.top + SIDE_ROW_H * i;
      if (rowTop + SIDE_ROW_H > SIDES_R.bottom) break;
      const claim = v.claims.find(c => c.side === i);
      const claimable = v.config?.claimable.includes(i) ?? false;
      drawSmallShield(this.a, p, i, rect(SIDES_R.left + 4, rowTop + 2, SIDES_R.left + 15, rowTop + 16));
      const label = claim
        ? `${info!.sides[i]!.name} — ${claim.peer.name}`
        : info!.sides[i]!.name;
      if (claim) drawEmbossedString(p, label, SIDES_R.left + 22, rowTop + 11, CREAM);
      else if (claimable) drawEmbossedString(p, `${label} (open)`, SIDES_R.left + 22, rowTop + 11, CREAM);
      else { p.rgbForeColor(0xaaaa, 0xaaaa, 0xaaaa); p.moveTo(SIDES_R.left + 23, rowTop + 12); p.drawString(label); }

      // the click targets live in mouseDown; the host's claimable tick draws at the right
      if (v.amHost) {
        p.rgbForeColor(claimable ? 0 : 0xaaaa, claimable ? 0 : 0xaaaa, claimable ? 0 : 0xaaaa);
        p.moveTo(SIDES_R.right - 40, rowTop + 11);
        p.drawString(claimable ? 'human' : 'cpu');
      }
    }

    // the host's scenario choice (a name line + the picker preview; < > pages the list)
    if (v.amHost) {
      const scn = info ? info.name : '(no scenario)';
      drawSunkenText(p, SCN_R, scn, 'Geneva', 12, 0);
      drawT3DButton(p, rect(16, 300, 36, 322), '<');
      drawT3DButton(p, rect(44, 300, 64, 322), '>');
      p.rgbForeColor(0, 0, 0);
      p.moveTo(72, 314); p.drawString('scenario');
      if (v.config) {
        p.textFont('Geneva'); p.textSize(10);
        const desc = info ? info.title : '';
        drawSunkenText(p, SCN_PREV_R, desc, 'Geneva', 10, 0);
        p.textFont('Chicago');
      }
    } else {
      drawSunkenText(p, SCN_R, v.config ? this.a.scenarios[v.config.scenario]?.name ?? '?' : 'waiting for the host…', 'Geneva', 12, 0);
    }

    // ready + start
    const me = v.peers.find(pp => pp.id === this.selfId);
    const myClaim = me ? v.claims.find(c => c.peer.id === me.id) : undefined;
    const ready = me ? (v.ready.get(me.id) ?? false) : false;
    if (myClaim) drawT3DButton(p, READY_R, ready ? 'Not ready' : 'Ready');
    if (v.amHost) {
      const go = v.claims.length > 0 && v.claims.every(c => v.ready.get(c.peer.id) === true);
      if (go) { drawDefaultRing(p, START_R); drawT3DButton(p, START_BTN, 'Start'); }
      else drawT3DButtonDisabled(p, START_BTN, 'Start');
    }

    p.origin = { x: 0, y: 0 }; p.clip = null;
  }

  /** My relay id, set by the app (the lobby knows its own peer). */
  selfId = '';

  /** The lobby view pump: the app re-renders on every change. */
  onLobbyView: (v: LobbyView) => void = () => {};
  /** The app's invalidate (a click or a view change redraws). */
  invalidate: () => void = () => {};

  /** The host publishes a config for `scenario` keeping the current claimable marks. */
  hostScenario(scenario: number): void {
    if (!this.lobby || !this.view?.amHost) return;
    const sides = this.a.scenarios[scenario]?.sides ?? [];
    const claimable = sides.flatMap((s, i) => (s.used && (this.view!.config?.claimable.includes(i) ?? i === 0) ? [i] : []));
    this.lobby.publishConfig({ scenario, scenarioName: this.a.scenarios[scenario]!.name, claimable });
  }

  mouseDown(e: MouseEv): void {
    if (this.finish.finished || !this.lobby || !this.view) return;
    const lx = e.x - this.origin.x, ly = e.y - this.origin.y;
    if (lx < 0 || ly < 0 || lx >= W || ly >= H) return;   // FindWindow: inContent only
    const inR = (r: Rect) => lx >= r.left && lx < r.right && ly >= r.top && ly < r.bottom;
    const v = this.view;

    // a side row: a joiner claims an open claimable side (or releases its own); the host toggles human/cpu
    const info = v.config ? this.a.scenarios[v.config.scenario] : null;
    if (info) for (let i = 0; i < info.sides.length; i++) {
      const rowTop = SIDES_R.top + SIDE_ROW_H * i;
      if (rowTop + SIDE_ROW_H > SIDES_R.bottom) break;
      if (!inR(rect(SIDES_R.left, rowTop, SIDES_R.right, rowTop + SIDE_ROW_H))) continue;
      const myClaim = v.claims.find(c => c.peer.id === this.selfId);
      if (v.amHost) {
        const claimable = v.config!.claimable.includes(i);
        const claimable2 = claimable ? v.config!.claimable.filter(x => x !== i) : [...v.config!.claimable, i];
        this.lobby.publishConfig({ ...v.config!, claimable: claimable2 });
      } else if (!myClaim && (v.config!.claimable.includes(i))) {
        this.lobby.claim(i);
      } else if (myClaim && myClaim.side === i) {
        this.lobby.unclaim(i);
      }
      this.invalidate();
      return;
    }

    if (v.amHost && inR(rect(16, 300, 36, 322))) { this.stepScenario(-1); return; }
    if (v.amHost && inR(rect(44, 300, 64, 322))) { this.stepScenario(1); return; }
    if (inR(READY_R)) {
      const ready = v.ready.get(this.selfId) ?? false;
      this.lobby.setReady(!ready);
      this.invalidate();
      return;
    }
    if (v.amHost && inR(START_R)) {
      if (!(v.claims.length > 0 && v.claims.every(c => v.ready.get(c.peer.id) === true))) return;
      if (!this.lobby.startSetup) return;   // the app sets it before the screen opens
      this.lobby.start(this.seed);
      return;   // the view pump (started != null) resolves the screen
    }
  }

  /** The seed the host broadcasts on Start (the app's gameSeed of its macSeed). */
  seed = 0;

  private stepScenario(dir: number): void {
    if (!this.view?.amHost) return;
    const n = this.a.scenarios.length;
    let i = (this.view.config?.scenario ?? 0) + dir;
    if (i < 0) i = n - 1;
    if (i >= n) i = 0;
    this.hostScenario(i);
    this.invalidate();
  }

  key(e: KeyEv): boolean {
    if (this.finish.finished) return false;
    if (e.key === 'Enter' && this.view?.amHost && this.view.claims.length > 0 &&
        this.view.claims.every(c => this.view!.ready.get(c.peer.id) === true)) {
      if (!this.lobby?.startSetup) return true;
      this.lobby.start(this.seed);
      return true;
    }
    if (e.key === 'Escape') { this.finish.resolve({ kind: 'cancel' }); return true; }
    return false;
  }

  /** The view pump calls this; a start resolves the screen with the seed and setup riding it. */
  pump(v: LobbyView): void {
    this.view = v;
    this.onLobbyView(v);
    if (v.started && !this.finish.finished) this.finish.resolve({ kind: 'lobbyStart', view: v });
  }
}
