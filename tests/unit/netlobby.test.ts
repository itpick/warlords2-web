// The network lobby end to end (Phase A's deliverable, in one process): two apps in ?net=1
// mode — one hosting, one joining by the host's room code — reach the same game start: the
// same seed, the same scenario, the same initial state hash. No DOM: the wm screens run
// headless exactly like app.test.ts's boot does.
import { describe, expect, test } from 'vitest';
import { App } from '../../src/ui/app';
import { LobbyScreen } from '../../src/ui/lobby';
import { testAssets } from '../util/harness';
import { newGame } from '../../src/engine/init';
import { stateHash } from '../../src/net/multi';
import { erythea } from '../util/game';

async function until(pred: () => boolean, what: string, ms = 5000): Promise<void> {
  const t0 = Date.now();
  for (;;) {
    if (pred()) return;
    if (Date.now() - t0 > ms) throw new Error(`timeout: ${what}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

/** The page query stub (devParams reads location.search). */
function stubSearch(search: string): () => void {
  const real = globalThis.location;
  Object.defineProperty(globalThis, 'location', { configurable: true, value: { search } });
  return () => { Object.defineProperty(globalThis, 'location', { configurable: true, value: real }); };
}

describe('the lobby deliverable: two devices reach the same game start', () => {
  test('host and joiner land on the identical initial state', async () => {
    const { w, setup } = erythea();
    const restoreA = stubSearch('?net=1');                 // the host: the code is born in the app
    const a = new App(testAssets());
    void a.run();
    try {
      const scrA = (): LobbyScreen => {
        const m = a.wm.topModal();
        if (!(m instanceof LobbyScreen)) throw new Error('no lobby at A');
        return m;
      };
      await until(() => !!scrA().lobby && !!scrA().code, 'host lobby with a code');
      const hostRoom = scrA().code;

      // the joiner lands in the host's room by code (its ?room=)
      const restoreB = stubSearch(`?net=1&room=${hostRoom}`);
      const b = new App(testAssets());
      void b.run();
      try {
        const scrB = (): LobbyScreen => {
          const m = b.wm.topModal();
          if (!(m instanceof LobbyScreen)) throw new Error('no lobby at B');
          return m;
        };
        await until(() => !!scrB().lobby, 'joiner lobby');
        await until(() => scrA().view!.peers.length === 2 && scrB().view!.peers.length === 2, 'both members');
        expect(scrA().view!.amHost).toBe(true);
        expect(scrB().view!.amHost).toBe(false);
        expect(scrB().code).toBe(hostRoom);

        // the host's config arrived at the joiner
        await until(() => !!scrB().view!.config, 'config at joiner');
        const claimable = scrB().view!.config!.claimable;
        expect(claimable.length).toBeGreaterThan(0);

        // the joiner claims the first open side and readies
        scrB().lobby!.claim(claimable[0]!);
        await until(() => scrA().view!.claims.length === 1, 'claim at host');
        scrB().lobby!.setReady(true);
        await until(() => scrA().lobby!.allReady(), 'all ready at host');

        // the host starts: the broadcast carries setup+seed+claims to every client
        const seed = 424242;
        scrA().seed = seed;
        scrA().lobby!.startSetup = setup;
        scrA().lobby!.start(seed);

        await until(() => a.game !== null && b.game !== null, 'both games start');
        const sa = a.game!.ctl.state, sb = b.game!.ctl.state;
        expect(a.seed).toBe(seed);
        expect(b.seed).toBe(seed);
        expect(stateHash(sb)).toBe(stateHash(sa));
        expect(stateHash(sb)).toBe(stateHash(newGame(w, setup, seed).state));
        expect(sa.turn).toBe(1);
      } finally {
        b.wm.ordered().forEach(x => x.removed?.());
        restoreB();
      }
    } finally {
      a.wm.ordered().forEach(x => x.removed?.());
      restoreA();
    }
  }, 20000);
});
