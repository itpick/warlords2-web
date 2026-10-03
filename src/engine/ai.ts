// Milestone 4 replaces this with the port of ExecuteAITurn (main.c ExecuteAITurn, the 20-step
// pipeline AIStep0-19). M2 stub: the AI side's start of turn has already run (income, upkeep,
// production, moves); the stub only tells the UI to show the side's progress strip. It calls
// no Random(), so from the first AI turn on the RNG differs from the C remake's.
import type { GameState } from './state';
import type { World } from '../data/world';
import type { GameEvent } from './commands';

export function aiTurnStub(_s: GameState, _w: World, p: number, ev: GameEvent[]): void {
  ev.push({ type: 'aiTurn', player: p });
}
