import { afterEach, expect, test } from 'vitest';
import { apply, applySetup } from '../../src/engine/commands';
import { handle, handlers } from '../../src/engine/registry';
import { random } from '../../src/engine/rng';
import { newSetup } from '../../src/engine/setup';
import type { GameState } from '../../src/engine/state';
import { blankAIAllyFlag, blankAIBlocks, blankAIOrig } from '../../src/engine/ai';
import { blankNbDist, blankNbIdx } from '../../src/engine/aiNb';
import { blankHistoryLines } from '../../src/engine/history';

const emptyState = (): GameState => ({
  rng: 1, rngCalls: 0, scenario: 'x', turn: 1, current: 0, order: [0, 1, 2, 3, 4, 5, 6, 7], orderIndex: 0,
  options: newSetup({ sides: [] }, 0).options, greatest: false, players: [], cities: [], cityCount: 0, armies: [],
  tileFlags: new Uint8Array(112 * 156), roadFlags: new Uint8Array(112 * 156),
  fogExplored: new Uint8Array(8 * 2184), fogVisible: new Uint8Array(8 * 2184), items: [], fightOrder: [], pending: null, diplomacy: new Uint8Array(64), pathCache: [], hillPool: [], over: null,
  tiles: new Uint8Array(112 * 156), decision: null, lastAttTypes: [0, 0, 0, 0, 0, 0, 0, 0],
  ai: blankAIBlocks(), aiOrders: [], aiOrig: blankAIOrig(), aiOrigValid: false, aiAllyFlag: blankAIAllyFlag(),
  nbIdx: blankNbIdx(), nbDist: blankNbDist(), nbValid: false, historyLines: blankHistoryLines(), history: [],
});

// The probe replaces whatever 'nextGroup' handler a later task registers; put it back afterwards.
const saved = handlers.nextGroup;
afterEach(() => { if (saved) handlers.nextGroup = saved; else delete handlers.nextGroup; });

test('apply never mutates its input', () => {
  // controller ruling P9: a probe handler that changes the state, so the clone is exercised
  handle('nextGroup', (s, _c, _w, ev) => { s.turn = 99; s.tileFlags[5] = 0x10; random(s); ev.push({ type: 'nothingToSelect' }); });
  const s = emptyState();
  const before = structuredClone(s);
  const r = apply(s, { type: 'nextGroup' }, {} as never);
  expect(s).toEqual(before);
  expect(r.state).not.toBe(s);
  expect(r.state.turn).toBe(99);
  expect(r.state.tileFlags[5]).toBe(0x10);
  expect(r.state.rngCalls).toBe(1);
  expect(r.state.rng).toBe(16807);
  expect(s.rngCalls).toBe(0);
  expect(s.rng).toBe(1);
  expect(r.events).toEqual([{ type: 'nothingToSelect' }]);
});

test('an unknown command type throws', () => {
  expect(() => apply(emptyState(), { type: 'nope' } as never, {} as never)).toThrow(/unknown command/);
});

test('setup commands are pure and keep the M1 rules', () => {
  const st = newSetup({ sides: Array.from({ length: 8 }, (_, i) => ({ name: `S${i}`, used: true })) }, 1);
  const a = applySetup(st, { type: 'setupLevel', level: 'warlord' });
  expect(st.computerLevel).toBe('knight');
  expect(a.computerLevel).toBe('warlord');
  expect(a.aiAssigned).toBe(true);
  expect(a.sides.filter(s => s.level === 'warlord')).toHaveLength(7);
  const g = applySetup(a, { type: 'setupGreatest' });
  expect(g.greatest).toBe(true);
  const side = applySetup(st, { type: 'setupSide', side: 3 });
  expect(side.sides[3]!.level).toBe('human');
  expect(st.sides[3]!.level).toBe('knight');
  expect(st.aiAssigned).toBe(false);
});

test('setupSide ignores an unused side', () => {
  const st = newSetup({ sides: [{ name: 'A', used: true }, { name: 'B', used: false }, { name: 'C', used: true }] }, 0);
  const r = applySetup(st, { type: 'setupSide', side: 1 });
  expect(r.selectedSide).toBe(0);
  expect(r.sides[1]!.level).toBe('off');
  expect(r.aiAssigned).toBe(false);
  expect(applySetup(st, { type: 'setupSide', side: 9 }).selectedSide).toBe(0);
});
