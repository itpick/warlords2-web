import { expect, test } from 'vitest';
import { turn1, stripTrace } from '../util/game';
import { apply } from '../../src/engine/commands';

test('a side that loses its last city gets no more turns, and is struck out at the round end', () => {
  const { s, w } = turn1();
  const enemy = s.order.find(p => p !== s.current && s.players[p]!.alive)!;
  // every city of the enemy changes hands during the player's turn
  for (let c = 0; c < s.cityCount; c++) if (s.cities[c]!.owner === enemy) s.cities[c]!.owner = s.current;
  const gold = s.players[enemy]!.gold;
  const theirs = () => s.armies.filter(a => a.owner === enemy).length;
  expect(theirs()).toBeGreaterThan(0);
  const r = apply(s, { type: 'endTurn' }, w), after = r.state;
  const events = stripTrace(r.events);
  expect(events.some(e => e.type === 'aiTurn' && (e as { player?: number }).player === enemy)).toBe(false);
  // the round has wrapped, so the side is now gone
  expect(after.players[enemy]!.alive).toBe(false);
  expect(events.some(e => e.type === 'sideEliminated' && (e as { player?: number }).player === enemy)).toBe(true);
  expect(after.armies.filter(a => a.owner === enemy).length).toBe(0);
  expect(after.players[enemy]!.gold).toBe(0);
  expect(gold).toBeGreaterThanOrEqual(0);
});
