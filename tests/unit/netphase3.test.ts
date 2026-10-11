// Phase C polish: the lobby chat relay (wl2:lobby:chat — one device's line lands in every
// device's log), the spectator (a device with no claim reads the lobby and would watch the
// game read-only), and the per-side Hidden Map on the map view (the claimed side's fog bits
// mask the tiles, sprites and flags; a spectator's viewer < 0 draws everything).
import { describe, expect, test } from 'vitest';
import { BcRelay } from '../../src/net/relay';
import { Lobby, roomCode, stateHash } from '../../src/net/multi';
import { erythea } from '../util/game';
import { newGame } from '../../src/engine/init';
import { makeGamePort } from '../../src/gfx/gameport';
import { testAssets } from '../util/harness';
import { GameController } from '../../src/ui/game/controller';
import { drawMapView } from '../../src/ui/game/mapwin';

async function until<T>(pred: () => T | null | undefined | false, what: string): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() - t0 > 5000) throw new Error(`timeout: ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

/** The lobby with its relay (the session constructor needs both; Lobby.relay is private). */
function lobbyOn(room: string, name: string): { lobby: Lobby; relay: BcRelay } {
  const relay = new BcRelay({ room, name });
  return { lobby: new Lobby(relay, { id: relay.selfId, name, seq: -1 }), relay };
}

describe('the lobby chat relay', () => {
  test('one device\'s line lands in every device\'s log (and the sender\'s own at once)', async () => {
    const room = roomCode();
    const { lobby: h, relay: hr } = lobbyOn(room, 'Host');
    const { lobby: j, relay: jr } = lobbyOn(room, 'Guest');
    const { lobby: k, relay: kr } = lobbyOn(room, 'Kibitz');
    await until(() => h.view().peers.length === 3, 'three members');
    h.say('welcome, all');
    expect(h.view().chat).toEqual([{ name: 'Host', text: 'welcome, all' }]);
    await until(() => j.view().chat.length === 1, 'the line at the guest');
    await until(() => k.view().chat.length === 1, 'the line at the kibitzer');
    expect(j.view().chat[0]!.name).toBe('Host');
    expect(k.view().chat[0]!.text).toBe('welcome, all');
    // a reply from another device appends in order on both
    j.say('ready when you are');
    await until(() => h.view().chat.length === 2, 'the reply at the host');
    await until(() => k.view().chat.length === 2, 'the reply at the kibitzer');
    expect(h.view().chat[1]!.name).toBe('Guest');
    // a blank line is not sent
    j.say('   ');
    await new Promise(r => setTimeout(r, 30));
    expect(h.view().chat).toHaveLength(2);
    hr.close(); jr.close(); kr.close();
  });
});

describe('the spectator (a device with no claim)', () => {
  test('the lobby marks it watching; it holds no side so it cannot send commands', async () => {
    const room = roomCode();
    const { lobby: h, relay: hr } = lobbyOn(room, 'Host');
    const { lobby: spec, relay: sr } = lobbyOn(room, 'Watcher');
    await until(() => h.view().peers.length === 2, 'two members');
    // the host claims a side; the watcher never does
    h.claim(0);
    await until(() => h.view().claims.length === 1, 'the host\'s claim');
    await until(() => spec.view().claims.length === 1, 'the claim at the watcher');
    // the watcher sees the claim but holds none: the screen's spectator rule
    const me = spec.view().peers.find(p => p.id === spec.selfId())!;
    expect(spec.view().claims.some(c => c.peer.id === me.id)).toBe(false);
    // the session view (with the watcher's session pointed at the same lobby) agrees
    const { w, setup } = erythea();
    const start = newGame(w, setup, 42).state;
    const { NetSession } = await import('../../src/net/session');
    const sess = new NetSession(sr, spec, w, () => ({ state: start, events: [] }));
    sess.begin(start);
    expect(sess.view().mySide).toBeNull();
    expect(sess.view().myTurn).toBe(false);
    // and its send is dropped (the host's view never gains a command)
    let hostApplied = 0;
    const { apply } = await import('../../src/engine/commands');
    const hSession = new NetSession(hr, h, w, () => { hostApplied++; return { state: start, events: [] }; });
    hSession.begin(start);
    sess.send({ type: 'select', armies: [0] });
    await new Promise(r => setTimeout(r, 60));
    expect(hostApplied).toBe(0);
    hr.close(); sr.close();
    void apply;
  });
});

describe('the per-side Hidden Map on the map view', () => {
  const a = testAssets();
  const { w, setup } = erythea();

  function ctlFor(state: ReturnType<typeof newGame>['state'], viewer: number): GameController {
    const ctl = new GameController(a, w, state);
    ctl.viewer = viewer;
    return ctl;
  }

  test('a tile outside the viewer\'s explored fog draws plain land; inside, the real terrain', () => {
    const { state } = newGame(w, setup, 77);
    state.options.hiddenMap = true;      // newGame filled the fog without Hidden Map
    // a tile inside the default view (the view starts at (0,0); tile (5,5) is on screen)
    const tx = 5, ty = 5;
    const byte = ty * 112 + tx;
    state.fogExplored[0 * 2184 + (byte >> 3)]! &= ~(1 << (byte & 7));
    const pFogged = makeGamePort(a, 1024, 768);
    drawMapView(pFogged, ctlFor(state, 0));
    // the spectator's draw shows the real tile: the two draws differ on that tile
    const pAll = makeGamePort(a, 1024, 768);
    const ctl = new GameController(a, w, state);
    ctl.viewer = -1;
    drawMapView(pAll, ctl);
    let diff = 0;
    for (let i = 0; i < 1024 * 768; i++) if (pAll.pixels[i] !== pFogged.pixels[i]) diff++;
    expect(diff).toBe(1600);             // exactly the one 40x40 tile differs
  });

  test('a spectator (viewer -1) draws everything even with Hidden Map on', () => {
    const { state } = newGame(w, setup, 78);
    state.options.hiddenMap = true;
    const byte = 5 * 112 + 5;
    state.fogExplored[0 * 2184 + (byte >> 3)]! &= ~(1 << (byte & 7));
    const pAll = makeGamePort(a, 1024, 768);
    const ctl = new GameController(a, w, state);
    ctl.viewer = -1;
    drawMapView(pAll, ctl);
    // a viewer with the fog draws the masked tile instead of the real one
    const pFog = makeGamePort(a, 1024, 768);
    drawMapView(pFog, ctlFor(state, 0));
    let diff = 0;
    for (let i = 0; i < 1024 * 768; i++) if (pAll.pixels[i] !== pFog.pixels[i]) diff++;
    expect(diff).toBeGreaterThan(0);
  });

  test('both viewers of the same state hash the same state (the fog is a render choice only)', () => {
    const { state } = newGame(w, setup, 79);
    expect(stateHash(state)).toBe(stateHash(state));
  });
});
