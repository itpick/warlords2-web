// The turn relay (src/net/session.ts, Phase B): two devices over one channel relay, the host
// applying a client's commands with the real engine, both states agreeing after every command,
// the 'remote' rules (my turn vs theirs), and the disconnect/resume round-trip (the state
// request serves the running game).
import { describe, expect, test } from 'vitest';
import { BcRelay, type RelayPeer } from '../../src/net/relay';
import { Lobby, roomCode, stateHash } from '../../src/net/multi';
import { NetSession } from '../../src/net/session';
import { erythea } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply, type Command, type GameEvent } from '../../src/engine/commands';
import { encodeSave, decodeSave } from '../../src/engine/save';
import { capitalXY } from '../../src/engine/armies';

async function until<T>(pred: () => T | null | undefined | false, what: string): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() - t0 > 5000) throw new Error(`timeout: ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

/** One device: the relay, the lobby machine and the session, sharing one room. */
interface Device {
  relay: BcRelay; lobby: Lobby; session: NetSession;
  /** The events onReplay brought (the UI's queue in the app). */
  replayed: Array<{ state: ReturnType<NetSession['view']>['state']; events: GameEvent[] }>;
  /** The commands send() was asked for (the test's applyCmd records them on the host). */
  applied: Command[];
}

const { w: W, setup: SETUP } = erythea();

function device(room: string, name: string): Device {
  const relay = new BcRelay({ room, name });
  const d: Device = {
    relay, lobby: null!, session: null!, replayed: [], applied: [],
  };
  const lobby = new Lobby(relay, { id: relay.selfId, name, seq: -1 });
  d.lobby = lobby;
  const applyCmd = (c: Command) => {
    d.applied.push(c);
    return apply(d.session.view().state!, c, W);
  };
  d.session = new NetSession(relay, lobby, W, applyCmd);
  d.session.onReplay = (state, events) => d.replayed.push({ state, events });
  return d;
}

function pairDevices(room: string): { h: Device; j: Device; w: typeof W; setup: typeof SETUP } {
  const h = device(room, 'Host');
  const j = device(room, 'Guest');
  return { h, j, w: W, setup: SETUP };
}
describe('the turn relay: two devices, one game, the host applies', () => {
  test('a client command reaches the host, both states agree, the client replays the events', async () => {
    const room = roomCode();
    const { h, j, w, setup } = pairDevices(room);
    const start = newGame(w, setup, 5150);
    h.session.begin(start.state);
    j.session.begin(start.state);

    // the joiner claims side 0 (the game's current side at turn 1) once the roster settles
    await until(() => h.lobby.view().peers.length === 2, 'both members');
    j.lobby.claim(0);
    await until(() => h.lobby.view().claims.length === 1, 'claim at host');
    await until(() => j.session.view().myTurn, 'joiner holds the turn');
    expect(j.session.view().current).toBe(0);
    expect(j.session.view().mySide).toBe(0);

    // the joiner's device sends a select command: the host applies it, both agree
    const armies = [0];
    j.session.send({ type: 'select', armies });
    await until(() => h.applied.some(c => c.type === 'select'), 'the host saw the command');
    await until(() => j.session.view().seq >= 0, 'the broadcast landed');
    expect(h.session.hash()).toBe(j.session.hash());
    expect(j.session.view().state!.armies[0]!.visited).toBe(true);
    // the client's replay queue got the state + the (empty) event list
    await until(() => j.replayed.length > 0, 'the client replayed');
    const last = j.replayed[j.replayed.length - 1]!;
    expect(last.state!.armies[0]!.visited).toBe(true);

    // the host's own device sends too: the same publish path, both agree again
    h.session.send({ type: 'select', armies: [1] });
    await until(() => j.session.view().state!.armies[1]!.visited === true, 'the host command arrived');
    expect(h.session.hash()).toBe(j.session.hash());

    h.relay.close(); j.relay.close();
  });

  test('the turn advances only through the host: an endTurn on the client moves both states', async () => {
    const room = roomCode();
    const { h, j, w, setup } = pairDevices(room);
    const start = newGame(w, setup, 5151);
    h.session.begin(start.state);
    j.session.begin(start.state);
    await until(() => h.lobby.view().peers.length === 2, 'both members');
    j.lobby.claim(0);
    await until(() => j.session.view().myTurn, 'joiner holds turn 1');

    // side 0 ends its turn from the client: the host's engine runs the other sides and the
    // next human's turn start; the broadcast carries all of it. (The hero offer at turn 1 is
    // answered first, as the flow would: the engine refuses an endTurn with an offer pending.)
    j.session.send({ type: 'answerHero', hire: true, name: 'Sir Gregor', female: false });
    await until(() => j.session.view().state!.pending === null, 'the offer answered');
    expect(h.session.hash()).toBe(j.session.hash());
    j.session.send({ type: 'endTurn' });
    await until(() => h.applied.some(c => c.type === 'endTurn'), 'the host saw the endTurn');
    await until(() => j.session.view().state!.turn === 2, 'turn 2 on the client');
    expect(h.session.hash()).toBe(j.session.hash());
    // the round's computers (sides 1..7 minus the humans) ran on the host; the next human's
    // turn begins (the banner event rode the wire)
    expect(j.session.view().current).toBe(0);       // back to the joiner's side for turn 2
    // the client's replay queue holds the engine's events (turnBegins, aiTurn, ...): the UI
    // would play them; the test only proves they rode the wire
    expect(j.replayed.some(r => r.events.some(e => e.type === 'aiTurn'))).toBe(true);

    h.relay.close(); j.relay.close();
  });

  test('a command while it is not my turn is dropped (the remote device cannot move another side)', async () => {
    const room = roomCode();
    const { h, j, w, setup } = pairDevices(room);
    const start = newGame(w, setup, 5152);
    h.session.begin(start.state);
    j.session.begin(start.state);
    await until(() => h.lobby.view().peers.length === 2, 'both members');
    j.lobby.claim(1);                                  // the joiner takes side 1, not the current 0
    await until(() => h.lobby.view().claims.length === 1, 'claim');
    await until(() => j.session.view().mySide === 1, 'the claim settled');
    expect(j.session.view().myTurn).toBe(false);
    j.session.send({ type: 'select', armies: [0] });   // dropped: not my turn
    await new Promise(r => setTimeout(r, 50));
    expect(h.applied).toEqual([]);
    expect(j.session.view().state!.armies[0]!.visited).toBe(false);
    h.relay.close(); j.relay.close();
  });

  test('disconnect/resume: the host serves the RUNNING game to a fresh device (the state request)', async () => {
    const room = roomCode();
    const { h, j, w, setup } = pairDevices(room);
    const start = newGame(w, setup, 5153);
    h.session.begin(start.state);
    j.session.begin(start.state);
    await until(() => h.lobby.view().peers.length === 2, 'both members');
    j.lobby.claim(0);
    await until(() => j.session.view().myTurn, 'joiner holds turn 1');

    // the game moves (the joiner answers the hero, then ends the turn: turn 2)
    j.session.send({ type: 'answerHero', hire: true, name: 'Sir Gregor', female: false });
    await until(() => j.session.view().state!.pending === null, 'the offer answered');
    j.session.send({ type: 'endTurn' });
    await until(() => j.session.view().state!.turn === 2, 'turn 2');
    // the round's computers still run to bring the turn back to a human (side 1 in the
    // order); the host's device sends the second endTurn for the test
    h.session.send({ type: 'endTurn' });
    await until(() => j.session.view().state!.turn === 3, 'turn 3');
    const runningHash = j.session.hash();

    // the guest's device dies; a fresh one joins, re-claims, and asks for the state
    j.relay.close();
    await until(() => h.lobby.view().peers.length === 1, 'the guest left the roster');
    const j2 = device(room, 'Guest');
    j2.session.lobbyStartState = start.state;
    await until(() => j2.lobby.view().peers.length === 2, 'the fresh device is seated');
    j2.lobby.claim(0);
    await until(() => h.lobby.view().claims.length === 1, 're-claim');
    const served: string[] = [];
    h.session.onWantState = () => { const s = encodeSave(h.session.view().state!); served.push(s); return s; };
    j2.lobby.requestState();
    const save = await until(() => served[0], 'the host served the state');
    const back = decodeSave(save!, w);
    expect(stateHash(back)).toBe(runningHash);
    expect(back.turn).toBe(3);
    // and the fresh session sees the game: side 0's turn again (turn 3's human side)
    j2.session.begin(back);
    expect(j2.session.view().current).toBe(0);
    expect(j2.session.view().myTurn).toBe(true);
    h.relay.close(); j2.relay.close();
  });
});
