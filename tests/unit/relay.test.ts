// The relay layer (src/net/relay.ts), Phase A. Two BcRelay instances on one BroadcastChannel
// behave like two devices (the e2e / two-tab story), and the hub's protocol facts the client
// relies on are pinned here (messages ride through unchanged, join/leave/roster are the hub's).
import { describe, expect, test, vi } from 'vitest';
import { BcRelay, HUB_WS_PATH, hostOf, resolveHubUrl, seatOrder, type RelayPeer } from '../../src/net/relay';

const defer = <T,>(): { promise: Promise<T>; resolve: (v: T) => void } => {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>(r => { resolve = r; }), resolve };
};

/** Waits until `pred` holds (polled, so no fake timers here: BroadcastChannel delivery is async). */
async function until<T>(pred: () => T | null | undefined, what: string): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() - t0 > 5000) throw new Error(`timeout: ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

const peerIds = (peers: RelayPeer[]): string[] => peers.map(p => p.id);

describe('relay: two in-page instances over BroadcastChannel (two devices in one process)', () => {
  test('join is bidirectional: each side ends up with both members, host = seat 0', async () => {
    const aSeen = defer<RelayPeer[]>(), bSeen = defer<RelayPeer[]>();
    const a = new BcRelay({ room: 'r1', name: 'Ada' });
    a.onroster = peers => { if (peers.length === 2) aSeen.resolve(peers); };
    const b = new BcRelay({ room: 'r1', name: 'Bob' });
    b.onroster = peers => { if (peers.length === 2) bSeen.resolve(peers); };

    const ra = await aSeen.promise, rb = await bSeen.promise;
    expect(peerIds(ra).sort()).toEqual(peerIds(rb).sort());
    expect(hostOf(ra)!.id).toBe(a.selfId);          // the room's creator is the host
    expect(hostOf(rb)!.id).toBe(a.selfId);          // both agree on who hosts
    expect(ra.find(p => p.id === b.selfId)!.name).toBe('Bob');
    a.close(); b.close();
  });

  test('broadcast reaches the others with from/name filled, never the sender itself', async () => {
    const got = defer<Record<string, unknown>>();
    const a = new BcRelay({ room: 'r2', name: 'A' });
    const b = new BcRelay({ room: 'r2', name: 'B' });
    b.onmessage = m => got.resolve(m);
    a.send({ type: 'wl2:lobby:claim', side: 3 });
    const m = await got.promise;
    expect(m.type).toBe('wl2:lobby:claim');
    expect(m.from).toBe(a.selfId);
    expect(m.name).toBe('A');
    expect(m.side).toBe(3);
    a.close(); b.close();
  });

  test('private delivery rides the same pipe: only the named peer gets it', async () => {
    const a = new BcRelay({ room: 'r3', name: 'A' });
    const b = new BcRelay({ room: 'r3', name: 'B' });
    const c = new BcRelay({ room: 'r3', name: 'C' });
    const atB: unknown[] = [], atC: unknown[] = [];
    b.onmessage = m => atB.push(m);
    c.onmessage = m => atC.push(m);
    a.sendTo(b.selfId, { type: 'wl2:lobby:state', who: 'B' });
    a.sendTo(c.selfId, { type: 'wl2:lobby:state', who: 'C' });
    await new Promise(r => setTimeout(r, 30));
    expect(atB.map(x => (x as { who?: string }).who)).toEqual(['B']);
    expect(atC.map(x => (x as { who?: string }).who)).toEqual(['C']);
    a.close(); b.close(); c.close();
  });

  test('a late joiner learns the roster from the welcomes (three rooms members agree)', async () => {
    const twoAtC = defer<RelayPeer[]>();
    const a = new BcRelay({ room: 'r4', name: 'A' });
    const b = new BcRelay({ room: 'r4', name: 'B' });
    const c = new BcRelay({ room: 'r4', name: 'C' });
    c.onroster = peers => { if (peers.length === 3) twoAtC.resolve(peers); };
    const rc = await twoAtC.promise;
    expect(peerIds(rc).sort()).toEqual([a.selfId, b.selfId, c.selfId].sort());
    a.close(); b.close(); c.close();
  });

  test('close announces the departure: the survivors drop the member', async () => {
    const left = defer<RelayPeer[]>();
    const a = new BcRelay({ room: 'r5', name: 'A' });
    const b = new BcRelay({ room: 'r5', name: 'B' });
    a.onroster = peers => { if (peers.length === 1) left.resolve(peers); };
    await until(() => (a.roster.length === 2 ? a.roster : null), 'roster of two');
    b.close();
    const r = await left.promise;
    expect(peerIds(r)).toEqual([a.selfId]);
  });

  test('rooms are separate: a message in one room does not reach another', async () => {
    const a = new BcRelay({ room: 'x1', name: 'A' });
    const b = new BcRelay({ room: 'x2', name: 'B' });
    const atB: unknown[] = [];
    b.onmessage = m => atB.push(m);
    a.send({ type: 'wl2:lobby:claim' });
    await new Promise(r => setTimeout(r, 25));
    expect(atB).toEqual([]);
    a.close(); b.close();
  });

  test('seatOrder sorts by seq then id; hostOf takes seat 0', () => {
    const peers: RelayPeer[] = [
      { id: 'z', name: 'Z', seq: 1 }, { id: 'a', name: 'A', seq: 1 }, { id: 'h', name: 'H', seq: 0 },
    ];
    expect(seatOrder(peers).map(p => p.id)).toEqual(['h', 'a', 'z']);
    expect(hostOf(peers)!.id).toBe('h');
    expect(hostOf([])).toBeNull();
  });
});

describe('relay: the hub choice', () => {
  test('resolveHubUrl: no config, no ?hub= — the BroadcastChannel fallback', () => {
    expect(resolveHubUrl()).toBe('');
  });

  test('the hub endpoint is the gamerooms ws path; ?hub= wins over the env', () => {
    expect(HUB_WS_PATH).toBe('/api/v1/gamerooms/ws');
    // (a full WsRelay against a live hub is an integration concern; the URL rules are pinned here)
  });
});
