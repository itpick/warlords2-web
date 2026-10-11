// The multiplayer transport, Phase A of docs/superpowers/specs/2026-10-11-websocket-multiplayer.md:
// the grown-workspace gamerooms hub (internal/gamerooms) as a typed client, plus an in-page
// BroadcastChannel relay with the same interface for local dev and the tests (two tabs of one
// browser behave like two devices). Production config points VITE_WL2_HUB_URL at the hub; with
// no hub configured (and in every test) openRelay falls back to the channel.
//
// Hub protocol (grown-workspace internal/gamerooms/http.go ServeHTTP, hub.go Serve):
//   GET /api/v1/gamerooms/ws?room=<code>&password=<pw>&name=<display>&game=<label>
//   - the first connection to a code creates the room (and fixes its password); the relay is
//     dumb: every JSON member message is relayed verbatim to the OTHER members with `from`
//     (the hub's peer id) and `name` injected
//   - a `to` field holding a peer id directs one copy to that member only (sendTo)
//   - the joiner is sent {type:'roster', peers:[{id,name,seq}...], you} — seq 0 is the room's
//     creator (the stable seat order every client agrees on) — then {type:'join',from,name,seq}
//     is announced to the others; a departure is {type:'leave',from,name}
//   - the hub's own types are 'join' | 'leave' | 'roster'; the game's payloads are type-prefixed
//     'wl2:...' (the spec) and are forwarded untouched
//
// The normalized interface (onroster) is the roster state both transports derive from the same
// hub messages, so the lobby machine never sees which transport is underneath.

/** One relayed JSON message: the hub's envelope, `from`/`name` always filled on delivery. */
export type RelayMessage = { type: string } & Record<string, unknown>;

/** One member of the room, seat order = join order (seq 0 = the room's creator / host). */
export interface RelayPeer { id: string; name: string; seq: number }

export interface Relay {
  /** Our peer id: the hub assigns it (the roster's `you`); the channel relay makes one. */
  readonly selfId: string;
  /** Game payloads ('wl2:...' and anything not in the hub's own set), `from`/`name` filled. */
  onmessage: (m: RelayMessage) => void;
  /** The full member list, every change, join order stable (sorted by seq then id). */
  onroster: (peers: RelayPeer[]) => void;
  /** The transport went away (WS closed/failed; the channel relay never calls it). */
  onclose: (why: string) => void;
  /** Broadcast to the room's other members (the hub injects from/name). */
  send(msg: Record<string, unknown>): void;
  /** Private delivery to one peer (the hub's `to` field; the channel relay honours it). */
  sendTo(peer: string, msg: Record<string, unknown>): void;
  close(): void;
}

export interface RelayOptions {
  room: string;
  /** The display name the hub relays on every message (each joiner = one account name). */
  name: string;
  /** The hub's ws endpoint, e.g. wss://host/api/v1/gamerooms/ws. Absent: BroadcastChannel. */
  url?: string;
}

/** The hub's ws path (gamerooms http.go wsPath) — resolveHubUrl appends it to a bare origin. */
export const HUB_WS_PATH = '/api/v1/gamerooms/ws';

/** The hub endpoint this build uses: ?hub= overrides (dev), then VITE_WL2_HUB_URL (the
 *  production config), else '' — the BroadcastChannel relay. A bare origin (no path) gets the
 *  hub's ws path appended. */
export function resolveHubUrl(): string {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  let url = '';
  if (typeof location !== 'undefined') url = new URLSearchParams(location.search).get('hub') ?? '';
  if (!url) url = env.VITE_WL2_HUB_URL ?? '';
  if (url && !/^wss?:/i.test(url)) {
    url = (url.startsWith('http') ? url.replace(/^http/i, 'ws') : `wss://${url}`) + HUB_WS_PATH;
  }
  return url;
}

/** A random-enough peer id for the channel relay (the hub makes its own for WS). */
function randomId(): string {
  return Math.random().toString(36).slice(2, 10) + Math.random().toString(36).slice(2, 6);
}

