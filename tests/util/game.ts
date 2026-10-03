import { testAssets } from './harness';
import { loadWorld, type World } from '../../src/data/world';
import { newSetup, type SetupState } from '../../src/engine/setup';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import type { GameState } from '../../src/engine/state';

export const TEST_SEED = 1;
export function erythea(): { w: World; setup: SetupState } {
  const a = testAssets();
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  return { w: loadWorld(a, 'Erythea Campaign'), setup: newSetup(a.scenarios[idx]!, idx) };
}
/** Turn 1 as in the original's shots: Sir Gregor hired, nothing produced. */
export function turn1(seed = TEST_SEED): { w: World; s: GameState } {
  const { w, setup } = erythea();
  const start = newGame(w, setup, seed);
  return { w, s: apply(start.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w).state };
}
