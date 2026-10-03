// Command handlers, keyed by command type. They live here, not in commands.ts, so the modules
// that implement them (turn.ts, move.ts, ...) can register without an import cycle.
import type { World } from '../data/world';
import type { GameState } from './state';
import type { Command, GameEvent } from './commands';

type Handler = (s: GameState, c: never, w: World, ev: GameEvent[]) => void;

export const handlers: Partial<Record<Command['type'], Handler>> = {};

/** Registers the handler for one command type; it changes `s` (apply's clone) in place and
 *  pushes the events the UI plays. */
export function handle<T extends Command['type']>(
  type: T,
  h: (s: GameState, c: Extract<Command, { type: T }>, w: World, ev: GameEvent[]) => void,
): void {
  handlers[type] = h as Handler;
}