/** Seat order: by seq, ties (a channel-race) by id — every client computes the same list. */
export function seatOrder(peers: Iterable<RelayPeer>): RelayPeer[] {
  return [...peers].sort((a, b) => a.seq - b.seq || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The room's host: seat 0 (the hub's seq 0 = the room's creator). */
export function hostOf(peers: RelayPeer[]): RelayPeer | null {
  return seatOrder(peers)[0] ?? null;
}

const HUB_TYPES = new Set(['join', 'leave', 'roster']);

/** The real hub as a client. `selfId` arrives with the roster; messages sent before it are
 *  dropped by the relay itself (the lobby is not open yet anyway). */
export class WsRelay implements Relay {
  readonly selfId = '';
  onmessage: (m: RelayMessage) => void = () => {};
  onroster: (peers: RelayPeer[]) => void = () => {};
  onclose: (why: string) => void = () => {};
  private readonly ws: WebSocket;

  constructor(opts: RelayOptions) {
    const q = new URLSearchParams({ room: opts.room, name: opts.name, game: 'Warlords II' });
    this.ws = new WebSocket(`${opts.url}?${q}`);
    this.ws.onmessage = ev => {
      let m: RelayMessage;
      try { m = JSON.parse(String(ev.data)) as RelayMessage; } catch { return; }
      if (m.type === 'roster') {
        const peers = (Array.isArray(m.peers) ? m.peers : []) as RelayPeer[];
        Object.defineProperty(this, 'selfId', { value: String(m.you ?? '') });
        this.onroster(seatOrder(peers));
        return;
      }
      if (m.type === 'join') {
        // the roster will not refresh on its own: fold the announced member in
        this.onroster(seatOrder([...this.members, { id: String(m.from), name: String(m.name ?? ''), seq: Number(m.seq ?? 0) }]));
        return;
      }
      if (m.type === 'leave') {
        const from = String(m.from);
        this.onroster(seatOrder(this.members.filter(p => p.id !== from)));
        return;
      }
      this.onmessage(m);
    };
    this.ws.onclose = () => this.onclose('connection closed');
    this.ws.onerror = () => this.onclose('connection error');
  }

  private get members(): RelayPeer[] { return this.lastRoster; }
  private lastRoster: RelayPeer[] = [];

  send(msg: Record<string, unknown>): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  sendTo(peer: string, msg: Record<string, unknown>): void {
    this.send({ ...msg, to: peer });
  }

  close(): void { this.ws.close(); }
}

/** The in-page relay: one BroadcastChannel per room, the hub's envelope and roster emulated so
 *  the lobby machine cannot tell it from WsRelay. The joiner announces itself
 *  (wl2:sys:hello) and each existing member answers privately (wl2:sys:hi, the hub's
 *  send-to) with its seat, so the joiner learns the roster and takes the next seat. */
export class BcRelay implements Relay {
  readonly selfId = randomId();
  onmessage: (m: RelayMessage) => void = () => {};
  onroster: (peers: RelayPeer[]) => void = () => {};
  onclose: (why: string) => void = () => {};
  /** The seat-order members (a read-only view for tests and debugging). */
  get roster(): RelayPeer[] { return seatOrder(this.members.values()); }
  private readonly ch: BroadcastChannel;
  private readonly name: string;
  private seq = 0;
  private members = new Map<string, RelayPeer>();
  private closed = false;

  constructor(opts: RelayOptions) {
    this.name = opts.name;
    this.ch = new BroadcastChannel(`wl2:${opts.room}`);
    this.ch.onmessage = ev => {
      const m = ev.data as RelayMessage;
      if (!m || typeof m.type !== 'string') return;
      // private delivery (the hub's `to`): everyone sees the envelope on the channel, only the
      // named peer's app hands it up
      if (typeof m.to === 'string' && m.to !== this.selfId) return;
      switch (m.type) {
        case 'wl2:sys:hello': {
          // a joiner announced itself: seat it (its seq rides the hello when it knows it) and
          // answer privately so IT learns me
          this.seat(String(m.from), String(m.name ?? ''), Number.isFinite(m.seq) ? Number(m.seq) : undefined);
          this.post({ type: 'wl2:sys:hi', to: String(m.from), seq: this.seq });
          this.emit();
          break;
        }
        case 'wl2:sys:hi': {
          this.seat(String(m.from), String(m.name ?? ''), Number(m.seq));
          if (Number(m.seq) + 1 > this.seq) this.seq = Number(m.seq) + 1;   // the next free seat
          // my own 0 seat was only a claim: if the welcomer holds it, I take the next seat
          const me = this.members.get(this.selfId);
          const want = this.roster.findIndex(p => p.id !== this.selfId && p.seq === (me?.seq ?? 0));
          if (me && want >= 0) { this.seq = me.seq = this.roster[want]!.seq + 1; }
          this.emit();
          break;
        }
        case 'wl2:sys:bye':
          if (this.members.delete(String(m.from))) this.emit();
          break;
        default:
          this.onmessage({ ...m, from: String(m.from), name: String(m.name ?? '') });
      }
    };
    // announce: existing members seat me and answer; I take seat 0 (the room looks empty to me)
    // and give it up when a welcome proves otherwise
    this.post({ type: 'wl2:sys:hello' });
    this.seat(this.selfId, this.name, 0);
    queueMicrotask(() => this.emit());   // after the constructor returns: handlers attach late
  }

  /** Seat a peer: a known seq wins over an unknown one; a self-seat only fills a gap. The
   *  seq is this instance's claim (0 = room creator); once learned, a member's seq is frozen —
   *  a seat number is a room constant (the hub's join-order seq, hub.go peer.seq). */
  private seat(id: string, name: string, seq?: number): void {
    const cur = this.members.get(id);
    if (cur) {
      if (seq !== undefined && seq < cur.seq) { cur.seq = seq; this.members.set(id, { id, name, seq }); }
      return;
    }
    const s = seq ?? this.members.size;
    this.members.set(id, { id, name, seq: s });
    if (id === this.selfId) this.seq = s;
  }

  private emit(): void { this.onroster(seatOrder(this.members.values())); }

  private post(msg: Record<string, unknown>): void {
    if (!this.closed) this.ch.postMessage({ ...msg, from: this.selfId, name: this.name });
  }

  send(msg: Record<string, unknown>): void { this.post(msg); }

  sendTo(peer: string, msg: Record<string, unknown>): void { this.post({ ...msg, to: peer }); }

  close(): void {
    if (this.closed) return;
    this.post({ type: 'wl2:sys:bye' });   // the room hears before the flag stops further posts
    this.closed = true;
    this.ch.close();
  }
}

/** Opens the room relay: the hub when `opts.url` says so, else the in-page channel. */
export function openRelay(opts: RelayOptions): Relay {
  return opts.url ? new WsRelay(opts) : new BcRelay(opts);
}
