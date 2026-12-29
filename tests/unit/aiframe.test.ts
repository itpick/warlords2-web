// A computer move is replayed after the engine has finished the turn: armies that died later
// leave the list shorter than the record numbers the shown stack was recorded at.
import { expect, test } from 'vitest';
import { buildStack } from '../../src/engine/stack';
import { GameFlow } from '../../src/ui/game/flow';
import { turn1 } from '../util/game';

test('a shown stack past the end of the shortened army list leaves no gaps', () => {
  const { s: state, w: world } = turn1();
  const lead = state.armies.length + 3;
  const shown: typeof state.armies = [];
  shown[lead] = { ...state.armies[0]! };
  const frame = (GameFlow.prototype as any).aiFrame.call({ ctl: { state } }, { type: 'aiShow', player: 0, lead, armies: shown, owners: [] });
  expect(Array.from(frame.armies).every(a => a !== undefined)).toBe(true);
  expect(() => buildStack(frame, world, lead)).not.toThrow();
});
