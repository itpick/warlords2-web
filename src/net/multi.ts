// The lobby: the room's Warlords II layer on top of the relay (src/net/relay.ts), Phase A.
// One side hosts (its seat is 0: the hub's seq 0 = the room's creator), claims ride the relay
// so everyone sees them, and the host's Start broadcasts the setup + seed every client runs
// newGame from — the same deterministic game on every device (the state hash proves it).
//
// Message namespace (the spec's wl2: prefix; Phase B adds the turn relay here):
//   wl2:lobby:config  host -> all   the lobby's setup: scenario, the human-claimable sides
//   wl2:lobby:claim   any  -> all   a side claimed {side, player} or released {side, null}
//   wl2:lobby:ready   any  -> all   a player's readiness {player, ready}
//   wl2:lobby:start   host -> all   {seed, setup, claims} — the game begins everywhere
//   wl2:lobby:state   host -> joiner (private) the full GameState JSON (save format) mid-lobby
//                                     or on reconnect (Phase B asks for it mid-game)
//   wl2:lobby:wantstate  joiner -> host (private) the request
// Phase B (not wired here) will use wl2:cmd (a command to the host) and wl2:state (the
// broadcast after apply) — the namespace is reserved so the lobby messages never collide.

import { seatOrder, type Relay, type RelayPeer } from './relay';
import type { SetupState } from '../engine/setup';
import type { GameState } from '../engine/state';
import { encodeSave } from '../engine/save';

/** One claimed side: the relay peer (its name is the account name) holding it. */
export interface Claim { side: number; peer: RelayPeer }

/** The lobby from one client's point of view. Claims are per side, keyed by side number. */
export interface LobbyView {
  /** The room's members in seat order (seat 0 = the host). */
  peers: RelayPeer[];
  /** The host: seat 0, null before any roster arrives. */
  host: RelayPeer | null;
  /** I am the host (seat 0): only I may edit the config and Start. */
  amHost: boolean;
  /** The host's setup (the scenario and options); null until the first config arrives. */
  config: LobbyConfig | null;
  /** The side claims, sorted by side number. */
  claims: Claim[];
  /** Ready flags keyed by peer id (the host watches them; Start needs every claim ready). */
  ready: Map<string, boolean>;
  /** The chat lines, oldest last ({player name, text}); the relay carries them to everyone. */
  chat: Array<{ name: string; text: string }>;
  /** True once wl2:lobby:start arrived (the game's seed and setup ride it). */
  started: LobbyStart | null;
}

/** What the host configured: the scenario and which sides humans may claim. The SetupState
 *  itself (options, computer levels) stays the host's choice; it rides wl2:lobby:start. */
export interface LobbyConfig {
  scenario: number;
  scenarioName: string;
  /** The sides open for a human to claim (the host marks them; computers stay unclaimed). */
  claimable: number[];
}

/** wl2:lobby:start's payload: everything a client needs to build the identical game. Claims
 *  ride the wire shape (side + peer id); the receiver rebuilds the RelayPeers from its roster. */
export interface LobbyStart { seed: number; setup: SetupState; claims: Claim[] }

export type LobbyPayload =
  | { type: 'wl2:lobby:config'; config: LobbyConfig }
  | { type: 'wl2:lobby:claim'; side: number; player: string | null }
  | { type: 'wl2:lobby:ready'; player: string; ready: boolean }
  | { type: 'wl2:lobby:chat'; player: string; text: string }
  | { type: 'wl2:lobby:start'; seed: number; setup: SetupState; claims: { side: number; player: string }[] }
  | { type: 'wl2:lobby:wantstate'; from: string }
  | { type: 'wl2:lobby:state'; from: string; save: string };

const isLobbyPayload = (m: { type?: unknown }): m is LobbyPayload =>
  typeof m.type === 'string' && m.type.startsWith('wl2:lobby:');

/** A stable JSON hash of the game state (the seed-agreement proof, the deliverable's
 *  "identical game" check). The save document (encodeSave) is the canonical JSON; its string
 *  hashes through FNV-1a 32 — short, deterministic, enough to prove agreement (a collision
 *  would need both clients to build different games whose saves hash alike). */
export function stateHash(s: GameState): string {
  return fnv1a(encodeSave(s)).toString(16).padStart(8, '0');
}

