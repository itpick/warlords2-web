// The Phase 2 AI trace, as text records in the decompile's exact format (the C remake's
// src/ai_trace.c WL2TraceAITurn; docs/2026-10-08-ai-trace.md). The devloop's bridge pulls
// the per-round files from the emulator's Uploads and tools/ai_trace_checks.py parses them;
// the web mirrors the same lines so the two dumps diff line by line for the same-seed
// lockstep proof (the first divergence names the turn and the field).
//
// The snapshot boundary: the remake dumps right after ExecuteAITurn returns — its closing
// notoriety roll (FUN_10027448) is inside, and the UI hold (AISetProgress(100) 60 ticks)
// that follows rolls nothing. Here the mirror runs at aiTurnEnd, before that final
// notorietyOnStanceDrop — so the web's event carries the state one stance-drop earlier.
// The recorder (record-game.spec / the lockstep harness) shifts the C side's seed back one
// Random() call (the stance-drop's Dice(1,8,-1)) to align.
import type { GameState } from './state';

export interface AiTraceSnapshot {
  side: number;
  turn: number;
  gold: number;
  inc: number;
  upk: number;
  seed: number;               // the game-state RNG seed (qd.randSeed) at the dump
  dip: string[];              // T<s> DIP lines
  cities: string[];           // T<s> CITY lines
  armies: string[];           // T<s> ARMY lines
  text: string;               // the full record, T<s> TURN .. T<s> END
}

const pad4 = (n: number): string => (n & 0xffff).toString(16).padStart(4, '0');

/** main.c PlayerIncome / PlayerUpkeep snapshots fixed at the side's turn start
 *  (sAIIncomeAt / sAIUpkeepAt, the remake's DAT_3bc00000 / DAT_2c9d0000). */
function incomeAtTurnStart(s: GameState, p: number): number {
  return s.ai[p]?.incomeAt ?? 0;
}
function upkeepAtTurnStart(s: GameState, p: number): number {
  return s.ai[p]?.upkeepAt ?? 0;
}

/** One record, the remake's format string for string (vsprintf) for string. */
export function aiTraceRecord(s: GameState, side: number): AiTraceSnapshot {
  const turn = Math.max(0, s.turn);
  const gold = s.players[side]!.gold;
  const inc = incomeAtTurnStart(s, side);
  const upk = upkeepAtTurnStart(s, side);
  const seed = s.rng;

  const dip: string[] = [];
  for (let a = 0; a < 8; a++)
    for (let b = a + 1; b < 8; b++) {
      const ab = s.diplomacy[a! * 8 + b!]!, ba = s.diplomacy[b! * 8 + a!]!;
      dip.push(`T${side} DIP ${a} ${b} E${ab & 3}${ba & 3} P${(ab >> 2) & 3}${(ba >> 2) & 3}`);
    }

  const cities: string[] = [];
  const nC = Math.min(s.cityCount, 140);
  for (let ci = 0; ci < nC; ci++) {
    const c = s.cities[ci]!;
    const b = s.ai[side];
    cities.push(`T${side} CITY ${ci} OWN ${c.owner} ROLE ${b?.role[ci] ?? 0} CF ${b?.cflags[ci] ?? 0}`
        + ` U ${b?.unitCount[ci] ?? 0} P ${b?.poolCount[ci] ?? 0} PROD ${c.production} PRG ${c.progress}`
        + ` S ${c.slots[0]} ${c.slots[1]} ${c.slots[2]} ${c.slots[3]}`);
  }

  const armies: string[] = [];
  const n = Math.min(s.armies.length, 1000);
  for (let rec = 0; rec < n; rec++) {
    const a = s.armies[rec]!;
    const o = s.aiOrders[rec];
    let ord = ' ORD - - - - ---- - -';
    if (o) ord = ` ORD ${o.type} ${o.target} ${o.front} ${o.group} ${pad4(o.flags)} ${o.destX} ${o.destY}`;
    armies.push(`T${side} ARMY ${rec} XY ${a.x} ${a.y} OWN ${a.owner}`
        + ` T ${a.types[0]} ${a.types[1]} ${a.types[2]} ${a.types[3]} MP ${a.mp & 0xff}${ord}`);
  }

  const lines = [
    `T${side} TURN ${turn} GOLD ${gold} INC ${inc} UPK ${upk} SEED ${seed}`,
    ...dip, ...cities, ...armies,
    `T${side} END`,
  ];
  return { side, turn, gold, inc, upk, seed, dip, cities, armies, text: lines.join('\n') };
}

/** Emits the dump as an event the flow records (the C harness writes the file here). */
export function aiTraceSnapshot(s: GameState, side: number, ev: { push(e: unknown): void }): void {
  ev.push({ type: 'aiTrace', player: side, record: aiTraceRecord(s, side) });
}
