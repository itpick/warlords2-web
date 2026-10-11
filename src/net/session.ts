// The game session over the lobby (Phase B of the websocket multiplayer spec,
// docs/superpowers/specs/2026-10-11-websocket-multiplayer.md): the host is the one
// authority. Every command a player's device makes goes to the host (wl2:cmd), the host
// applies it with the engine's apply() and broadcasts the resulting state (save format) and
// events (wl2:applied); each device replays the events and renders the state. The RNG lives
// in the state, so the host's apply order is the game — lockstep by construction.
//
//   wl2:cmd      client -> all   {cmd} the sender's command (only the host acts on it)
//   wl2:applied  host   -> all   {seq, save, events, by} the state after the command and the
//                                        events the UI plays; seq counts applications (a gap
//                                        means a missed broadcast: re-request the state)
//
// The turn structure needs no protocol: the state's `current` says whose turn it is. The
// owning device (the lobby's claim) sends its commands; the other devices render — the UI's
// 'remote' phase. Computer sides run on the host (the endTurn apply runs advanceToNextPlayer
// on the host; the aiShow/aiStep events ride the broadcast). A dropped player's side simply
// waits: no device sends its commands, the turn cannot advance (the hot-seat grace).
// Reconnect: the fresh device joins, re-claims its side and asks for the state
// (wl2:lobby:wantstate, the lobby's private channel) — the host serves the running game.
import type { Relay } from './relay';
import type { Lobby } from './multi';
import { stateHash } from './multi';
import type { Command, GameEvent } from '../engine/commands';
import type { GameState } from '../engine/state';
import type { World } from '../data/world';
import { encodeSave, decodeSave } from '../engine/save';

export type SessionPayload =
  | { type: 'wl2:cmd'; cmd: Command }
  | { type: 'wl2:applied'; seq: number; save: string; events: GameEvent[]; by: string };

const isSessionPayload = (m: { type?: unknown }): m is SessionPayload =>
  m.type === 'wl2:cmd' || m.type === 'wl2:applied';

/** The lobby's namespace (the session threads those to the Lobby machine it wraps). */
const isLobby = (m: { type?: unknown }): boolean =>
  typeof m.type === 'string' && m.type.startsWith('wl2:lobby:');

export interface SessionView {
  /** Applications seen (the last wl2:applied's seq; -1 before the first). */
  seq: number;
  /** The current game state (the host's after every apply; a client's after every broadcast). */
  state: GameState | null;
  /** The side I claimed in the lobby, or null (a spectator). */
  mySide: number | null;
  /** The state's current side, or null before the first state. */
  current: number | null;
  /** My side holds the turn: I send commands (the host's UI included). */
  myTurn: boolean;
  /** I am the room's host: my device applies. */
  amHost: boolean;
}

export class NetSession {
  /** Every replay the device should play (a remote command on the host; every broadcast on a
   *  client). `mine` is false: the UI did not initiate, the events need playing. */
  onReplay: (state: GameState, events: GameEvent[], mine: boolean) => void = () => {};
  /** A state request mid-game (the reconnect): the host serves the running game here. */
  onWantState: (who: string) => Promise<string> | string = () =>
    encodeSave(this.state ?? this.lobbyStartState!);
  /** View changes (the app re-renders; tests poll view()). */
  onView: (v: SessionView) => void = () => {};
  /** A client's command could not apply (the engine threw): logged, the game goes on. */
  onError: (err: unknown) => void = err => { console.error(err); };

  /** The state the game began from (served to a joiner before the first broadcast). */
  lobbyStartState: GameState | null = null;

  private seq = -1;
  private state: GameState | null = null;

  constructor(
    private readonly relay: Relay,
    private readonly lobby: Lobby,
    private readonly w: World,
    /** The host's apply: the engine command -> the new state and its events. The UI's own
     *  sender (GameController.send) for the host device, so a local command takes the same
     *  path as a relayed one. */
    private readonly applyCmd: (c: Command) => { state: GameState; events: GameEvent[] },
  ) {
    // chain, not clobber: the Lobby machine's route is the closure it installed on the relay
    // in its own constructor — the session takes the relay over and forwards the lobby's
    // namespace into the machine (relayIn); Lobby.onmessage is the UI's notification hook.
    relay.onmessage = m => {
      if (isLobby(m)) { this.lobby.relayIn(m as never); return; }
      if (isSessionPayload(m)) this.onRelay(m as SessionPayload);
    };
    const want = lobby.onWantState;
    lobby.onWantState = who => {
      // mid-game requests get the running game (the lobby's own initial-state serving stays)
      if (this.state) return Promise.resolve(this.onWantState(String(who)));
      return want(who);
    };
  }

  /** The game is up (both devices, right after newGame): the session tracks it. */
  begin(state: GameState): void {
    this.state = state;
    this.lobbyStartState = state;
    this.emit();
  }

  view(): SessionView {
    const s = this.state;
    const mySide = this.lobby.view().claims.find(c => c.peer.id === this.relay.selfId)?.side ?? null;
    return {
      seq: this.seq,
      state: s,
      mySide,
      current: s ? s.current : null,
      myTurn: s !== null && mySide !== null && s.current === mySide && !s.over,
      amHost: this.lobby.view().amHost,
    };
  }

  private emit(): void { this.onView(this.view()); }

  /** The UI's sender (GameController.send is replaced by this in a net game): the host applies
   *  at once and broadcasts; a client relays and waits for the broadcast (its events arrive
   *  through onReplay). A spectator's command is dropped. */
  send(c: Command): GameEvent[] {
    if (this.lobby.view().amHost) {
      const r = this.applyCmd(c);
      this.publish(r.state, r.events);
      return r.events;                    // the host's UI plays them itself (mine)
    }
    const v = this.view();
    if (v.myTurn) this.relay.send({ type: 'wl2:cmd', cmd: c });
    return [];                            // the broadcast brings the events
  }

  /** The host's publish: seq advances, the state stays, the room hears. `by` is the applier
   *  (always the host's id — the command's sender rides the cmd message, not this). */
  private publish(state: GameState, events: GameEvent[]): void {
    this.state = state;
    this.seq++;
    this.relay.send({ type: 'wl2:applied', seq: this.seq, save: encodeSave(state), events, by: this.relay.selfId });
    this.emit();
  }

  private onRelay(m: SessionPayload & { from?: unknown }): void {
    if (m.type === 'wl2:cmd') {
      if (!this.lobby.view().amHost) return;         // only the host applies
      try {
        const r = this.applyCmd(m.cmd);
        this.publish(r.state, r.events);
        this.onReplay(r.state, r.events, false);     // the host's UI plays a remote command
      } catch (err) { this.onError(err); }
      return;
    }
    // wl2:applied: every device but the applier replays (the hub does not echo the sender,
    // but a `by` guard keeps a local echo from double-playing)
    if (m.by === this.relay.selfId) { this.seq = Number(m.seq); this.emit(); return; }
    try {
      const state = decodeSave(m.save, this.w);
      this.state = state;
      this.seq = Number(m.seq);
      this.emit();
      this.onReplay(state, m.events ?? [], false);
    } catch (err) { this.onError(err); }
  }

  /** The agreed hash (tests and the status line; the deliverable's identical-game check). */
  hash(): string { return this.state ? stateHash(this.state) : ''; }
}