/** FNV-1a 32 over a UTF-8 string. */
export function fnv1a(text: string): number {
  let h = 0x811c9dc5;
  const bytes = new TextEncoder().encode(text);
  for (const b of bytes) {
    h ^= b;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** A 4-hex-digit room code (the invite): unambiguous characters only. */
export function roomCode(rand: () => number = Math.random): string {
  const ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < 4; i++) code += ALPHABET[Math.trunc(rand() * ALPHABET.length)];
  return code;
}

/** The lobby state machine over a relay. Events in (the UI's clicks), messages in (the relay),
 *  LobbyView out (onView fires on every change). The host owns config + start; anyone claims
 *  and readies; the joiner's Start is following the host's broadcast. */
export class Lobby {
  onmessage: (m: LobbyPayload) => void = () => {};
  /** Every view change (including ones caused by our own actions). */
  onView: (v: LobbyView) => void = () => {};
  /** The host received a state request: serve it here (return the save JSON). */
  onWantState: (who: RelayPeer) => Promise<string> | string = () => '';

  private readonly peers = new Map<string, RelayPeer>();
  private config: LobbyConfig | null = null;
  private readonly claims = new Map<number, string>();   // side -> peer id
  private readonly ready = new Map<string, boolean>();
  private started: LobbyStart | null = null;
  /** The chat lines (the relay's; everyone keeps the same log). */
  private chatLines: Array<{ name: string; text: string }> = [];
  /** Claims this client has staked but not yet seen echoed (its own optimistic view). */
  private pending: Claim | null = null;

  constructor(private readonly relay: Relay, private readonly self: RelayPeer, initialPeers: RelayPeer[] = []) {
    relay.onmessage = m => { if (isLobbyPayload(m)) this.onRelay(m); };
    relay.onroster = peers => { this.setPeers(peers); };
    this.setPeers(initialPeers);   // the roster that may have fired before we existed
  }

  /** The current view (also pushed through onView). */
  view(): LobbyView {
    const peers = seatOrder(this.peers.values());
    const host = peers[0] ?? null;
    const claims = [...this.claims.entries()]
      .map(([side, pid]) => ({ side, peer: this.peers.get(pid) ?? { id: pid, name: '?', seq: -1 } }))
      .sort((a, b) => a.side - b.side);
    if (this.pending) claims.push(this.pending);
    return {
      peers, host,
      amHost: host?.id === this.self.id,
      config: this.config,
      claims: claims.filter((c, i) => claims.findIndex(x => x.side === c.side) === i),
      ready: new Map(this.ready),
      chat: [...this.chatLines],
      started: this.started,
    };
  }

  /** Sends one chat line to the room (the relay carries it; my view gains it on the echo). */
  say(text: string): void {
    const t = text.trim();
    if (!t) return;
    this.relay.send({ type: 'wl2:lobby:chat', player: this.self.id, text: t });
    // the channel relay does not echo to the sender: log my own line at once
    this.chatLines.push({ name: this.self.name, text: t });
    if (this.chatLines.length > 200) this.chatLines.splice(0, this.chatLines.length - 200);
    this.emit();
  }

  /** My relay peer id (the ready map's key from the outside). */
  selfId(): string { return this.self.id; }

  private emit(): void { this.onView(this.view()); }

  private setPeers(peers: RelayPeer[]): void {
    const before = this.peers.size;
    this.peers.clear();
    for (const p of peers) this.peers.set(p.id, p);
    // a departed peer's claims and readiness go with it (the side frees for another claim)
    for (const [side, pid] of [...this.claims]) if (!this.peers.has(pid)) this.claims.delete(side);
    for (const pid of [...this.ready.keys()]) if (!this.peers.has(pid)) this.ready.delete(pid);
    this.emit();
    // a member arrived after the config was published: republish it for the newcomer (the
    // relay has no history — a roster is presence, not state)
    if (this.config && peers.length > before && this.view().amHost) {
      this.relay.send({ type: 'wl2:lobby:config', config: this.config });
    }
  }

  // ---- host: config ---------------------------------------------------------------

  /** The host publishes (or updates) the lobby's config. */
  publishConfig(config: LobbyConfig): void {
    if (!this.view().amHost) throw new Error('lobby: only the host configures');
    this.config = config;
    this.relay.send({ type: 'wl2:lobby:config', config });
    this.emit();
  }

  // ---- anyone: claim + ready ------------------------------------------------------

  /** Claim an unclaimed side (my account name rides the relay envelope). One side per peer;
   *  a side I have staked (pending, echo not back) blocks a second claim. */
  claim(side: number): void {
    if (this.claims.has(side) || this.pending || [...this.claims.values()].includes(this.self.id)) return;
    this.pending = { side, peer: this.self };
    this.relay.send({ type: 'wl2:lobby:claim', side, player: this.self.id });
    this.emit();
  }

  /** Release my claim (or the host's `clear` of any side). */
  unclaim(side: number): void {
    if (this.claims.get(side) !== this.self.id) return;
    this.claims.delete(side);
    this.relay.send({ type: 'wl2:lobby:claim', side, player: null });
    this.emit();
  }

  /** Toggle my readiness (only meaningful with a claim). */
  setReady(ready: boolean): void {
    this.ready.set(this.self.id, ready);
    this.relay.send({ type: 'wl2:lobby:ready', player: this.self.id, ready });
    this.emit();
  }

  // ---- host: start ----------------------------------------------------------------

  /** Every claimed side ready (the host's Start button gates on this). */
  allReady(): boolean {
    const v = this.view();
    return v.claims.length > 0 && v.claims.every(c => this.ready.get(c.peer.id) === true);
  }

  /** The host starts: the seed is born here and broadcast; every client (the host included)
   *  calls newGame(world, setup, seed) with the same SetupState — the identical game. */
  start(seed: number): LobbyStart {
    const v = this.view();
    if (!v.amHost) throw new Error('lobby: only the host starts');
    if (!v.config || !this.startSetup) throw new Error('lobby: no config published');
    const wire: { side: number; player: string }[] = v.claims.map(c => ({ side: c.side, player: c.peer.id }));
    const claims: Claim[] = v.claims.map(c => ({ ...c }));
    const started: LobbyStart = { seed, setup: this.startSetup, claims };
    this.started = started;
    this.relay.send({ type: 'wl2:lobby:start', seed, setup: this.startSetup, claims: wire });
    this.emit();
    return started;
  }

  /** The SetupState Start broadcasts: the host's current one (set before start). */
  startSetup: SetupState | null = null;

  // ---- state sync -----------------------------------------------------------------

  /** A joiner (or a reconnecting device, Phase B) asks the host for the full state. */
  requestState(): void {
    this.relay.sendTo(this.view().host?.id ?? '', { type: 'wl2:lobby:wantstate' });
  }

  /** The host serves the save JSON privately to `who`. */
  sendStateTo(who: string, save: string): void {
    this.relay.sendTo(who, { type: 'wl2:lobby:state', save });
  }

  // ---- the relay in ---------------------------------------------------------------

  /** The session (src/net/session.ts) threads the relay's lobby payloads here: it owns
   *  relay.onmessage once constructed and must not lose the machine's route. */
  relayIn(m: LobbyPayload): void { this.onRelay(m); }

  private onRelay(m: LobbyPayload): void {
    switch (m.type) {
      case 'wl2:lobby:config':
        this.config = m.config;
        this.emit();
        break;
      case 'wl2:lobby:claim': {
        const pid = String(m.player);
        if (pid === '') this.claims.delete(Number(m.side));
        else this.claims.set(Number(m.side), pid);
        if (this.pending && Number(m.side) === this.pending.side) this.pending = null;
        this.emit();
        break;
      }
      case 'wl2:lobby:ready':
        this.ready.set(String(m.player), m.ready === true);
        this.emit();
        break;
      case 'wl2:lobby:chat':
        this.chatLines.push({ name: this.peers.get(String(m.player))?.name ?? '?', text: String(m.text ?? '') });
        if (this.chatLines.length > 200) this.chatLines.splice(0, this.chatLines.length - 200);
        this.emit();
        break;
      case 'wl2:lobby:start': {
        const claims: Claim[] = (m.claims ?? []).map(c => ({
          side: Number(c.side),
          peer: this.peers.get(String(c.player)) ?? { id: String(c.player), name: '?', seq: -1 },
        }));
        this.started = { seed: Number(m.seed), setup: m.setup, claims };
        this.emit();
        break;
      }
      case 'wl2:lobby:wantstate':
        void Promise.resolve(this.onWantState(this.peers.get(m.from) ?? { id: m.from, name: '?', seq: -1 }))
          .then(save => this.sendStateTo(m.from, save));
        break;
      case 'wl2:lobby:state':
        this.onmessage(m);
        break;
    }
  }

  close(): void { this.relay.close(); }
}
