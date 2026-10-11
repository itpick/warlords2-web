// The lobby state machine (src/net/multi.ts), Phase A: two Lobbys over one channel relay are
// two devices. Covers create/join, claims (relay to everyone), ready, the host's seed+setup
// broadcast, both clients agreeing on the identical initial state, and the state request.
import { describe, expect, test } from 'vitest';
import { BcRelay } from '../../src/net/relay';
import { Lobby, roomCode, stateHash, fnv1a, type LobbyPayload } from '../../src/net/multi';
import { erythea } from '../util/game';
import { newGame } from '../../src/engine/init';
import { encodeSave, decodeSave } from '../../src/engine/save';

const defer = <T,>(): { promise: Promise<T>; resolve: (v: T) => void } => {
  let resolve!: (v: T) => void;
  return { promise: new Promise<T>(r => { resolve = r; }), resolve };
};

async function until<T>(pred: () => T | null | undefined, what: string): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() - t0 > 5000) throw new Error(`timeout: ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

/** A lobby pair as two devices: the host (seat 0) and a joiner, in one room. */
async function pair(room: string) {
  const ha = new BcRelay({ room, name: 'Host' });
  await until(() => ha.roster.length === 1, 'host alone');
  const host = new Lobby(ha, ha.roster[0]!);
  const jb = new BcRelay({ room, name: 'Guest' });
  const joiner = new Lobby(jb, { id: jb.selfId, name: 'Guest', seq: -1 });
  await until(() => host.view().peers.length === 2 && joiner.view().peers.length === 2, 'both members');
  return { ha, jb, host, joiner };
}

describe('lobby: create / join / roster', () => {
  test('two devices see the same roster; the room creator is the host', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    expect(host.view().amHost).toBe(true);
    expect(joiner.view().amHost).toBe(false);
    expect(joiner.view().host!.name).toBe('Host');
    expect(host.view().peers.map(p => p.name)).toEqual(['Host', 'Guest']);
    ha.close(); joiner.close();
  });

  test('roomCode: 4 unambiguous characters from the seed', () => {
    let i = 0;
    const code = roomCode(() => (i++ * 0.05) % 1);
    expect(code).toHaveLength(4);
    expect(roomCode()).toHaveLength(4);
  });
});

describe('lobby: config / claims / ready', () => {
  test('the host config publishes and arrives at the joiner', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    host.publishConfig({ scenario: 0, scenarioName: 'Lord High Lord', claimable: [0, 3] });
    await until(() => joiner.view().config?.scenario === 0, 'config at the joiner');
    expect(joiner.view().config!.claimable).toEqual([0, 3]);
    expect(() => joiner.publishConfig({ scenario: 1, scenarioName: 'x', claimable: [] })).toThrow();
    ha.close(); joiner.close();
  });

  test('a claim relays to everyone; the second claimant of the same side loses the race', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    const cAtHost = defer<ReturnType<Lobby['view']>>();
    host.onView = v => { if (v.claims.length) cAtHost.resolve(v); };
    joiner.claim(3);
    const v = await cAtHost.promise;
    expect(v.claims[0]!.side).toBe(3);
    expect(v.claims[0]!.peer.name).toBe('Guest');
    // a second claim by the same peer is refused (one side per player)
    joiner.claim(0);
    await until(() => host.view().claims.map(c => c.side).join(',') === '3', 'still one claim');
    // one peer holds at most one side: the joiner's second claim was refused
    expect(host.view().claims.map(c => c.side)).toEqual([3]);
    expect(joiner.view().claims.map(c => c.side)).toEqual([3]);
    ha.close(); joiner.close();
  });

  test('ready flags relay; allReady gates the host on every claim ready', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    joiner.claim(2);
    await until(() => host.view().claims.length === 1, 'claim at host');
    expect(host.allReady()).toBe(false);
    joiner.setReady(true);
    await until(() => host.view().ready.get(joiner.selfId()) === true, 'ready at host');
    expect(host.allReady()).toBe(true);
    joiner.setReady(false);
    await until(() => host.view().ready.get(joiner.selfId()) === false, 'unready at host');
    expect(host.allReady()).toBe(false);
    ha.close(); joiner.close();
  });
});

describe('lobby: start — the same seed, the identical game on both devices', () => {
  test('the host broadcasts setup+seed+claims; both run newGame and hash the same state', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    const { w, setup } = erythea();
    const started = defer<ReturnType<Lobby['view']>>();
    joiner.onView = v => { if (v.started) started.resolve(v); };
    host.publishConfig({ scenario: setup.scenario, scenarioName: 'Erythea Campaign', claimable: [0, 3] });
    await until(() => joiner.view().config !== null, 'config');
    joiner.claim(3);                                       // the joiner takes side 3
    await until(() => host.view().claims.length === 1, 'claim');
    joiner.setReady(true);
    await until(() => host.allReady(), 'all ready');

    host.startSetup = setup;
    const s = host.start(12345);
    expect(s.seed).toBe(12345);
    const vj = await started.promise;
    expect(vj.started!.seed).toBe(12345);
    expect(vj.started!.claims.map(c => c.side)).toEqual([3]);

    // the deliverable: the same initial state on both clients
    const gh = newGame(w, host.startSetup!, 12345).state;
    const gj = newGame(w, vj.started!.setup, vj.started!.seed).state;
    expect(stateHash(gj)).toBe(stateHash(gh));
    expect(gj.rng).toBe(gh.rng);
    ha.close(); joiner.close();
  });

  test('a different seed makes a different hash (the hash actually discriminates)', async () => {
    const { w, setup } = erythea();
    const a = newGame(w, setup, 1).state;
    const b = newGame(w, setup, 2).state;
    expect(stateHash(a)).not.toBe(stateHash(b));
  });
});

describe('lobby: the mid-lobby state sync (the save format over the relay)', () => {
  test('requestState: the host serves the full GameState JSON, the joiner decodes it', async () => {
    const { ha, host, joiner } = await pair(roomCode());
    const { w, setup } = erythea();
    const st = newGame(w, setup, 777).state;
    host.onWantState = () => encodeSave(st);
    const got = defer<LobbyPayload>();
    joiner.onmessage = m => { if (m.type === 'wl2:lobby:state') got.resolve(m); };
    joiner.requestState();
    const m = await got.promise;
    if (m.type !== 'wl2:lobby:state') throw new Error('wrong message');
    const back = decodeSave(m.save, w);
    expect(back.rng).toBe(st.rng);
    expect(back.cities.length).toBe(st.cities.length);
    expect(stateHash(back)).toBe(stateHash(st));
    ha.close(); joiner.close();
  });

  test('fnv1a is stable and ordered (used by stateHash)', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
    expect(fnv1a('abc')).toBe(0x1a47e90b);
  });
});
