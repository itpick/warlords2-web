# Milestone 3: Combat and Saves — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

> **Status:** Written through Task 15. Still not reviewed. Tasks 1-4 are already committed
> (`c476793` through `5dde64e`); do not redo them. Start at Task 5.

**Goal:** A human stack next to a neutral or enemy city or army attacks it exactly as the original
does — the attack rules, the battle (gather, values, rounds, aftermath), capture, loot, medals,
the Victory choice (Occupy / Pillage / Sack / Raze) and every window on the way, pixel-matched to
the original's battle shots — and a game can be saved and reopened: File > Save / Save As… /
Open… / Revert and Game > Save and End Turn, in the browser's IndexedDB, with export to and
import from a `.w2save` file. Before that, the three M3 entry criteria of the M2 ledger are met.

**Architecture:** Combat is engine code: `src/engine/battle.ts` (FUN_100ac0cc / FUN_1002d654 /
FUN_1002e7d4 / FUN_1002f194 as pure functions on the state), `src/engine/attack.ts` (FUN_1002da54
and the aftermath, the `answerTreaty` command) and `src/engine/victory.ts` (the `answerVictory`
command). An attack is a `move` or `step` command whose target is an adjacent foreign city or
army; it emits a `battle` event (everything the battle window shows, sprites and kills in order)
and, after a capture, waits in `GameState.decision` for `answerVictory`. Every roll is `dice()`
at the original's site, in the original's order. The UI's `GameFlow.combat()` plays those events
through new modal windows (`src/ui/game/battlewin.ts`, `victorywin.ts`, `pillagewin.ts`,
`medalwin.ts`, `askwin.ts`, `notice.ts`) built on a small dialog toolkit
(`src/ui/game/dialogs.ts`). Saves are `src/engine/save.ts` (a versioned JSON text: typed arrays
as base64, the whole `GameState` including `rng`), a `SaveStore` interface (`src/ui/saves.ts`,
an in-memory store for tests) with the IndexedDB store in `src/idbstore.ts`, and `src/ui/files.ts`
(the File menu's flows and the Load Game window `src/ui/game/loadwin.ts`). Import and export are
not File-menu items (Review Focus 11): `Files.exportText` / `importText` and the `__wl` hooks.

**Tech Stack:** as M2: Node 20+, TypeScript 5 strict (noUncheckedIndexedAccess), Vite 5,
Vitest 2, Playwright 1.4x, pngjs; Python 3 with Pillow through `uv run` for golden copies. No new
dependencies (IndexedDB is tested in the browser e2e, not in Node).

**Spec:** `docs/superpowers/specs/2026-10-02-warlords2-web-design.md` (milestone 3 "Engine core:
production, combat, cities, heroes, boats"; save/load is spec milestone 5, pulled forward at the
owner's request). M2 ledger `docs/superpowers/2026-10-03-m2-ledger.md`: "M3 ENTRY CRITERIA"
(Tasks 1-2) and the items marked for M3 (skip bit in `fortify & 0x40`, path cache cleared on save
and load, LoadAndPlayMusic). This plan's scope is the owner's M3 list; the spec's "lockstep with
the C remake over 20 turns" needs the remake's per-turn dump and is not in it (see Open questions
at the end).

## Global Constraints

- Everything in M1's and M2's Global Constraints still holds: private repo; 1024×768 game desktop
  without Mac OS parts; ≤0.5% per screen; `src/engine/` free of DOM, canvas and timers; speed
  mode; source citations `// main.c <Name>` and `// PPC FUN_xxxxxxxx` (find code by name —
  `grep -n '^static .* Name(' $DEC/src/main.c` — line numbers drift: `main.c` changed while this
  plan was written); integer maths with `Math.trunc`; no AI attribution in commits.
- **`apply` is the only way to change the game** and never mutates its input. The UI keeps its
  own state (selection, view, phase, the display freeze of Task 10) and never writes `GameState`.
  Tests may build states by editing a `structuredClone` (that is how every combat test places
  stacks).
- **Every roll is `dice()` (PPC FUN_1005f230) at the original's site and in its order**
  (`$DEC/docs/2026-10-03-dice-sites.md`): a battle's rounds (defender's die first), the "garrison
  fled" line, the medal (Dice(1,100) then Dice(1,n,-1), then its two window lines for a human),
  the two Victory lines, the Pillage/Sack/Raze notoriety, the treaty notoriety, the elimination
  line. No `Math.random()` in engine code or anything that reaches it.
- **The engine order of a battle is the original's** (FUN_1002da54 → FUN_1002d93c →
  FUN_100ac0cc → FUN_1002d654 → FUN_1002e7d4 → FUN_1002f194 → FUN_100472f4): the battle is fought
  with the attackers on their own tile (the target's map owner nibble picks the defenders' fight
  order and the neutral halving), and the winners advance onto the target only afterwards
  (FUN_1002d3ac). The C remake moves the stack onto the target before the battle (PathAttack); see
  Review Focus 1.
- **The AI is still the M2 stub** (milestone 4): no computer attacks, no computer-side battle code
  (FUN_10030490, the "you are being attacked" line, AIBattleMemory), no computer Victory choice.
  The computer sides' turn-1 free heroes are game start and are ported (Task 1).
- **Boats stay deferred**, except what a battle needs: the embarked value 4 on a water/shore
  battle tile (FUN_100ac0cc), the embarked medal veto (FUN_1002f194) and the post-battle boarding
  of FUN_1002d3ac (status bit + MP 0). Moving an embarked stack, landing, and drawing it as a boat
  stay milestone 5 (`boatsDeferred`).
- **Out of scope, kept as the original's defaults:** quests (the Victory default is Occupy;
  FUN_100472f4's quest defaults never apply), the history events (great battle, hero killed,
  capture: milestone 5), hero level-ups at turn start (FUN_10033b4c: milestone 5, with the
  promotion screen), the Military Advisor (cursor 9 stays a placeholder), sound (the WAR hold
  keeps the original's 123 ticks), the game-won check (FUN_1003d094: milestone 5).
- Golden screenshots are copied once into `tests/golden/` (RGB PNG) with a README line naming
  the source file, run and time; tests never read `$DEC`. In-game goldens use `inGameMasks()` /
  `MAC_OS_MASKS` plus cursor boxes and `hillMask` — never game content.
- The save format is this replica's own (spec: "own versioned format"); the original's Mac save
  files are out of scope.

## Review Focus

1. **Remake vs original disagreements** (each is a ruling of this plan and a C-remake mirror item
   in the M3 ledger seed): (a) battle before the advance (remake: PathAttack moves first, then
   fights at the target); (b) Pillage/Sack value is `abs(stat 4) / 2` of the full short
   (FUN_1004645c / FUN_1004639c with the `abs` import FUN_10003768) — the remake's
   `GetUnitTypeStat(t, 4)` reads the low byte (equal for every Grasslands type below 256 gold:
   Light Inf. 50 → 25, the pillage shot); (c) a computer side's turn-1 hero comes first in its
   turn start (FUN_100651cc step 1) and so gets the MP reset (14 + 2 = 16); the remake creates it
   in ExecuteAITurn after the reset (14); (d) the two-line notice (View 1020 '2st1'/'2st2', 94 high,
   lines at 26 and 44: `fg2c_after.png`) — the remake draws it 114 high with lines at 25 and 55;
   (e) the save keeps the Random() state: the original never saves randSeed (a reverted battle
   re-rolls there), the owner asked for "full GameState incl. RNG".
2. **One record per unit.** The remake's 504d545 (memory note unit-records-one-per-unit): every
   produced unit and every hero ally is its own record (FUN_1004a5f0 / FUN_10053838); packing into
   a record's free slots only when the 100-record table is full. Combat gathers the attackers by
   record and group tag, so packed records would fight with units the original keeps apart.
3. **The battle's Random() calls.** For a human attack: the rounds (2 per duel round), the fled
   line (only for an empty city), the medal rolls (only for a worthy battle with a hero), the two
   Victory lines. The headless replay seed (Task 11) depends on this order.
4. **The terrain layer becomes state** (`GameState.tiles`, MAP byte 0): Raze writes the ruin tiles
   (main.c ApplyVictoryChoice: `0xA0 + 2*owner + dx + dy*0x10`). Every terrain read in the engine
   and the UI moves from `World` to the state (Task 3).
5. **Decisions.** `GameState.pending` stays the hero offer; `GameState.decision` holds the treaty
   question and the Victory choice. `endTurn` and `save` refuse while either waits.
6. **Display freeze.** The original's battle shots show the map and the info window lagging the
   engine: during the kills the pre-battle map; at the result lines the captured city with the
   hero on it but the info window still "10" (the cost is paid with the advance after the window,
   `battle.c09` vs `battle.victory`). The UI reproduces this with `GameController.display`, never
   by changing the engine order.
7. **Save format and purity.** `encodeSave`/`decodeSave` are pure; the `save` command clears the
   path cache first (FUN_1001e3ec → FUN_1004248c clears it at every save, which changes later
   routes in the original too); a decoded state's path cache is cleared (the original's load).

8. **The medal's first roll does not wait for the hero.** FUN_1002f194 rolls Dice(1,100) when the
   battle is worthy, no attacker is embarked and a non-hero candidate exists, and only then
   requires the hero; the pick Dice(1,n,-1) follows only if the d100 is under the threshold and
   the attack had a hero. Review Focus 3's "with a hero" is that second roll. A battle that is
   not worthy rolls nothing for the medal (the turn-3 Myre fight is one of those).
9. **Result lines roll only for an empty city.** FUN_1002f97c's fled line is Dice(1,4,-1) into
   DAT 743-746, and only when the attacker won a city whose defender list was empty. Every other
   result line is a fixed DAT index. The two Victory lines (370+Dice(1,4,-1), then
   374+Dice(1,3,-1)) are rolled when the capture stores `decision`, after the medal rolls.
10. **Idle frames, not the animation, are the headed goldens.** The replay harness treats `wait`
    as "until the flow is idle", and a dev build's `wait()` is zero, so the WAR hold and the kill
    steps never sit on a frame the harness can tell apart. Task 11 compares the four idle frames
    (result, Victory, Pillage, the map after). The WAR picture and the kill steps are drawn and
    timed in Tasks 8 and 10; they are not separate e2e goldens.
11. **Import and export are not menu items.** The original's File menu is unchanged (a new item
    would miss every menu golden). `Files.exportText` / `importText` and the `__wl` hooks of
    Task 14 are the spec's `.w2save` file. Open / Save / Save As / Revert are the original
    commands (20 / 30 / 32 / 34) and Game > Save and End Turn is 1907.
12. **Neutral production keeps one record per unit** (Review Focus 2), not the remake's
    merge-first loop. The AI chooser FUN_1001e794 is milestone 4: an attacked neutral city with
    no production set does not roll.

13. **Who is named.** The result lines and the Victory screen name the first attacking hero who
    is still alive after the fight (a sprite 0x1C/0x1D standing with the stack). A hero who fell
    is not named; the side's name is used (main.c CheckAndResolveCombat reads the record after
    BattleApply). AwardMedal's hero test is the other one: any attacker that entered the battle
    as a hero counts, dead or alive, and it is tested only after the d100 (Review Focus 8).
14. **The replay skips the animation samples.** `wait` means "until idle", and a dev build's
    `wait()` is zero, so the battle window is already waiting for a click when the script's
    kill-animation steps run. Those steps, from `fight_turn3.fight00` through the step before
    `battle.c09`, are not delivered (the click at [460, 565] would dismiss the window). `f00`
    stays the screens2 stop. The four idle frames are the goldens (Review Focus 10).

---

## File Structure

New and changed files (M2 files not listed are unchanged):

```
warlords2-web/
  src/
    data/
      scenario.ts              + scnMaxBonus, scnTutorial (Task 4)
      units.ts                 + S.SITE..S.SPECIAL stat names (Task 4)
    engine/
      state.ts                 + Army.medals, City.attackedBy, GameState.tiles/decision/lastAttTypes/over, Decision (Task 3); City.origin (Task 5)
      terrain.ts               tileAt, terrainAt on the state (Task 3)
      commands.ts              + answerTreaty, answerVictory, save; combat/save/elimination events, Line (Tasks 2, 5, 6, 12)
      armies.ts                newArmy medals (Task 3)
      heroes.ts                no computer heroes in answerHero; allies one record each, per-ally walk (Task 1)
      turnstart.ts             computer turn-1 hero first; one record per produced unit (Task 1)
      turn.ts                  elimination event, explicit no-human stop, human flag kept (Task 2)
      init.ts                  launch/begin seed points, helmet die, tiles, new fields (Tasks 2, 3)
      battle.ts                gather, values, rounds, apply, medal (Tasks 4, 5)
      attack.ts                FUN_1002da54 + aftermath, capture, treaty (Task 5)
      victory.ts               Occupy / Pillage / Sack / Raze (Task 6)
      move.ts                  attacks go to attack.ts; exports for it; terrain from the state (Tasks 3, 5)
      fog.ts                   terrain from the state (Task 3)
      save.ts                  encodeSave / decodeSave, the save command (Task 12)
    gfx/
      controls.ts              + drawT3DFrame (moved from herowin/citywin) (Task 7)
    ui/
      saves.ts                 SaveStore, MemorySaveStore (Task 13)
      files.ts                 Files: Save, Save As, Open, Revert, Import, Export (Tasks 13, 14)
      app.ts                   store, loadGame, file commands, hooks (Tasks 13, 14)
      game/
        dialogs.ts             MacApp placement, marble frames, line format (Task 7)
        prodview.ts            drawProdView (moved from citywin) (Task 7)
        notice.ts              View 1020 one/two-line notices (Task 7)
        battlewin.ts           View 4400 (Task 8)
        victorywin.ts          View 3800 (Task 9)
        pillagewin.ts          View 3810 (Task 9)
        medalwin.ts            View 4410 (Task 9)
        askwin.ts              Views 3410 (yes/no) and 3400 (name) (Tasks 9, 13)
        loadwin.ts             the Load Game window (Task 14)
        controller.ts          display freeze, war, saveName, undoable, onCombat (Task 10)
        flow.ts                combat(), notices, phases (Task 10)
        menus.ts               battle/dialog/over phases, Edit rule, file commands (Tasks 10, 13)
        mapinput.ts            attack clicks through runMove (Task 10)
        mapwin.ts              WAR picture, title, razed cities, terrain from the state (Tasks 3, 8, 13)
        overview.ts            terrain from the state, razed tiles (Task 3)
        herowin.ts, citywin.ts use the extracted helpers (Task 7)
    idbstore.ts                IdbSaveStore (browser) (Task 14)
    main.ts                    store, import/export DOM hooks, __wl additions (Tasks 11, 14)
  tests/
    golden/*.png               battle, Victory, Pillage, elimination, no-human goldens (Tasks 7-9, 11)
    util/game.ts               heroAt, MYRE helpers (Task 5)
    util/replay.ts             myreReplay, replaySeed (Task 11)
    unit/entry.test.ts         Tasks 1-2
    unit/battle.test.ts        Task 4
    unit/attack.test.ts        Task 5
    unit/victory.test.ts       Task 6
    unit/dialogs.test.ts       Task 7
    unit/battlewin.test.ts     Task 8
    unit/victorywin.test.ts    Task 9
    unit/combatflow.test.ts    Task 10
    unit/save.test.ts          Task 12
    unit/files.test.ts         Tasks 13-14
    e2e/replay.spec.ts         the fight and battle shots (Task 11)
    e2e/saves.spec.ts          save, reload, open, export, import (Task 15)
```

`$DEC` = `/Users/lucaspick/workspace/itpick/warlords2-decompile`. The original's shots are in
`$DEC/.devloop/shots/3200/`. The `full_t1_t3` shots come from two runs whose file numbers
interleave; this plan uses the **8:43-8:46 PM run** (as M2 did), whose files are listed by number
in each task (the other run, 8:16-8:17 PM, has the same names at other numbers: check the
timestamp with `stat -f '%Sm' -t '%H:%M' <file>` if in doubt).

---
### Task 1: Computer heroes on their own turn 1; one record per produced unit and per ally

M3 entry criteria (a) and (c, first half). Today `answerHero` creates every computer side's free
hero when the human hires on turn 1 (so a second human's turn-1 hire creates them again), and
production and hero allies pack units into existing records. The original:

- **Computer path of a turn start** (PPC FUN_100651cc, `$DEC/docs/2026-10-03-review-turnflow-combat.md`
  part A): 1. hero offer (FUN_10032a24; on turn 1 the free hero, FUN_10033548: name pick
  FUN_1003302c, record FUN_10033280), 2. level-ups, 3. income, 4. production, 5. single-unit
  groups, 6. MP reset, 7. fortify, 8. status clear, 9. the AI. So a computer's turn-1 hero exists
  before its MP reset: 14 + min(14, 2) = 16 MP. The paid offers of turn ≥ 2 for a computer side
  need FUN_1000db10 (the AI's city override): milestone 4.
- **Production** (FUN_1004a854 → FUN_1004a350(city, 0) → FUN_1004a5f0): a new unit record on the
  first tile of the city's 2×2 with fewer than 8 units (any owner); a full city makes nothing and
  its countdown stays 0 (FUN_1004af7c re-arms only a city that produced). Packing into a record's
  free slot only when the 100-record table is full (memory note unit-records-one-per-unit; remake
  504d545).
- **Hero allies** (FUN_10032e2c calls FUN_10053838 once per ally): each ally walks from the
  hero's tile on its own; a walk that fails after 10 tries loses that ally only — the next one
  walks again. Each ally is a new record with current MP = its moves.

**Files:**
- Create: `tests/unit/entry.test.ts`
- Modify: `src/engine/heroes.ts`, `src/engine/turnstart.ts`, `tests/unit/newgame.test.ts`, `tests/unit/turn.test.ts`

**Interfaces:**
- Produces (`src/engine/heroes.ts`): `aiTurnOneHero(s: GameState, w: World, p: number): void`
  (FUN_10032a24's turn-1 branch for a computer side: `aiGiveInitialHero` when `s.turn <= 1`);
  `addAlliesToStack(s, w, armyIdx, type, count): number` keeps its signature (new semantics).
- `answerHero` no longer creates computer heroes.

- [ ] **Step 1: Write the failing tests**

`tests/unit/entry.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { erythea, turn1 } from '../util/game';
import { newGame } from '../../src/engine/init';
import { apply } from '../../src/engine/commands';
import { addAlliesToStack } from '../../src/engine/heroes';
import { processStartOfTurn } from '../../src/engine/turnstart';
import { HERO } from '../../src/data/units';
import { EMPTY } from '../../src/engine/armies';
import type { GameState } from '../../src/engine/state';

const heroesOf = (s: GameState, p: number) => s.armies.filter(a => a.owner === p && a.types[0] === HERO);
const MIREA = 1;

describe('computer sides get their free hero on their own turn 1 (PPC FUN_100651cc -> FUN_10032a24 -> FUN_10033548)', () => {
  test('the human\'s hire makes no computer hero and rolls nothing', () => {
    const { w, setup } = erythea();
    const g = newGame(w, setup, 1);
    const r = apply(g.state, { type: 'answerHero', hire: true, name: 'Sir Gregor', female: false }, w);
    for (let p = 1; p < 8; p++) expect(heroesOf(r.state, p)).toHaveLength(0);
    expect(r.state.rngCalls).toBe(g.state.rngCalls);
    expect(r.events.map(e => e.type)).toEqual(['heroHired', 'cityProduction']);
  });
  test('End Turn: each computer side\'s hero at its capital, made before its MP reset (14 + 2 = 16), one Dice(1,8) name each', () => {
    const { w, s } = turn1();
    const r = apply(s, { type: 'endTurn' }, w);
    for (let p = 1; p < 8; p++) {
      const h = heroesOf(r.state, p);
      expect(h).toHaveLength(1);
      expect([h[0]!.x, h[0]!.y]).toEqual([r.state.players[p]!.home.x, r.state.players[p]!.home.y]);
      expect(h[0]!.mp).toBe(16);
      expect(w.heroNames[p]!.slice(0, 8).map(n => n.name)).toContain(h[0]!.name);
    }
    expect(r.state.rngCalls - s.rngCalls).toBe(8);   // 7 names, then the Sirians' turn-2 hero cost roll
  });
  test('two humans (sides 0 and 3): the second human\'s turn-1 hire makes no computer hero', () => {
    const { w, setup } = erythea();
    const q = structuredClone(setup);
    q.sides[3]!.level = 'human';
    let s = apply(newGame(w, q, 1).state, { type: 'answerHero', hire: true, name: 'A', female: false }, w).state;
    const t = apply(s, { type: 'endTurn' }, w);                                   // sides 1, 2, then human 3
    expect(t.events.filter(e => e.type === 'aiTurn').map(e => (e as { player: number }).player)).toEqual([1, 2]);
    expect(t.state.pending?.player).toBe(3);
    s = apply(t.state, { type: 'answerHero', hire: true, name: 'B', female: false }, w).state;
    expect([1, 2, 4, 5, 6, 7].map(p => heroesOf(s, p).length)).toEqual([1, 1, 0, 0, 0, 0]);
    s = apply(s, { type: 'endTurn' }, w).state;                                   // sides 4-7, round, then human 0
    expect([1, 2, 4, 5, 6, 7].map(p => heroesOf(s, p).length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('production: one record per unit (PPC FUN_1004a350 / FUN_1004a5f0)', () => {
  test('the unit is a new record on the first city tile with fewer than 8 units', () => {
    const { w, s } = turn1();
    const m = s.cities[MIREA]!;
    let t = apply(s, { type: 'setProduction', city: MIREA, unitType: 1 }, w).state;
    const records = t.armies.length;
    for (let i = 0; i < m.slotTurns[m.slots.indexOf(1)]!; i++) t = apply(t, { type: 'endTurn' }, w).state;
    const made = t.armies.slice(records).filter(a => a.owner === 0 && a.types[0] === 1);
    expect(made).toHaveLength(1);
    expect(made[0]!.types.slice(1)).toEqual([EMPTY, EMPTY, EMPTY]);
    expect([made[0]!.x, made[0]!.y]).toEqual([86, 8]);                            // (86,8) holds 2 units
  });
  test('a city whose four tiles hold 8 units each makes nothing; its countdown stays 0', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), m = t.cities[MIREA]!;
    m.production = 1; m.progress = 1;
    for (let k = 0; k < 4; k++) {
      const tx = m.x + (k & 1), ty = m.y + (k >> 1);
      const have = t.armies.filter(a => a.x === tx && a.y === ty).reduce((n, a) => n + a.types.filter(u => u !== EMPTY).length, 0);
      for (let j = have; j < 8; j++) {
        const a = structuredClone(t.armies[0]!);
        Object.assign(a, { x: tx, y: ty, owner: 0, types: [2, EMPTY, EMPTY, EMPTY], strength: [2, 0, 0, 0], items: [0, 0, 0, 0] });
        t.armies.push(a);
      }
    }
    const n = t.armies.length;
    processStartOfTurn(t, w, 0);
    expect(t.armies.length).toBe(n);
    expect(t.cities[MIREA]!.progress).toBe(0);
  });
});

describe('hero allies: one record each, each walks on its own (PPC FUN_10032e2c -> FUN_10053838)', () => {
  test('three allies on a free tile: three new records with MP = moves', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), hero = t.armies.findIndex(a => a.types[0] === HERO && a.owner === 0);
    Object.assign(t.armies[hero]!, { x: 89, y: 11 });
    const before = t.armies.length;
    expect(addAlliesToStack(t, w, hero, 2, 3)).toBe(3);
    const made = t.armies.slice(before);
    expect(made.map(a => [a.x, a.y, a.types[0], a.types[1], a.mp])).toEqual([[89, 11, 2, EMPTY, 12], [89, 11, 2, EMPTY, 12], [89, 11, 2, EMPTY, 12]]);
    expect(t.rngCalls).toBe(s.rngCalls);                                         // no walk, no roll
  });
  test('a failed walk loses that ally only: the next one walks again', () => {
    const { w, s } = turn1();
    const t = structuredClone(s), hero = t.armies.findIndex(a => a.types[0] === HERO && a.owner === 0);
    // the hero's tile holds 9 units: every ally has to walk off it
    const tile = { x: t.armies[hero]!.x, y: t.armies[hero]!.y };
    for (let j = 0; j < 7; j++) t.armies.push(Object.assign(structuredClone(t.armies[hero]!), { name: '', types: [2, EMPTY, EMPTY, EMPTY], items: [0, 0, 0, 0] }));
    const calls = t.rngCalls, before = t.armies.length;
    const added = addAlliesToStack(t, w, hero, 2, 2);
    // every walk starts at the hero's full tile: each ally rolls at least one step (2 dice)
    expect(t.rngCalls - calls).toBeGreaterThanOrEqual(4);
    expect(t.armies.length - before).toBe(added);
    expect(t.armies.slice(before).every(a => !(a.x === tile.x && a.y === tile.y))).toBe(true);
  });
});
```

In `tests/unit/newgame.test.ts`, test "hiring the free hero": the title becomes
`'hiring the free hero: at Mirea, no cost, 14 moves; no computer hero yet'` and the two lines
about computer heroes become:
```ts
    expect(s.armies.filter(a => a.owner >= 1 && a.owner <= 7 && a.types[0] === HERO)).toHaveLength(0);
    expect(s.rngCalls - calls).toBe(0);    // the computer heroes come on their own turn 1 (Task 1)
```
In `tests/unit/turn.test.ts`: "the only Random() call is the turn-2 hero cost roll" becomes
```ts
  test('Random() on End Turn: the 7 computer heroes\' names, then the turn-2 hero cost roll (268 gold < 301: no offer)', () => {
    expect(r.state.rngCalls - s.rngCalls).toBe(8);
    expect(r.events.some(e => e.type === 'heroOffer')).toBe(false);
  });
```
and the production test ("joins an own record") is deleted (entry.test.ts replaces it).

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/entry.test.ts tests/unit/newgame.test.ts tests/unit/turn.test.ts`
Expected: FAIL (computer heroes made in `answerHero`; produced units merged; allies packed).

- [ ] **Step 3: Implement**

`src/engine/heroes.ts`:
- In the `answerHero` handler delete the loop `for (let p = 0; p < 8; p++) { ... aiGiveInitialHero(s, w, p); }`
  (keep `turnOneProduction`).
- Add:
```ts
/** PPC FUN_10032a24 for a computer side, the turn-1 branch (FUN_100651cc step 1): the free hero at
 *  the capital (FUN_10033548). The paid offers of later turns use the AI's city choice
 *  (FUN_1000db10): milestone 4. No offer once dominance is set (gs+0x15e: milestone 5). */
export function aiTurnOneHero(s: GameState, w: World, p: number): void {
  if (s.turn <= 1) aiGiveInitialHero(s, w, p);
}
```
- Replace `addAlliesToStack` with:
```ts
/** main.c AddAlliesToStack (PPC FUN_10032e2c calls FUN_10053838 once per ally): from the hero's
 *  tile, a tile with under 8 units that is the side's or empty, else a random walk of
 *  (Dice(1,3,-2), Dice(1,3,-2)) steps; after 10 failed tries THAT ally is lost and the next one
 *  walks again from the hero. Each ally is a new record (FUN_10021434) with the type's strength
 *  and moves, current MP = moves, upkeep 0; only with the 100-record table full does it go into a
 *  free slot of a record of the side on the tile. Returns the number of units added. */
export function addAlliesToStack(s: GameState, w: World, armyIdx: number, type: number, count: number): number {
  const army = s.armies[armyIdx];
  if (!army) return 0;
  const owner = army.owner;
  let hp = typeStat(w, type, 0), mv = typeStat(w, type, 3);
  if (hp < 1) hp = 3;
  if (mv < 1) mv = 10;
  let added = 0;
  for (let n = 0; n < count; n++) {
    let x = army.x, y = army.y, tries = 10, placed = true;
    for (;;) {
      const t = x >= 0 && x < MAP_W && y >= 0 && y < MAP_H ? alliesTileUnits(s, x, y) : { units: 99, own: 0x0f };
      if (t.units < 8 && (t.units === 0 || t.own === owner)) break;
      x += dice(s, 1, 3, -2); y += dice(s, 1, 3, -2);
      if (--tries === 0) { placed = false; break; }
    }
    if (!placed) continue;
    let dst: Army | null = null, ds = 0;
    if (s.armies.length < 100) {
      dst = newArmy();
      dst.x = x; dst.y = y;
      dst.owner = owner;                                  // +0x15
      dst.originOwner = army.originOwner;                 // +0x2F
      s.armies.push(dst);
    } else {
      for (const a of s.armies.slice(0, 100)) {           // the table is full: a free slot of ours there
        if (a.x !== x || a.y !== y || a.owner !== owner) continue;
        const k = a.types.indexOf(EMPTY);
        if (k >= 0) { dst = a; ds = k; break; }
      }
      if (!dst) continue;
    }
    dst.types[ds] = type;                                 // +0x16+k
    dst.baseMove[ds] = mv;                                // +0x1A+k
    dst.strength[ds] = hp;                                // +0x1E+k
    dst.upkeep[ds] = 0;                                   // +0x22+k
    dst.xp[ds] = 0;                                       // +0x26+k
    if (ds === 0) { dst.sprite = w.units[type]?.id ?? type; dst.mp = mv; }   // FUN_10053838: cur = moves
    recalcArmyStrength(dst);
    const o = y * MAP_W + x;
    s.tileFlags[o] = (s.tileFlags[o]! & 0xe0) | 0x10 | (owner & 0x0f);
    added++;
  }
  return added;
}
```

`src/engine/turnstart.ts`, `processStartOfTurn`:
- First statement after `const cc = ...`: `if (!human) aiTurnOneHero(s, w, p);` with the comment
  `// PPC FUN_100651cc step 1: a computer side's hero offer comes first (turn 1: the free hero)`.
  Import `aiTurnOneHero` from `./heroes`.
- In section 2 replace the merge-then-create block (from `let merge = -1, created = -1;` to the
  end of the `else if (s.armies.length < 100) { ... }` block) with:
```ts
      // PPC FUN_1004a350(city, 0): the first tile of the city's 2x2 with fewer than 8 units
      // (FUN_1002122c counts every unit on the tile); none: nothing is made and the countdown
      // stays 0 (FUN_1004af7c re-arms only a city that produced)
      let tx = -1, ty = -1;
      for (let ti = 0; ti < 4 && tx < 0; ti++) {
        const x = city.x + (ti & 1), y = city.y + (ti >> 1);
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) continue;
        let units = 0;
        for (const a of s.armies.slice(0, 100)) if (a.x === x && a.y === y) units += a.types.filter(u => u !== EMPTY).length;
        if (units < 8) { tx = x; ty = y; }
      }
      const str = (): number => {
        let v = citySlotStat(s, w, i, t, 0);
        if (techFlag(w, p)) { v += 2; if (v > 9) v = 9; }   // 68k CODE_080 FUN_00001858
        return v;
      };
      let made = false;
      if (tx >= 0 && s.armies.length < 100) {
        // FUN_1004a5f0: a new unit record
        const a = newArmy();
        a.x = tx; a.y = ty;
        a.name = (w.units[t]?.name ?? '').slice(0, 16);     // +4: the type's name
        a.owner = p;                                        // +0x15
        a.types[0] = t;
        a.sprite = w.units[t]?.id ?? t;                     // +0x14: unit table byte 0
        a.baseMove[0] = citySlotStat(s, w, i, t, 3);
        a.strength[0] = str();
        a.upkeep[0] = slotUpkeep(s, w, i, t);               // FUN_1004a5f0: slot cost / 2
        recalcArmyStrength(a);
        a.originOwner = p;                                  // +0x2F
        a.mp = a.baseMove[0]!;                              // current = the unit's moves
        s.armies.push(a);
        made = true;
      } else if (tx >= 0) {
        // the 100-record table is full: into a free slot of an own record on the city's 2x2
        for (let ti = 0; ti < 4 && !made; ti++) {
          const x = city.x + (ti & 1), y = city.y + (ti >> 1);
          for (const a of s.armies.slice(0, 100)) {
            if (a.x !== x || a.y !== y || a.owner !== p) continue;
            const k = a.types.indexOf(EMPTY);
            if (k < 0) continue;
            a.types[k] = t; a.baseMove[k] = citySlotStat(s, w, i, t, 3); a.strength[k] = str();
            a.upkeep[k] = slotUpkeep(s, w, i, t); a.xp[k] = 0;
            recalcArmyStrength(a);
            made = true;
            break;
          }
        }
      }
      // FUN_1004a5f0 leaves the countdown at 0; only the human path restarts it (FUN_1004af7c)
      timer = made && human ? citySlotStat(s, w, i, t, 1) : 0;
```

- [ ] **Step 4: Run the tests**

Run: `npm test`
Expected: all pass. The turn-2/3 positions and gold of `turn.test.ts` do not change (the
computer heroes have no upkeep and stand in their own capitals).

- [ ] **Step 5: Commit**

```bash
git add src/engine tests
git commit -m "Computer sides' turn-1 heroes on their own turn; one record per produced unit and per hero ally; a failed ally walk loses that ally only"
```

---
### Task 2: The seed point, the helmet die, elimination and the no-human stop

M3 entry criteria (b) and (c, second half).

- **Seed point.** The original rolls the overview's hill pool when the setup window loads the
  scenario (256 × Dice(1,3,1), PPC FUN_10063af8), then, with the voice preference on, Begin
  Game's helmet line 'vbegin' rolls its blink counter (Dice(1,30,10), FUN_10092c5c(1) from
  FUN_1005a6ac; `main.c HelmetVoice`), and only then BeginNewGame (turn order, first side, sites,
  ...). The agreed lockstep point is the C remake's randSeed **at BeginNewGame entry**, i.e. after
  both. `newGame` gets `{ from: 'launch' | 'begin', voice }`: `'launch'` (the app) takes the seed
  at scenario load and makes those 257 rolls itself; `'begin'` takes the seed at BeginNewGame
  entry and rolls the pool from a scratch stream (it only colours overview pixels). The voice
  preference defaults on (the original's default; the sound settings of milestone 5 feed it).
- **Elimination** (PPC FUN_1003cb84, main.c EliminateDeadPlayers / ShowEliminationNotification):
  the fallen side keeps its human flag (the original never writes gs+0xD0 there); its notice line
  is picked for every fallen side with Dice(1,5,-1) from DAT 206-210 (DAT group 0xC, five lines).
- **No human left:** an explicit check replaces the 64-iteration throw. The original then lets the
  computer sides play on (main.c AdvanceToNextPlayer: 4000-turn guard, Shift stops it; DAT 215/216
  "No further human resistance is possible!" / "But the battle will continue!", shot
  `fg2c_after.png`); with the AI stubbed until milestone 4 the engine stops there:
  `noHumanLeft`, `state.over = 'noHuman'`, and End Turn refuses.

**Files:**
- Modify: `src/engine/init.ts`, `src/engine/turn.ts`, `src/engine/state.ts`, `src/engine/commands.ts`, `tests/unit/entry.test.ts`, `tests/unit/newgame.test.ts`, `tests/unit/commands.test.ts`

**Interfaces:**
- Produces: `newGame(w: World, setup: SetupState, seed: number, opts?: NewGameOptions): Applied`
  with `export type NewGameOptions = { from?: 'launch' | 'begin'; voice?: boolean }` (defaults
  `'launch'`, `true`); `GameState.over: 'noHuman' | null`; events
  `{ type: 'sideEliminated'; player: number; line: number }` (line = DAT index 206..210) and
  `{ type: 'noHumanLeft' }`; `eliminateDeadPlayers(s, w, ev)`; `advanceToNextPlayer(s, w, ev):
  boolean` (false = no human left).

- [ ] **Step 1: Write the failing tests**

Append to `tests/unit/entry.test.ts` (and add `import { dice, random } from '../../src/engine/rng';`
to its imports at the top):
```ts

describe('the seed point (M2 ledger, M3 entry criterion b)', () => {
  test("'launch': the 256 pool rolls, the helmet's Dice(1,30,10), then FUN_1003c838's swaps from call 258", () => {
    const { w, setup } = erythea();
    const q = { ...setup, options: { ...setup.options, randomTurns: true } };
    const s = newGame(w, q, 1).state;
    const r = { rng: 1, rngCalls: 0 };
    const pool = Array.from({ length: 256 }, () => dice(r, 1, 3, 1));
    expect(s.hillPool).toEqual(pool);
    const helmet = dice(r, 1, 30, 10);
    expect(helmet).toBeGreaterThanOrEqual(11);
    const order = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let k = 0; k < 20; k++) {
      const a = dice(r, 1, 8, -1), b = dice(r, 1, 8, -1);
      const t = order[b]!; order[b] = order[a]!; order[a] = t;
    }
    expect(s.order).toEqual(order);
  });
  test("'begin' starts the game stream at the seed: the 'launch' game from the stream 257 calls on", () => {
    const { w, setup } = erythea();
    const launch = newGame(w, setup, 1).state;
    const r = { rng: 1, rngCalls: 0 };
    for (let i = 0; i < 257; i++) random(r);
    const begin = newGame(w, setup, r.rng, { from: 'begin' }).state;
    expect(launch.rngCalls - begin.rngCalls).toBe(257);
    expect({ ...begin, hillPool: [], rngCalls: 0 }).toEqual({ ...launch, hillPool: [], rngCalls: 0 });
    expect(begin.hillPool).toHaveLength(256);
  });
  test('voice off: no helmet die', () => {
    const { w, setup } = erythea();
    expect(newGame(w, setup, 1).state.rngCalls - newGame(w, setup, 1, { voice: false }).state.rngCalls).toBe(1);
  });
});

describe('elimination at the round boundary (PPC FUN_1003cb84)', () => {
  test('a side without a city falls with its notice line; its records go', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    const cap = t.cities.findIndex((c, i) => i < t.cityCount && c.owner === 1);
    t.cities[cap]!.owner = 0;
    const r = apply(t, { type: 'endTurn' }, w);
    const e = r.events.find(x => x.type === 'sideEliminated') as { player: number; line: number } | undefined;
    expect(e?.player).toBe(1);
    expect(e!.line).toBeGreaterThanOrEqual(206);
    expect(e!.line).toBeLessThanOrEqual(210);
    expect(r.state.players[1]!.alive).toBe(false);
    expect(r.state.armies.some(a => a.owner === 1)).toBe(false);
    expect(r.events.at(-1)?.type).not.toBe('noHumanLeft');
  });
  test('the last human falls: the human flag stays, "No further human resistance", the game stops', () => {
    const { w, s } = turn1();
    const t = structuredClone(s);
    t.cities[MIREA]!.owner = 1;
    const r = apply(t, { type: 'endTurn' }, w);
    expect(r.events.map(e => e.type).slice(-2)).toEqual(['sideEliminated', 'noHumanLeft']);
    expect(r.state.over).toBe('noHuman');
    expect([r.state.players[0]!.alive, r.state.players[0]!.human]).toEqual([false, true]);
    expect(() => apply(r.state, { type: 'endTurn' }, w)).toThrow(/over/);
  });
});
```
In `tests/unit/newgame.test.ts`, the test "the first 256 Random() calls are the pool" is deleted
(entry.test.ts replaces it). The regression pins of the "structure, not seed coincidence"
describe are values of this engine's own stream, which the helmet die shifts by one call: after
Step 3, run `npx vitest run tests/unit/newgame.test.ts`, check that only the pinned numbers fail
(`check()`'s structural assertions must pass for every seed), and replace them with the values
the failure messages print — `rngCalls` for seed 1 and for Quick Start, seed 1's
`[slotStrength, slotTurns, slotMove, slotCost]`. For the "jittered" test find a new seed with
```ts
for (let seed = 1; seed < 500; seed++) {
  const m = newGame(w, setup, seed).state.cities[MIREA]!;
  if (m.slotCost[1] !== 8 && m.slotMove[1] !== 16) { console.log(seed, m.slotCost[1], m.slotMove[1]); break; }
}
```
(run once inside a scratch `test`, then delete it) and pin that seed's cost, moves and gold the
same way; rename the test after the new seed. In `tests/unit/commands.test.ts`'s `emptyState`
add `over: null`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/entry.test.ts`
Expected: FAIL (no helmet die, no `from` option, `eliminateDeadPlayers` sets `human = false` and
emits nothing, `endTurn` throws "no human side left").

- [ ] **Step 3: Implement**

`src/engine/state.ts`, `GameState`, after `hillPool`:
```ts
  /** The game has stopped: 'noHuman' when the last human side fell (the original lets the
   *  computer sides play on: milestone 4). */
  over: 'noHuman' | null;
```
`src/engine/commands.ts`, `GameEvent`, add:
```ts
  | { type: 'sideEliminated'; player: number; line: number }     // View 1020: DAT `line` (206..210) with the side's name
  | { type: 'noHumanLeft' }                                       // View 1020 two lines: DAT 215, 216
```
`src/engine/init.ts`:
```ts
/** Where `seed` is taken (M2 ledger, M3 entry criterion b). 'launch' (the app): randSeed when the
 *  scenario loads; the overview's hill pool (PPC FUN_10063af8) and, with the voice on, the
 *  helmet's 'vbegin' blink counter (FUN_10092c5c(1) from FUN_1005a6ac: Dice(1,30,10)) come first.
 *  'begin' (the lockstep against the C remake): randSeed at the remake's BeginNewGame entry, after
 *  both; the pool comes from a scratch stream with the same seed (overview pixels only). */
export type NewGameOptions = { from?: 'launch' | 'begin'; voice?: boolean };
```
`newGame(w, setup, seed, opts: NewGameOptions = {})`: initialise `over: null` in the state
literal; replace the hill-pool loop with
```ts
  if ((opts.from ?? 'launch') === 'launch') {
    for (let i = 0; i < 256; i++) s.hillPool.push(dice(s, 1, 3, 1));
    if (opts.voice ?? true) dice(s, 1, 30, 10);        // FUN_10092c5c(1): the helmet's blink counter
  } else {
    const scratch = { rng: seed, rngCalls: 0 };
    for (let i = 0; i < 256; i++) s.hillPool.push(dice(scratch, 1, 3, 1));
  }
```
and update the comment above it (the helmet die is no longer "not ported").
At the end of `newGame`, replace the first-turn block's tail with
```ts
  const events: GameEvent[] = [];
  const first = s.players[s.current]!;
  let human = true;
  if (!first.alive || !first.human) {
    if (s.orderIndex > 0) s.orderIndex--;
    human = advanceToNextPlayer(s, w, events);
  } else processStartOfTurn(s, w, s.current);
  if (human) beginHumanTurn(s, w, s.current, events);
  return { state: s, events };
```
`src/engine/turn.ts`:
- `eliminateDeadPlayers(s, w, ev: GameEvent[])`: delete `pl.human = false;` (comment: `// gs+0xD0
  stays: PPC FUN_1003cb84 does not write the human flag`); after `pl.alive = false;` add
  `ev.push({ type: 'sideEliminated', player: p, line: 206 + dice(s, 1, 5, -1) });   // FUN_1005f678(0xc, -1)`.
  Update its doc comment (the notice is now emitted).
- `roundBoundary(s, w, ev)` passes `ev` on.
- `advanceToNextPlayer`:
```ts
/** main.c AdvanceToNextPlayer's loop: at a round end the round boundary; the next side in the
 *  order becomes current; a living one gets its start of turn, then a computer side plays (the M2
 *  stub) and a human ends the loop (true). With no living human the original lets the computer
 *  sides play on (4000-turn guard): milestone 4; here the game stops (false, 'noHumanLeft'). */
export function advanceToNextPlayer(s: GameState, w: World, ev: GameEvent[]): boolean {
  for (;;) {
    if (s.orderIndex > 7) roundBoundary(s, w, ev);        // gs+0x118, set when the index passed 7
    if (!s.players.some(p => p.alive && p.human)) {
      s.over = 'noHuman';
      ev.push({ type: 'noHumanLeft' });
      return false;
    }
    const next = s.order[s.orderIndex]!;
    s.current = next;                                      // gs+0x110
    s.orderIndex++;                                        // gs+0x174
    const pl = s.players[next]!;
    if (!pl.alive) continue;
    processStartOfTurn(s, w, next);
    if (pl.human) return true;
    aiTurnStub(s, w, next, ev);
  }
}
```
- The `endTurn` handler:
```ts
handle('endTurn', (s, _c, w, ev) => {
  if (s.over) throw new Error('endTurn: the game is over');
  if (s.pending) throw new Error('endTurn: a hero offer waits for answerHero');
  if (advanceToNextPlayer(s, w, ev)) beginHumanTurn(s, w, s.current, ev);
});
```

- [ ] **Step 4: Run the tests, re-pin the engine's own regression values**

Run: `npm test`
Expected: entry tests pass; only the pinned numbers listed in Step 1 fail in newgame.test.ts.
Re-pin them as Step 1 says and run `npm test` again: all pass. Run `npm run e2e -- replay`: the
M2 replay still passes (every Sirian HERONAM entry is male, so `replaySeed()` still returns 1;
nothing on the compared shots depends on the stream).

- [ ] **Step 5: Commit**

```bash
git add src/engine tests
git commit -m "Seed point: hill pool and the vbegin helmet die before Begin Game, 'begin' for the lockstep; elimination keeps the human flag and rolls its notice line; no-human stop instead of the loop guard"
```

---
### Task 3: State for combat: medals, the attacked-by mask, decisions, and the terrain layer in the state

Combat and Raze need state the M2 types do not have:
- `Army.medals[4]`: the medal count per unit (main.c GetMedals/SetMedals: nibbles at +0x38/+0x39;
  max 4); it travels with its unit through every slot move.
- `City.attackedBy`: the original's city+0x30 mask (main.c ext city +0x50), one bit per side,
  ORed in before a city battle's rounds (FUN_1002d93c); Active neutral cities produce only once
  attacked (FUN_1002ce38; turn.ts `processNeutralCities` reads it in Task 5).
- `GameState.tiles`: MAP byte 0 per tile (112 wide, row-major), copied from the scenario at
  `newGame`. Raze writes it (Task 6). Every terrain read of the engine and the UI goes through
  `src/engine/terrain.ts` from now on; `data/scenario.ts terrainType/tileIndex` stay only for
  code that runs before a state exists (`newGame`'s own set-up) and for the tests' masks.
- `GameState.decision`: the decision the engine waits for besides the hero offer — the treaty
  question (Task 5) and the Victory choice (Task 6).
- `GameState.lastAttTypes[8]`: the attackers' types in sorted order of the last battle
  (PPC 0x40850028, written by every battle and never cleared: FUN_1002e7d4 reads it for the
  defenders' experience; Task 5).

**Files:**
- Create: `src/engine/terrain.ts`, `tests/unit/terrain.test.ts`
- Modify: `src/engine/state.ts`, `src/engine/armies.ts`, `src/engine/init.ts`, `src/engine/heroes.ts`, `src/engine/move.ts`, `src/engine/fog.ts`, `src/engine/turn.ts`, `src/engine/turnstart.ts`, `src/ui/game/mapwin.ts`, `src/ui/game/overview.ts`, `src/ui/game/cursors.ts`, `src/ui/game/controlwin.ts`, `tests/unit/commands.test.ts`

**Interfaces:**
- Produces (`src/engine/state.ts`):
  ```ts
  /** What the engine waits for besides the hero offer (answerTreaty / answerVictory). */
  export type Decision =
    | { kind: 'treaty'; armies: number[]; to: Point; owner: number }
    | { kind: 'victory'; city: number; who: string; lines: [number, number]; enabled: boolean[]; def: number };
  // Army: medals: number[];  City: attackedBy: number;
  // GameState: tiles: Uint8Array; decision: Decision | null; lastAttTypes: number[];
  ```
- Produces (`src/engine/terrain.ts`):
  ```ts
  /** MAP byte 0 of tile (x, y) as the game now has it (main.c mapData[y*0xE0 + x*2]). */
  export function tileAt(s: Pick<GameState, 'tiles'>, x: number, y: number): number;
  /** main.c GetTerrainType on the state: SCN+0x710[tile], types above 11 read as plains. */
  export function terrainAt(s: Pick<GameState, 'tiles'>, w: World, x: number, y: number): number;
  /** The MAP byte 0 layer of a scenario (newGame's copy). */
  export function scenarioTiles(sc: ScenarioData): Uint8Array;
  ```
- `buildOverviewBase(a, w, hillPool, tiles = scenarioTiles(w.scenario))` and
  `isHillTile(w, x, y, tiles = scenarioTiles(w.scenario))` take the layer (the masks keep using
  the scenario's).

- [ ] **Step 1: Write the failing tests**

`tests/unit/terrain.test.ts`:
```ts
import { expect, test } from 'vitest';
import { turn1 } from '../util/game';
import { tileAt, terrainAt, scenarioTiles } from '../../src/engine/terrain';
import { terrainType, tileIndex } from '../../src/data/scenario';
import { previewPath } from '../../src/engine/move';
import { stackLeadAt } from '../../src/engine/stack';
import { newArmy } from '../../src/engine/armies';
import { buildOverviewBase } from '../../src/ui/game/overview';
import { testAssets } from '../util/harness';

test('newGame copies MAP byte 0 into the state; terrainAt reads it through SCN+0x710', () => {
  const { w, s } = turn1();
  expect(s.tiles).toHaveLength(112 * 156);
  expect(s.tiles).toEqual(scenarioTiles(w.scenario));
  for (const [x, y] of [[86, 8], [87, 14], [0, 0], [111, 155]] as const) {
    expect(tileAt(s, x, y)).toBe(tileIndex(w.scenario, x, y));
    expect(terrainAt(s, w, x, y)).toBe(terrainType(w.scenario, x, y));
  }
});

/** A plains tile without a road near Mirea (a road overrides the terrain cost and the overview colour). */
function plainsNearMirea(w: ReturnType<typeof turn1>['w']): { x: number; y: number } {
  for (let y = 10; y < 14; y++) for (let x = 84; x < 92; x++)
    if ((w.scenario.roads[y * 112 + x]! & 0x1f) === 0 && terrainType(w.scenario, x, y) === 7) return { x, y };
  throw new Error('no plains tile near Mirea');
}

test('the engine moves on the state\'s terrain, not the scenario\'s', () => {
  const { w, s } = turn1();
  const hero = stackLeadAt(s, w, 86, 8, 0), f = plainsNearMirea(w);
  expect(previewPath(s, w, [hero], f)).not.toBeNull();
  const t = structuredClone(s);
  let mountain = 0;
  while (w.scenario.scn[0x710 + mountain] !== 6) mountain++;           // a tile index of terrain 6
  t.tiles[f.y * 112 + f.x] = mountain;
  expect(terrainAt(t, w, f.x, f.y)).toBe(6);
  expect(previewPath(t, w, [hero], f)).toBeNull();                     // mountains: cost 0 on foot
});

test('the overview base follows the layer', () => {
  const { w, s } = turn1();
  const a = testAssets(), t = structuredClone(s.tiles), f = plainsNearMirea(w);
  let other = 0;
  while (w.scenario.scn[0x710 + other] !== 2) other++;                 // a water tile index
  t[f.y * 112 + f.x] = other;
  const one = buildOverviewBase(a, w, s.hillPool), two = buildOverviewBase(a, w, s.hillPool, t);
  const px = (b: Uint8Array) => [0, 1, 224, 225].map(d => b[(f.y * 2) * 224 + f.x * 2 + d]);
  expect(px(two)).not.toEqual(px(one));
});

test('new fields: medals, the attacked-by mask, no decision, the last attackers\' types', () => {
  const { s } = turn1();
  expect(newArmy().medals).toEqual([0, 0, 0, 0]);
  expect(s.armies.every(a => a.medals.length === 4)).toBe(true);
  expect(s.cities.every(c => c.attackedBy === 0)).toBe(true);
  expect(s.decision).toBeNull();
  expect(s.lastAttTypes).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
});
```
In `tests/unit/commands.test.ts`'s `emptyState`
add `tiles: new Uint8Array(112 * 156), decision: null, lastAttTypes: [0, 0, 0, 0, 0, 0, 0, 0]`.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/terrain.test.ts`
Expected: FAIL (`Cannot find module '../../src/engine/terrain'`).

- [ ] **Step 3: Implement**

`src/engine/terrain.ts`:
```ts
// The terrain layer the game changes (Raze writes ruin tiles: main.c ApplyVictoryChoice), read
// through the scenario's terrain-type table (SCN+0x710 = the original's gs+0x711).
import type { World } from '../data/world';
import { MAP_H, MAP_W, T, type ScenarioData } from '../data/scenario';
import type { GameState } from './state';

export function tileAt(s: Pick<GameState, 'tiles'>, x: number, y: number): number {
  return s.tiles[y * MAP_W + x]!;
}
export function terrainAt(s: Pick<GameState, 'tiles'>, w: World, x: number, y: number): number {
  const t = w.scenario.scn[0x710 + tileAt(s, x, y)]!;
  return t > 11 ? T.PLAINS : t;
}
export function scenarioTiles(sc: ScenarioData): Uint8Array {
  const out = new Uint8Array(MAP_W * MAP_H);
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) out[y * MAP_W + x] = sc.map[y * 0xe0 + x * 2]!;
  return out;
}
```
`src/engine/state.ts`: add `Decision` (as under Interfaces) and the fields with their comments:
`Army.medals: number[]; // +0x38/+0x39 nibbles per slot (main.c GetMedals), 0..4`,
`City.attackedBy: number; // ext+0x50 (the original's city+0x30): bit p = side p attacked it (FUN_1002d93c)`,
`GameState.tiles: Uint8Array; // MAP byte 0 per tile (112 wide): Raze changes it`,
`GameState.decision: Decision | null; // the treaty question / the Victory choice`,
`GameState.lastAttTypes: number[]; // 0x40850028: the last battle's attackers' types in fight order (8)`.
`src/engine/armies.ts` `newArmy`: `medals: [0, 0, 0, 0]`. `src/engine/heroes.ts`
`addAlliesToStack`: `dst.medals[ds] = 0;` after `dst.xp[ds] = 0;`. `src/engine/turnstart.ts`'s
pack-into-a-slot branch: `a.medals[k] = 0;`. `src/engine/init.ts`: `newCity` gets
`attackedBy: 0`; the state literal gets `tiles: scenarioTiles(w.scenario), decision: null,
lastAttTypes: [0, 0, 0, 0, 0, 0, 0, 0]`.

Terrain reads moved to the state (each keeps its citation):
- `move.ts`: `terr(w, x, y)` becomes `terr(s, w, x, y)` returning `terrainAt(s, w, x, y)`;
  `cityIsCoastal(s, w, cx, cy)`; `buildFlagGrid`'s `w.scenario.scn[0x710 + tileIndex(w.scenario, x, y)]`
  becomes `w.scenario.scn[0x710 + tileAt(s, x, y)]`; `setPenalty(sr, s, w, src, dst)`; the
  wavefront's adjacent test and `oneMPUseful` call `terr(s, w, ...)`.
- `armies.ts removeArmy`: `terrainAt(s, w, a.x, a.y) === 2`.
- `fog.ts fogRevealUnit`: `terrainAt(s, w, cx, cy) === T.CITY`.
- `turn.ts processNeutralCities`: `terrainAt(s, w, c.x, c.y) !== 10`.
- `turnstart.ts` fortify: `terrainAt(s, w, a.x, a.y)`.
- `ui/game/mapwin.ts`: the terrain pass uses `tileAt(s, tx, ty)` (s = `ctl.drawState()`); the
  naval-record test `terrainAt(s, w, a.x, a.y)`.
- `ui/game/cursors.ts`: both `terrainType(w.scenario, …)` become `terrainAt(s, w, …)`.
- `ui/game/controlwin.ts`: the Search test `terrainAt(s, ctl.w, lead.x, lead.y) === 11`.
- `ui/game/overview.ts`: `isHillTile(w, x, y, tiles = scenarioTiles(w.scenario))` reads
  `tiles[y * MAP_W + x]`; `buildOverviewBase(a, w, hillPool, tiles = scenarioTiles(w.scenario))`
  uses `tiles[y * MAP_W + x]` for `idx` and decides hills with it; the cache stores the tiles and
  compares them by value as it does the pool (`c.tiles.every((v, i) => v === tiles[i])`), and
  `drawOverview` passes `s.tiles`. Its comment "razing is milestone 3" becomes "a razed city
  rebuilds it (PPC FUN_10064498 repaints only the changed tiles; ruin tiles are not hill tiles,
  so the pool is read the same way and the rebuild equals the repaint)".

- [ ] **Step 4: Run all tests**

Run: `npm test && npm run e2e -- replay`
Expected: all pass (the layer equals the scenario's until something razes).

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "State for combat: medals, the attacked-by mask, decisions, the last attackers' types; the terrain layer is state and every terrain read uses it"
```

---
### Task 4: The battle core: both sides, their values, the rounds

`src/engine/battle.ts`, transliterated from the C remake's battle block (`main.c` BattleTerrainClass,
BattleAddRecord, BattleGather, BattleOrderSide, BattleValues, BattleRounds; reviewed against
PPC 1.0.7 FUN_100ac0cc / FUN_100abd8c / FUN_1002d654 in `$DEC/docs/2026-10-03-review-turnflow-combat.md`
part B, "Verified matching" and B-1, B-2, B-6, B-7, B-8, B-9), with this plan's ruling on the
attackers' tile (Global Constraints: the battle is fought before the advance):

- **Attackers** (FUN_100ac0cc with FUN_10055c64's selected group): the lead record, then every
  other record of the side on the lead's tile carrying the lead's nonzero group tag; at most 8
  units. **Defenders**: every foreign record on the target tile or, when the target is a foreign
  city, on any of its four tiles, collected from the last record down; at most 64 units. A unit
  with strength 0 is left out.
- **Terrain class** (FUN_100abd8c, jump table read from the PEF): the target tile's tower bit
  (map byte 1 & 0x20) → 0; forest 4 → 2; hills 5 / mountains 6 → 3; city 10 / ruin 11 → 0; else 1.
- **Fight order** (gs+0x60C, 29 per row): attackers on their side's row, defenders on the row of
  the target tile's **map owner nibble** (8 for ≥ 8); on water, shore or mountains a side with a
  hero sends its first non-embarked flyer last (+80); a stable insertion sort, lower first.
- **Values** (FUN_100ac0cc): side bonus = leadership (`LEAD[best hero strength + battle items,
  cap 9] + command items`, a Standard counting +1) unless the enemy has special 2, + the best
  stack terrain stat (9 + class) unless the enemy has special 3, + 1 for special 4 unless the
  enemy has special 1 (attacker only), + the defender's site bonus (tower 1, ruin 2, city
  defence; special 4 gives 1 in the open; the attacker's special 1 cancels it; halved toward zero
  for a neutral tile), capped at the scenario maximum (gs+0x112, no fallback), then plus the
  enemy's lowest penalty (stat 14). A unit's value = strength + its side bonus (+ battle items for
  a hero) + its terrain stat (5 + class), capped at 15 from above; an embarked unit is 4 when the
  battle tile is water or shore.
- **Rounds** (FUN_1002d654): an empty side → the attacker wins, no roll. The first live unit of
  each side fights until one dies; each duel step rolls the **defender's** die first, then the
  attacker's (Dice(1,20), Dice(1,24) with Intense Combat); a side fails when its value (at least
  1) is below its die; exactly one failing side takes a hit; combat HP is 1 and a unit dies below
  0 (two hits). The step counter is a 16-bit short: past 10000 the roll is forced (defender 0,
  attacker 100: the attacker takes the hit) and the counter wraps at 32767. In the tutorial a
  human's hero attacking a neutral tile never takes a hit (B-6: no forced death).

**Files:**
- Create: `src/engine/battle.ts`, `tests/unit/battle.test.ts`
- Modify: `src/data/scenario.ts`, `src/data/units.ts`, `tests/util/game.ts`

**Interfaces:**
- Produces (`src/data/scenario.ts`):
  ```ts
  /** gs+0x112 = SCN+0x111..0x112 read as the Mac's big-endian short: the side-bonus cap (5 in every shipped SCN). */
  export function scnMaxBonus(scn: Uint8Array): number;
  /** gs+0x12E = SCN+0x12D..0x12E (big-endian): the tutorial flag (Tutoria only). */
  export function scnTutorial(scn: Uint8Array): boolean;
  ```
- Produces (`src/data/units.ts`): `S.SITE = 5` (per-unit terrain stat 5 + class), `S.STACK = 9`
  (stack terrain stat 9 + class), `S.PENALTY = 14`, `S.SPECIAL = 15` (and the existing `S.ALLY = 13`).
- Produces (`src/engine/battle.ts`):
  ```ts
  export type BattleUnit = { rec: number; slot: number; type: number; str: number; order: number; value: number; hp: number; embarked: boolean };
  export interface Battle {
    attacker: number;            // the attacking side
    at: Point;                   // the target tile (the battle tile)
    city: number;                // the foreign city attacked (its 2x2 defends), -1 none
    anchor: Point;               // the city's first tile, else `at`
    terr: number; cls: number;   // the battle tile's terrain type and class
    tileOwner: number;           // the battle tile's map owner nibble (0x0F neutral)
    firstDef: number;            // the first foreign record in the zone before the battle, -1 none
    defOwner: number;            // its owner, else the city's (0..7, 0x0F)
    att: BattleUnit[]; def: BattleUnit[];
    kills: { side: 0 | 1; type: number }[];   // in order: 0 a defending unit died, 1 an attacking one (female hero 0x1D)
  }
  export const BATTLE_ATT_MAX = 8, BATTLE_DEF_MAX = 64;
  export function heroItemBonus(s: GameState, rec: number): { battle: number; command: number; gold: number; flying: boolean; movement: boolean };
  export function terrainClass(s: GameState, w: World, x: number, y: number): { terr: number; tower: boolean; cls: number };
  export function gatherBattle(s: GameState, w: World, lead: number, to: Point): Battle;
  export function battleValues(s: GameState, w: World, b: Battle): void;
  export function battleRounds(s: GameState, w: World, b: Battle): boolean;   // true: the attacker won
  ```
- Produces (`tests/util/game.ts`): `MYRE = { x: 87, y: 14 }`, `cityNamed(s, name): number`,
  `heroAt(x, y, mp = 15, seed = TEST_SEED): { w; s; hero }` (turn 1, the hero alone at (x,y)
  with `mp`, group tag 0; the state is a clone the test may edit further),
  `addRecord(s, w, owner, x, y, types: number[], strength?: number[]): number` (a new record built
  from `newArmy()` with the types' unit-table strengths unless given; returns its index).

- [ ] **Step 1: Write the failing tests**

`tests/util/game.ts` additions:
```ts
import { newArmy } from '../../src/engine/armies';
import { HERO } from '../../src/data/units';

export const MYRE = { x: 87, y: 14 };
export const cityNamed = (s: GameState, name: string): number => s.cities.findIndex(c => c.name === name);
/** Turn 1 with the Sirians' hero alone at (x, y) with `mp` moves (a clone the test may edit). */
export function heroAt(x: number, y: number, mp = 15, seed = TEST_SEED): { w: World; s: GameState; hero: number } {
  const { w, s } = turn1(seed);
  const t = structuredClone(s);
  const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === HERO);
  Object.assign(t.armies[hero]!, { x, y, mp, group: 0 });
  return { w, s: t, hero };
}
/** A new record of `owner` on (x, y) with `types` (strengths from the unit table unless given). */
export function addRecord(s: GameState, w: World, owner: number, x: number, y: number, types: number[], strength?: number[]): number {
  const a = newArmy();
  Object.assign(a, { x, y, owner, originOwner: owner, sprite: types[0]! });
  types.forEach((t, k) => {
    a.types[k] = t;
    a.strength[k] = strength?.[k] ?? (w.units[t]!.stats[0]! & 0xff);
    a.baseMove[k] = w.units[t]!.stats[3]! & 0xff;
  });
  a.mp = a.baseMove[0]!;
  s.armies.push(a);
  return s.armies.length - 1;
}
```

`tests/unit/battle.test.ts`:
```ts
import { describe, expect, test } from 'vitest';
import { MYRE, addRecord, cityNamed, heroAt } from '../util/game';
import { testAssets } from '../util/harness';
import { loadWorld } from '../../src/data/world';
import { scnMaxBonus, scnTutorial } from '../../src/data/scenario';
import { battleRounds, battleValues, gatherBattle, heroItemBonus, terrainClass, type Battle } from '../../src/engine/battle';
import { dice } from '../../src/engine/rng';
import { HERO } from '../../src/data/units';
import type { GameState } from '../../src/engine/state';

const SCOUTS = 11, LIGHT_INF = 2, GIANTS = 0, PEGASI = 8, CATAPULTS = 10, ELEPHANTS = 18;
const nib = (s: GameState, x: number, y: number, owner: number) => { const o = y * 112 + x; s.tileFlags[o] = (s.tileFlags[o]! & 0xf0) | owner; };
/** The Sirians' hero next to Myre (88,16), attacking its tile (88,15) — the original's turn-3 battle. */
const myre = () => { const r = heroAt(88, 16, 10); return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') }; };

describe('scenario values', () => {
  test('the side-bonus cap is 5 in every scenario; only Tutoria is a tutorial', () => {
    const a = testAssets();
    for (const sc of a.scenarios) {
      const w = loadWorld(a, sc.file);
      expect(scnMaxBonus(w.scenario.scn)).toBe(5);
      expect(scnTutorial(w.scenario.scn)).toBe(sc.name === 'Tutoria');
    }
  });
});

describe('Myre, turn 3 (fight_turn3/battle shots): the hero against the neutral Scouts', () => {
  test('gather: the hero alone against Myre\'s one Scout; the city defends, the tile is neutral', () => {
    const { w, s, hero, to, ci } = myre();
    const b = gatherBattle(s, w, hero, to);
    expect(b.att.map(u => [u.rec, u.type, u.str])).toEqual([[hero, HERO, 5]]);
    expect(b.def.map(u => [u.type, u.str])).toEqual([[SCOUTS, 1]]);
    expect([b.city, b.anchor, b.terr, b.cls, b.tileOwner, b.defOwner]).toEqual([ci, MYRE, 10, 0, 0x0f, 0x0f]);
    expect(s.armies[b.firstDef]!.types[0]).toBe(SCOUTS);
  });
  test('values: hero 5 + leadership LEAD[5] 1 + his Standard 1 = 7; Scouts 1 + Myre defence 1 halved to 0 = 1', () => {
    const { w, s, hero, to } = myre();
    expect(heroItemBonus(s, hero)).toMatchObject({ battle: 0, command: 1 });
    const b = gatherBattle(s, w, hero, to);
    battleValues(s, w, b);
    expect([b.att[0]!.value, b.def[0]!.value]).toEqual([7, 1]);
  });
});

describe('values (FUN_100ac0cc)', () => {
  test('a side\'s city: defence 2 in full; the attacker\'s Catapults (special 1) cancel it', () => {
    const { w, s, hero, to, ci } = myre();
    s.cities[ci]!.owner = 1; s.cities[ci]!.defence = 2;
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) nib(s, MYRE.x + dx!, MYRE.y + dy!, 1);
    s.armies.forEach(a => { if (a.types[0] === SCOUTS && a.x === MYRE.x && a.y === MYRE.y) a.owner = 1; });
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(3);                                 // Scouts 1 + site 2
    const cat = addRecord(s, w, 0, 88, 16, [CATAPULTS]);
    s.armies[hero]!.group = 1; s.armies[cat]!.group = 1;
    b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att.map(u => u.type).sort()).toEqual([CATAPULTS, HERO].sort());
    expect(b.def[0]!.value).toBe(1);                                 // site cancelled
  });
  test('the attacker\'s Elephants (penalty -1) lower the defender\'s bonus after the cap', () => {
    const { w, s, hero, to, ci } = myre();
    s.cities[ci]!.owner = 1; s.cities[ci]!.defence = 2;
    nib(s, to.x, to.y, 1);
    s.armies.forEach(a => { if (a.types[0] === SCOUTS && a.x === MYRE.x && a.y === MYRE.y) a.owner = 1; });
    const el = addRecord(s, w, 0, 88, 16, [ELEPHANTS]);
    s.armies[hero]!.group = 2; s.armies[el]!.group = 2;
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(1 + 2 - 1);
  });
  test('leadership and command items are capped at the scenario maximum (5)', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.strength[0] = 9;                                 // LEAD[9] = 3, + Standard 1 = 4
    s.items.push({ name: 'Horn of Ages', type: 2, value: 2, status: 3, carrier: hero, x: -1, y: -1 });
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(Math.min(15, 9 + 5));              // 3 + 1 + 2 = 6 capped at 5
  });
  test('a tower in the open: class 0 and site 1 for the defender', () => {
    const { w, s, hero } = heroAt(89, 11, 10);
    const tgt = { x: 90, y: 11 };
    addRecord(s, w, 1, tgt.x, tgt.y, [LIGHT_INF]);
    nib(s, tgt.x, tgt.y, 1);
    s.tileFlags[tgt.y * 112 + tgt.x]! |= 0x20;
    expect(terrainClass(s, w, tgt.x, tgt.y).cls).toBe(0);
    const b = gatherBattle(s, w, hero, tgt); battleValues(s, w, b);
    expect(b.def[0]!.value).toBe(2 + 1);
  });
  test('fight order: defenders on the tile owner\'s row, lower first, stable', () => {
    const { w, s, hero, to } = myre();
    addRecord(s, w, 0x0f, MYRE.x, MYRE.y, [GIANTS]);
    addRecord(s, w, 0x0f, MYRE.x + 1, MYRE.y, [LIGHT_INF]);
    const b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.def.map(u => u.type)).toEqual([SCOUTS, LIGHT_INF, GIANTS]);   // row 8: 0, 1, 8
  });
  test('a side with a hero sends its first flyer last on water, shore or mountains only', () => {
    const { w, s, hero, to } = myre();
    const peg = addRecord(s, w, 0, 88, 16, [PEGASI]);
    s.armies[hero]!.group = 3; s.armies[peg]!.group = 3;
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att.map(u => u.type)).toEqual([PEGASI, HERO]);          // 16 before 27 in a city
    b = gatherBattle(s, w, hero, to); b.terr = 3; battleValues(s, w, b);
    expect(b.att.map(u => u.type)).toEqual([HERO, PEGASI]);          // 16 + 80 on shore
  });
  test('embarked units fight at 4 only on a water or shore battle tile', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.status |= 0x10;
    let b = gatherBattle(s, w, hero, to); battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(7);                                 // a city: full value
    b = gatherBattle(s, w, hero, to); b.terr = 2; battleValues(s, w, b);
    expect(b.att[0]!.value).toBe(4);
  });
});

describe('rounds (FUN_1002d654)', () => {
  const duel = (av: number, dv: number): { s: GameState; w: ReturnType<typeof myre>['w']; b: Battle } => {
    const { w, s, hero, to } = myre();
    const b = gatherBattle(s, w, hero, to);
    b.att[0]!.value = av; b.def[0]!.value = dv;
    return { s, w, b };
  };
  test('the defender\'s die comes first; a unit dies at its second hit; the kill is recorded', () => {
    const { s, w, b } = duel(7, 1);
    const r = { rng: s.rng, rngCalls: 0 }, hits = { a: 0, d: 0 };
    while (hits.a < 2 && hits.d < 2) {
      const rd = dice(r, 1, 20, 0), ra = dice(r, 1, 20, 0);
      const df = 1 < rd, af = 7 < ra;
      if (df !== af) { if (df) hits.d++; else hits.a++; }
    }
    const calls = s.rngCalls;
    const won = battleRounds(s, w, b);
    expect(won).toBe(hits.d === 2);
    expect(s.rngCalls - calls).toBe(r.rngCalls);
    expect(b.kills).toEqual([{ side: won ? 0 : 1, type: won ? 11 : HERO }]);
  });
  test('an empty side: the attacker wins with no roll', () => {
    const { s, w, b } = duel(7, 1);
    b.def = [];
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(true);
    expect(s.rngCalls).toBe(calls);
  });
  test('past 10000 steps the roll is forced on the attacker: 10003 steps, 20006 Random() calls', () => {
    const { s, w, b } = duel(20, 20);                                 // neither ever fails a d20
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(false);
    expect(s.rngCalls - calls).toBe(20006);
  });
  test('Intense Combat rolls a d24', () => {
    const { s, w, b } = duel(20, 20);
    s.options.intenseCombat = true;
    const r = { rng: s.rng, rngCalls: 0 };
    let steps = 0, hitsA = 0, hitsD = 0;
    while (hitsA < 2 && hitsD < 2) {
      const rd = dice(r, 1, 24, 0), ra = dice(r, 1, 24, 0);
      const df = 20 < rd, af = 20 < ra;
      if (steps > 10000) { hitsA++; } else if (df !== af) { if (df) hitsD++; else hitsA++; }
      steps++;
    }
    const calls = s.rngCalls;
    expect(battleRounds(s, w, b)).toBe(hitsD === 2);
    expect(s.rngCalls - calls).toBe(r.rngCalls);
  });
});
```
The tutorial rule has no Erythea test (the flag is Tutoria's); it is covered by reading the code
against FUN_1002d654 in review. (`heroItemBonus` sees the Standard because `turn1` hires the hero
on turn 1: main.c GiveStartingStandard.)

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run tests/unit/battle.test.ts`
Expected: FAIL (`Cannot find module '../../src/engine/battle'`).

- [ ] **Step 3: Implement**

`src/data/scenario.ts`:
```ts
/** gs+0x112 (= SCN+0x111, the 1-byte SCN/gs shift) as the Mac reads it, a big-endian short: the
 *  scenario's side-bonus cap, 5 in every shipped scenario (PPC_0004.c:12788/12801; no fallback). */
export function scnMaxBonus(scn: Uint8Array): number { return (scn[0x111]! << 8) | scn[0x112]!; }
/** gs+0x12E (= SCN+0x12D), big-endian: the tutorial flag (FUN_1002d654's spared hero). */
export function scnTutorial(scn: Uint8Array): boolean { return ((scn[0x12d]! << 8) | scn[0x12e]!) !== 0; }
```
`src/data/units.ts`: `S = { STRENGTH: 0, TURNS: 1, COST: 2, MOVE: 3, PRICE: 4, SITE: 5, STACK: 9,
ALLY: 13, PENALTY: 14, SPECIAL: 15, FLY: 16, FOREST: 17, HILLS: 18, NAVAL: 19 }` with a comment:
"SITE + class (0 site, 1 open, 2 forest, 3 hills): the unit's own terrain bonus; STACK + class:
the side's terrain bonus (the best one); PENALTY: the enemy side's bonus (the lowest); SPECIAL 1
cancels the enemy's site bonus and its special 4, 2 the enemy's leadership, 3 the enemy's stack
terrain bonus, 4 +1 in the open (FUN_100ac0cc)".

`src/engine/battle.ts`:
```ts
// The battle (PPC 1.0.7 FUN_100ac0cc both sides and their values, FUN_100abd8c terrain class,
// FUN_1002d654 the rounds; Task 5 adds FUN_1002e7d4 the aftermath and FUN_1002f194 the medal),
// transliterated from the C remake's battle block (main.c BattleTerrainClass .. BattleRounds,
// reviewed against PPC 1.0.7: $DEC/docs/2026-10-03-review-turnflow-combat.md part B). The
// attackers stand on their own tile: the original fights before the advance (FUN_1002d3ac).
import type { World } from '../data/world';
import { HERO, S } from '../data/units';
import { MAP_W, T, scnMaxBonus, scnTutorial } from '../data/scenario';
import type { GameState, Point } from './state';
import { EMPTY, NEUTRAL, cityAt } from './armies';
import { dice } from './rng';
import { terrainAt } from './terrain';
import { ITEM_ST_CARRIED } from './heroes';
import { ARMY_EMBARKED_BIT, unitFlies, unitNaval } from './move';

export type BattleUnit = { rec: number; slot: number; type: number; str: number; order: number; value: number; hp: number; embarked: boolean };
export interface Battle {
  attacker: number; at: Point; city: number; anchor: Point; terr: number; cls: number; tileOwner: number;
  firstDef: number; defOwner: number; att: BattleUnit[]; def: BattleUnit[]; kills: { side: 0 | 1; type: number }[];
}
export const BATTLE_ATT_MAX = 8, BATTLE_DEF_MAX = 64;
/** The leadership table at data+0xb198 (TOC-0x1270), by the best hero's strength. */
const LEAD = [0, 0, 0, 0, 1, 1, 1, 2, 2, 3];
const FEMALE_HERO = 0x1d;

/** A unit-table stat as the signed little-endian short (main.c UnitStatLE). */
const stat = (w: World, t: number, k: number): number => w.units[t]?.stats[k] ?? 0;

/** main.c GetHeroItemBonus: the items record `rec` carries (gs+0xD12 records with status 3):
 *  type 1 battle, 2 command, 7 gold, 5 flying, 6 movement, 8 (a Standard) +1 command. */
export function heroItemBonus(s: GameState, rec: number): { battle: number; command: number; gold: number; flying: boolean; movement: boolean } {
  const out = { battle: 0, command: 0, gold: 0, flying: false, movement: false };
  for (const it of s.items) {
    if (it.status !== ITEM_ST_CARRIED || it.carrier !== rec) continue;
    switch (it.type) {
      case 1: out.battle += it.value; break;
      case 2: out.command += it.value; break;
      case 7: out.gold += it.value; break;
      case 5: out.flying = true; break;
      case 6: out.movement = true; break;
      case 8: out.command += 1; break;          // 68k FUN_000027de: a flat +1 command
    }
  }
  return out;
}

/** FUN_100abd8c (68k FUN_00001592): the tower bit (map byte 1 & 0x20) -> 0; forest -> 2; hills,
 *  mountains -> 3; city, ruin -> 0; anything else -> 1. */
export function terrainClass(s: GameState, w: World, x: number, y: number): { terr: number; tower: boolean; cls: number } {
  const terr = terrainAt(s, w, x, y), tower = (s.tileFlags[y * MAP_W + x]! & 0x20) !== 0;
  if (tower) return { terr, tower, cls: 0 };
  switch (terr) {
    case T.FOREST: return { terr, tower, cls: 2 };
    case T.HILLS: case T.MOUNTAINS: return { terr, tower, cls: 3 };
    case T.CITY: case T.RUIN: return { terr, tower, cls: 0 };
    default: return { terr, tower, cls: 1 };
  }
}

/** main.c BattleAddRecord: the units of record `rec` with strength > 0; a unit is embarked when its
 *  record carries the status bit 0x1000 (+0x2C 0x10) and it is not a ship. */
function addRecordUnits(s: GameState, w: World, side: BattleUnit[], max: number, rec: number): void {
  const a = s.armies[rec]!;
  for (let k = 0; k < 4 && side.length < max; k++) {
    const t = a.types[k]!;
    if (t === EMPTY || a.strength[k] === 0) continue;
    side.push({ rec, slot: k, type: t, str: a.strength[k]!, order: 0, value: 0, hp: 1,
      embarked: (a.status & ARMY_EMBARKED_BIT) !== 0 && !unitNaval(w, t) });
  }
}

/** FUN_100ac0cc's sides (main.c BattleGather): the lead's group on its own tile against every
 *  foreign record on the target, or in the whole foreign city whose 2x2 holds the target. */
export function gatherBattle(s: GameState, w: World, lead: number, to: Point): Battle {
  const L = s.armies[lead]!, me = L.owner;
  const ci = cityAt(s, to.x, to.y);
  const city = ci >= 0 && s.cities[ci]!.owner !== me ? ci : -1;
  const anchor = city >= 0 ? { x: s.cities[city]!.x, y: s.cities[city]!.y } : { x: to.x, y: to.y };
  const tc = terrainClass(s, w, to.x, to.y);
  const b: Battle = {
    attacker: me, at: { x: to.x, y: to.y }, city, anchor, terr: tc.terr, cls: tc.cls,
    tileOwner: s.tileFlags[to.y * MAP_W + to.x]! & 0x0f, firstDef: -1, defOwner: NEUTRAL, att: [], def: [], kills: [],
  };
  const n = Math.min(s.armies.length, 100);
  const inZone = (x: number, y: number) => (x === to.x && y === to.y) ||
    (city >= 0 && x >= anchor.x && x <= anchor.x + 1 && y >= anchor.y && y <= anchor.y + 1);
  addRecordUnits(s, w, b.att, BATTLE_ATT_MAX, lead);
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (i === lead || a.owner !== me || a.x !== L.x || a.y !== L.y) continue;
    if (L.group === 0 || a.group !== L.group) continue;   // FUN_10055c64: the selected group only
    addRecordUnits(s, w, b.att, BATTLE_ATT_MAX, i);
  }
  for (let i = n - 1; i >= 0; i--) {                       // the original walks the table from the end
    const a = s.armies[i]!;
    if (a.owner !== me && inZone(a.x, a.y)) addRecordUnits(s, w, b.def, BATTLE_DEF_MAX, i);
  }
  for (let i = 0; i < n; i++) {
    const a = s.armies[i]!;
    if (a.owner === me || a.types[0] === EMPTY || !inZone(a.x, a.y)) continue;
    b.firstDef = i;
    break;
  }
  if (b.firstDef >= 0) b.defOwner = s.armies[b.firstDef]!.owner;
  else if (city >= 0) { const o = s.cities[city]!.owner; b.defOwner = o >= 0 && o < 8 ? o : NEUTRAL; }
  return b;
}

/** main.c BattleOrderSide: fight order from gs+0x60C row `table`; on water, shore or mountains a
 *  side with a hero sends its first non-embarked flyer last (+80); a stable sort, lower first. */
function orderSide(s: GameState, w: World, side: BattleUnit[], table: number, waterish: boolean): void {
  let hero = false;
  for (const u of side) {
    u.order = u.type < 29 ? s.fightOrder[table * 29 + u.type] ?? 0 : 0;
    if (u.type === HERO) hero = true;
  }
  if (waterish && hero) {
    const f = side.find(u => !u.embarked && unitFlies(w, u.type));
    if (f) f.order += 80;
  }
  for (let i = 1; i < side.length; i++)
    for (let j = i; j > 0 && side[j]!.order < side[j - 1]!.order; j--) {
      const t = side[j]!; side[j] = side[j - 1]!; side[j - 1] = t;
    }
}

type SideSum = { heroStr: number; cmd: number; stack: number; pen: number; sp: boolean[] };
function sideSum(s: GameState, w: World, side: BattleUnit[], cls: number): SideSum {
  const r: SideSum = { heroStr: 0, cmd: 0, stack: 0, pen: 0, sp: [false, false, false, false, false] };
  for (const u of side) {
    const sp = stat(w, u.type, S.SPECIAL), st = stat(w, u.type, S.STACK + cls), pen = stat(w, u.type, S.PENALTY);
    if (u.type === HERO) {
      const ib = heroItemBonus(s, u.rec);
      const hs = Math.min(9, u.str + ib.battle);
      if (hs > r.heroStr) r.heroStr = hs;
      r.cmd += ib.command;
    }
    if (sp >= 1 && sp <= 4) r.sp[sp] = true;
    if (pen !== 0 && pen < r.pen) r.pen = pen;
    if (st !== 0 && st > r.stack) r.stack = st;
  }
  return r;
}

/** FUN_100ac0cc (main.c BattleValues): the fight order of both sides and every unit's value. */
export function battleValues(s: GameState, w: World, b: Battle): void {
  const attTable = b.attacker >= 0 && b.attacker < 8 ? b.attacker : 8;
  const defTable = b.tileOwner < 8 ? b.tileOwner : 8;
  const waterish = b.terr === T.WATER || b.terr === T.SHORE || b.terr === T.MOUNTAINS;
  orderSide(s, w, b.att, attTable, waterish);
  orderSide(s, w, b.def, defTable, waterish);
  const A = sideSum(s, w, b.att, b.cls), D = sideSum(s, w, b.def, b.cls);
  const attLead = LEAD[A.heroStr]! + A.cmd, defLead = LEAD[D.heroStr]! + D.cmd;
  let site = 0;
  if (!A.sp[1] && (b.cls === 0 || D.sp[4])) {
    const t = b.city >= 0 ? b.anchor : b.at;
    const tower = (s.tileFlags[t.y * MAP_W + t.x]! & 0x20) !== 0;
    site = D.sp[4] ? 1 : 0;
    if (tower) site = 1;
    else if (b.terr === T.RUIN) site = 2;
    else if (b.terr === T.CITY) {
      const ci = b.city >= 0 ? b.city : cityAt(s, b.at.x, b.at.y);
      site = ci >= 0 ? s.cities[ci]!.defence : 0;
    }
    if (b.tileOwner === NEUTRAL) site >>= 1;
  }
  const max = scnMaxBonus(w.scenario.scn);
  let attBonus = (D.sp[2] ? 0 : attLead) + (D.sp[3] ? 0 : A.stack) + (A.sp[4] && !D.sp[1] ? 1 : 0);
  if (attBonus > max) attBonus = max;
  attBonus += D.pen;
  let defBonus = (A.sp[2] ? 0 : defLead) + (A.sp[3] ? 0 : D.stack) + site;
  if (defBonus > max) defBonus = max;
  defBonus += A.pen;
  const water = b.terr === T.WATER || b.terr === T.SHORE;
  const value = (u: BattleUnit, bonus: number) => {
    if (u.embarked && water) { u.value = 4; return; }      // PPC_0004.c:12838-12890
    let v = u.str + bonus + stat(w, u.type, S.SITE + b.cls);
    if (u.type === HERO) v += heroItemBonus(s, u.rec).battle;
    u.value = Math.min(v, 15);
  };
  for (const u of b.att) value(u, attBonus);
  for (const u of b.def) value(u, defBonus);
}

/** The type a dead unit is shown as: a female hero is sprite 0x1D. */
function shownType(s: GameState, u: BattleUnit): number {
  return u.type === HERO && s.armies[u.rec]?.sprite === FEMALE_HERO ? FEMALE_HERO : u.type;
}

/** FUN_1002d654 (main.c BattleRounds): true when the attacker won. Kills go to b.kills in order. */
export function battleRounds(s: GameState, w: World, b: Battle): boolean {
  if (b.att.length === 0 || b.def.length === 0) return true;          // PPC_0001.c:22785-22788
  const N = s.options.intenseCombat ? 24 : 20;
  const spare = scnTutorial(w.scenario.scn) && b.tileOwner === NEUTRAL &&
    b.attacker >= 0 && b.attacker < 8 && s.players[b.attacker]!.human;
  let ai = 0, di = 0;
  for (;;) {
    const a = b.att[ai]!, d = b.def[di]!;
    const av = Math.max(1, a.value), dv = Math.max(1, d.value);
    let cnt = 0, died = false;
    while (!died) {
      let rd = dice(s, 1, N, 0), ra = dice(s, 1, N, 0);   // the defender's die first (B-2)
      if (cnt > 10000) { rd = 0; ra = 100; }             // the emergency: the attacker takes the hit
      const defFail = dv < rd, attFail = av < ra;
      if (defFail !== attFail) {
        if (defFail) {
          if (--d.hp < 0) { b.kills.push({ side: 0, type: shownType(s, d) }); di++; died = true; }
        } else if (!(spare && a.type === HERO)) {
          if (--a.hp < 0) { b.kills.push({ side: 1, type: shownType(s, a) }); ai++; died = true; }
        }
      }
      cnt = cnt === 32767 ? -32768 : cnt + 1;            // the original's 16-bit counter (B-6)
    }
    if (di >= b.def.length || ai >= b.att.length) return di >= b.def.length;
  }
}
```

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/battle.test.ts && npm test`
Expected: all pass.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "Battle core: both sides (the lead's group tag, the whole city), terrain class, fight order, every value modifier, the rounds with the defender's die first"
```

---

### Task 5: The attack, the aftermath, the medal, the treaty

The battle core (Task 4) gathers, values and rolls, and changes nothing. This task is the command.
`move` and `step` onto an adjacent foreign city or army call `directAttack`
(main.c DirectAttackStep, PPC FUN_1002da54). Today that emits `attackDeferred` and returns. It
now fights.

The order is the original's, which is not the remake's. main.c `PathAttack` moves the stack onto
the target and then calls `CheckAndResolveCombat`. Do not copy that. Review Focus 1(a): the
attackers fight standing on their own tile, and only a win advances them (FUN_1002d3ac). The
target's map-owner nibble is already what `gatherBattle` uses for the defenders' fight order and
the neutral halving. PPC FUN_1002d93c calling FUN_1002d3ac first does not override that ruling.

Everything below happens inside `apply`, before the events return. The MP cost and the capture
gold are part of that. The shots that still show "10" are the display freeze (Review Focus 6,
Task 10), not a second command. The UI ignores a `battle` event until Task 10
(`playMoveEvents`'s default).

**Files:** `src/engine/state.ts`, `src/engine/init.ts`, `src/engine/commands.ts`,
`src/engine/battle.ts`, `src/engine/attack.ts` (new), `src/engine/move.ts`, `src/engine/turn.ts`,
`tests/unit/attack.test.ts` (new), `tests/unit/move.test.ts`

- [ ] **Step 1: Write the failing test**

`tests/util/game.ts` already has `heroAt`, `addRecord`, `cityNamed`, `MYRE`. The turn-3 fight is
measured: `battleRounds` on that fixture costs 10 dice and the hero wins, killing the Scout
(type 11). Myre's slots are Scouts then Light Infantry (prices 10 and 50). Diplomacy is off and
razing is `always` in the default setup, so there is no treaty question and Raze is offered.

```ts
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { MYRE, cityNamed, heroAt } from '../util/game';

const myre = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 }, ci: cityNamed(r.s, 'Myre') };
};

describe('attack (FUN_1002da54)', () => {
  test('Myre: fought where the hero stands, then he advances and pays 2; no gold, no medal', () => {
    const { w, s, hero, to, ci } = myre();
    const calls = s.rngCalls, gold = s.players[0]!.gold;
    const r = apply(s, { type: 'move', armies: [hero], to }, w);
    const h = r.state.armies.find(a => a.types[0] === 0x1c)!;
    expect(s.armies[hero]!.x).toBe(88);                 // the input is not mutated
    expect([h.x, h.y, h.mp]).toEqual([88, 15, 8]);      // cost max(2, city 1) = 2, paid on the advance
    expect(r.state.armies.some(a => a.types.includes(11) && a.x === 88 && a.y === 15)).toBe(false);
    expect(r.state.cities[ci]!.owner).toBe(0);
    expect(r.state.cities[ci]!.attackedBy & 1).toBe(1);
    expect(r.state.cities[ci]!.production).toBe(-1);
    expect(r.state.players[0]!.gold).toBe(gold);        // a neutral pays nothing
    expect(r.state.decision).toMatchObject({
      kind: 'victory', city: ci, def: 0, enabled: [true, true, true, true],
    });
    expect(r.state.rngCalls - calls).toBe(12);          // 10 round dice, no fled roll, no medal, two Victory lines
    expect(r.events.some(e => e.type === 'battle')).toBe(true);
    expect(r.events.some(e => e.type === 'attackDeferred')).toBe(false);
  });

  test('no MP left: nothing, and no beep', () => {
    const { w, s, hero, to } = myre();
    s.armies[hero]!.mp = 0;
    const calls = s.rngCalls;
    const r = apply(s, { type: 'step', armies: [hero], dir: 0 }, w);   // north, onto Myre
    expect(r.state.armies[hero]!.mp).toBe(0);
    expect(r.state.rngCalls).toBe(calls);
    expect(r.events).toEqual([]);
  });

  test('a mountain with no road: the chord beep, and nobody moves', () => {
    const { w, s, hero } = myre();
    const a = s.armies[hero]!;
    // a foreign army on the cost-0 tile east of him, and no road there
    const x = a.x + 1, y = a.y;
    s.tiles[y * 112 + x] = 6;
    addRecord(s, w, 1, x, y, [2]);
    const r = apply(s, { type: 'step', armies: [hero], dir: 2 }, w);   // east
    expect(r.events).toEqual([{ type: 'moveRefused', reason: 'noPath' }]);
    expect([r.state.armies[hero]!.x, r.state.armies[hero]!.y]).toEqual([a.x, a.y]);
  });
});
```

`tests/unit/move.test.ts` "a move next to Myre onto it is the attack" places the hero at (87, 13)
and moves onto (87, 14). That expectation is `attackDeferred` and "nothing moves". Replace it:
the same command now fights. The hero ends on (87, 14), MP 8, and the events start with `battle`.
Do not leave `attackDeferred`. The path test above it stays `stoppedShort`: a path never attacks.

Add two more tests once the code is up, in the same file, and make them fail first by writing
them before the branches exist:

- Peace, diplomacy on, the target a side: `decision` is `{ kind: 'treaty' }`, no dice, the hero
  has not moved. `answerTreaty` `{ yes: false }` clears it and still does not roll.
  `{ yes: true }` rolls the Peace notoriety (`dice(1,100,0) + 100`), sets both diplomacy bytes
  to War in bits 0-1 and 2-3, then fights. Hostile rolls `dice(1,15,0) + 10`, and only when the
  city index is > 0. City 0 at Hostile does not ask. A neutral never asks.
- A win against a side that owns two cities moves gold
  `(gold / cities) / 2` to the winner (cap 30000) and `2 * loot` off the loser (floor 0). One
  city uses the whole gold, then `/ 2`. Count the loser's cities before the owner changes.

Run: `npx vitest run tests/unit/attack.test.ts`
Expected: FAIL (`answerTreaty` unknown, or the hero never advances).

- [ ] **Step 2: `City.origin`, the commands, the events**

`City.origin: number` is the original's city+0x0A. `newCity` sets it to `0x0F`. No other builder
of a `City` exists.

```ts
// commands.ts
| { type: 'answerTreaty'; yes: boolean }
| { type: 'answerVictory'; choice: number }          // Task 6 registers it; the union is added here

export type Line = { dat: number; name?: string; n?: number };
export type MedalAward = {
  type: number; medals: number; oldStr: number; newStr: number; moveUp: boolean;
  lines: [number, number, number, number, number, number];   // the six DAT indices, already rolled
};

// GameEvent, added; attackDeferred is deleted
| { type: 'battle'; at: Point; city: number; won: boolean; defSide: number; attSide: number;
    defSprites: number[]; attSprites: number[]; kills: { side: 0 | 1; type: number }[];
    lines: [Line | null, Line | null]; loot: number }
| { type: 'treaty' }                                  // the question is state.decision
| { type: 'medal'; award: MedalAward }
```

`side` on a kill is the battle core's: 0 the defender died, 1 the attacker died. Sprites are
display order: the dead first, in the order they fell, then the survivors in fight order. A
female hero's sprite is 0x1D (`shownType`, export it from `battle.ts`). `defSide` is 8 for a
neutral. `lines[i] === null` is a blank line.

Import `'./attack'` from `commands.ts` next to the other handler modules.

`endTurn` also throws when `s.decision` is set (`'endTurn: a choice waits'`), beside the
`pending` check.

- [ ] **Step 3: The aftermath and the medal (`battle.ts`)**

`applyBattle(s, w, b, movers: number[]): number[]` is FUN_1002e7d4's unit half. It returns the
mover indices after records are removed.

```ts
export function applyBattle(s: GameState, w: World, b: Battle, movers: number[]): number[] {
  for (let i = 0; i < b.att.length && i < 8; i++) s.lastAttTypes[i] = b.att[i]!.type;   // the tail stays
  const cityBattle = b.city >= 0 || b.terr === 10;
  const touched = new Set<number>();
  for (let i = 0; i < b.att.length + b.def.length; i++) {
    const u = i < b.att.length ? b.att[i]! : b.def[i - b.att.length]!;
    touched.add(u.rec);
    const a = s.armies[u.rec];
    if (!a) continue;
    if (u.hp < 0) {
      if (u.type === HERO) heroFell(s, w, u.rec, b.at.x, b.at.y);   // items at the BATTLE tile
      clearSlot(a, u.slot);
    } else if (u.type === HERO) {
      const di = i - b.att.length;
      if (i < b.att.length) addHeroXp(a, u.slot, cityBattle ? 2 : 1);
      else if (di < 8 && s.lastAttTypes[di] === HERO) addHeroXp(a, u.slot, 1);   // the index bug
    }
  }
  for (const rec of touched) compact(s, b, rec);          // live slots slide down; medals follow
  const gone = [...touched].filter(i => s.armies[i] && s.armies[i]!.types.every(t => t === EMPTY));
  gone.sort((a, c) => c - a);                             // highest index first
  for (const i of gone) {
    // a.items is already 0, so removeArmy does not drop the same items again on the old tile
    removeArmy(s, w, i);
    movers = movers.filter(m => m !== i).map(m => m > i ? m - 1 : m);
  }
  return movers;
}
```

`heroFell`: the history line is milestone 5, and the name slots (gs+0x544) and the hero instance
(gs+0x1422) are not modelled. Drop each carried item at `(x, y)`: terrain 2 sinks it
(`ITEM_ST_NONE`, x = y = -1), anything else leaves it on the ground (`ITEM_ST_GROUND`). Then set
the record's `items` to `[0, 0, 0, 0]`. `addHeroXp` adds `n`, caps at 60, and does nothing for a
slot that is no longer a hero (FUN_1003357c). No level-up.

`awardMedal(s, w, b, human: boolean): MedalAward | null` is FUN_1002f194. Call it only after a
win, before the Victory lines.

- Candidates are the surviving attackers (`hp >= 0`) that are not heroes and whose stat 13
  (`S.ALLY`, the signed short) is 0. Fight order.
- If any surviving attacker has `embarked`, return null and roll nothing.
- Worthy is `(nAtt >= 2 && nDef >= 2)` at the start of the battle, or (`turn < 20` and
  `nDef > 0` and `def[0].value > 3`). Not worthy, or no candidate: return null, roll nothing.
  The turn-3 Myre fight is 1 against 1 and the Scout's value is 1, so it rolls nothing.
- Otherwise roll `dice(s, 1, 100, 0)` even when the attack had no hero. Threshold is
  `max(12, 40 - 5 * count)` of the side's own non-hero, flag-4-clear units that already have a
  medal. `if (roll >= thr || !hadHero) return null`. The hero test is any attacker that entered
  as type 0x1C, including one who fell (Review Focus 13), and the `||` must short-circuit so a
  failing d100 does not look at it.
- Then `dice(s, 1, n, -1)`. Under 4 medals: +1 medal. Strength `> 14` gives +1 `baseMove` and
  the strength stays; otherwise strength +1, and a result above 9 is cut to 9 (so 10..14 become
  9). `recalcArmyStrength`. At 4 medals already: return null after the pick roll, no window dice.
- A human then rolls the two window lines, `773 + dice(s, 1, 7, -1)` and
  `781 + dice(s, 1, 4, -1)`. The other four indices are fixed: 780 (the type name),
  `785 + medals - 1`, 789, 791 (old strength, new strength). 790 is not used. The window itself
  is Task 9; this function only returns the award. A computer would return the same award with
  `lines` unrolled, but no computer attacks, so do not add that branch.

- [ ] **Step 4: `attack.ts`**

Export `moveStackTo`, `roadAt`, `armyHasFlightItem` and `moversMinMP` from `move.ts`. `attack.ts`
imports them; `move.ts` imports `directAttack` from `attack.ts`. Neither module may call the
other at load. `directAttack` replaces the body in `move.ts` (the `move` and `step` handlers
keep calling it).

```ts
export function directAttack(s: GameState, w: World, movers: number[], to: Point, ev: GameEvent[]): void {
  const m = pathBuildStack(s, w, movers);
  if (m.movers.length === 0) return;
  const type = terrainAt(s, w, to.x, to.y);
  if (m.mode !== PMODE_FLYING && TERRAIN_COST[type]! < 1 && !roadAt(w, to.x, to.y)) {
    ev.push({ type: 'moveRefused', reason: 'noPath' });     // FUN_10093928, a non-flying stack, no road
    return;
  }
  const owner = tileOwner(s, to);                           // the army on the tile, else the city, else 15
  const ci = cityIndexAt(s, to);
  if (s.options.diplomacy && owner !== 15 && owner !== m.owner && m.owner >= 0 && m.owner < 8) {
    const st = s.diplomacy[m.owner * 8 + owner]! & 3;
    if (st === 0 || (ci > 0 && st === 1)) {                 // Peace, or Hostile on a city other than city 0
      s.decision = { kind: 'treaty', armies: [...m.movers], to: { ...to }, owner };
      ev.push({ type: 'treaty' });
      return;                                               // Yes attacks again; no dice yet
    }
  }
  if (moversMinMP(s, m) <= 0) return;                       // no beep
  if (owner === m.owner) return;
  if (type !== 10 && !armyOn(s, to)) return;
  const cost = Math.max(2, TERRAIN_COST[type]!);           // no road overlay
  fight(s, w, m, to, ci, cost, ev);
}
```

`fight` is the human's FUN_1002d93c, without the computer's FUN_10030490:

1. `gatherBattle` / `battleValues`. If `b.city >= 0` and the attacker is a side,
   `cities[b.city].attackedBy |= 1 << owner` before the rounds.
2. `const won = battleRounds(...)`. (An empty defender list returns true and rolls nothing,
   which is the fled-line case.)
3. `movers = applyBattle(...)`.
4. On a win, if the city anchor (else the target) has tile flag 0x20, clear 0x20 on the target
   tile only.
5. `loot = 0`. On a win with `b.city >= 0`, `capture(...)`.
6. The two result lines (FUN_1002f97c), human only. Lost: 752, and the second line blank. Won a
   city whose defender list was empty (`b.def.length === 0`): the first line is
   `743 + dice(s, 1, 4, -1)` and the second is the won-city line. Won a city that had defenders:
   the first line is the won-city line and, when `loot > 0`, the second is 753 with that loot;
   there is no fled roll. The won-city line is 747 with the hero's name, or 748 when no hero
   survived. Won in the open with a surviving hero: 749 (his name) and 750. Won in the open
   without one: 751. The name is Review Focus 13, read off the surviving stack, never off a
   record that was just removed.
7. On a win, `awardMedal`. Push `{ type: 'medal', award }` only when it returns one.
8. On a win with a city, store the Victory decision. `who` is that same surviving hero's name,
   else the player name. `lines` are `370 + dice(s, 1, 4, -1)` and `374 + dice(s, 1, 3, -1)`,
   rolled here, after the medal. `enabled` is `[true, pillageValue > 0, sackValue > 0,
   razing !== 'never']` (the values are Task 6's functions; a one-line import is enough, or
   duplicate the two sums here and let Task 6 own them). `def` is 0. Quests never move it.
9. On a win, advance `movers` with `moveStackTo`, then charge `cost` to each survivor's `mp`
   (floor 0), clear `orders` and set `dest` to -1/-1. Then `boardAfterBattle`: a flying stack,
   or one already embarked, does nothing; on water or shore (terrain 2 or 3) a record boards
   when it has a unit that is not a ship, not a flier, and not a hero carrying a flight item.
   Boarding sets status `0x10` and `mp` 0, after the cost was charged.
10. Push the `battle` event. Do not push `attackDeferred`.

`capture` (main.c CaptureCityAt), only when the previous owner is not the capturer:

- Count the previous owner's cities (`sType < 2`) before the owner changes. Neutrals (owner
  0x0F, which is how an unowned city is stored) give `loot = 0`. A side gives
  `loot = Math.trunc((prevCities < 2 ? gold : Math.trunc(gold / prevCities)) / 2)`, then floor
  at 0. The winner gains `loot` capped at 30000. The loser pays `2 * loot`, floored at 0.
- Origin (city+0x0A), only when the previous owner is a side: if the capturer equals the
  current origin, origin becomes 0x0F, otherwise origin becomes the previous owner. A neutral
  city does not change origin.
- Set the owner. Stamp the 2×2 owner nibble `(flags & 0xF0) | capturer`, leaving the high bits.
- `production = -1`, `progress = -1`. Clear `fortify` on records standing on the anchor.
- In-transit units (`x === -1`, the old owner, order type 1, this city id) are removed. None
  exist yet; write the loop anyway. Vectoring (ext+0x3E) is a no-op. Do not log history.

`answerTreaty`: no decision of kind `treaty` throws. `yes: false` clears it and returns, no
dice. `yes: true` adds the notoriety, sets both diplomacy bytes' low two bits and bits 2-3 to
War (`(byte & 0xF0) | (2 << 2) | 2`), clears the decision, rebuilds the stack and calls `fight`.
A second treaty must not be asked: the states are War now, so `directAttack`'s question does
not fire. Call `fight` directly rather than `directAttack`, so a stack that spent its last MP
saying Yes still does not beep and does not fight (`moversMinMP <= 0` returns).

`processNeutralCities` (FUN_1002ce38) replaces the `attacked = () => false` stub. Active
neutrals only (`options.neutral >= 2`), cities from the last, `sType < 2`, owner not a side,
anchor terrain 10, `attackedBy !== 0`. When `progress > 0`, decrement it. At 0 with a real
`production` type, make the unit at the anchor: one new record (Review Focus 12), the slot's
move and the slot's strength, +2 strength capped at 9 when `techFlag(w, s.current)` is set
(FUN_1002cae8 reads the current player's flag, not the neutral's), upkeep `slotUpkeep`, MP 0,
owner 0x0F. Pack into a free slot of a neutral record on the anchor only when `armies.length`
is already 100. Then `production = -1` and leave `progress` at 0. No gold test, no 8-unit
search, and the chooser FUN_1001e794 is not called and rolls nothing.

- [ ] **Step 5: Run the tests**

Run: `npx vitest run tests/unit/attack.test.ts tests/unit/move.test.ts tests/unit/battle.test.ts && npm test`
Expected: all pass. `npm test` is the unit suite; the headed replay still stops before the fight.

- [ ] **Step 6: Commit**

```bash
git add src tests
git commit -m "Attack: the battle is fought on the attackers' tile, then a win advances, pays and may board; capture, the treaty question and the medal"
```

---

### Task 6: Victory — Occupy, Pillage, Sack, Raze

`answerVictory` applies the choice the battle stored. The windows are Task 9. Quests stay
no-ops, so Occupy never rolls and the default button stays Occupy.

**Files:** `src/engine/victory.ts` (new), `src/engine/commands.ts`, `tests/unit/victory.test.ts`

- [ ] **Step 1: Write the failing test**

`attacked()` is the Myre fixture after the Task 5 attack (`apply` of the move, then its
`state`). Pillage is 25 and sack is 25, so both buttons are on:

```ts
const attacked = () => {
  const r = myre();
  const a = apply(r.s, { type: 'move', armies: [r.hero], to: r.to }, r.w);
  return { ...r, s: a.state };
};
```

```ts
test('Pillage takes half the last slot, clears it, and rolls 1..5', () => {
  const { w, s, hero, to, ci } = attacked();
  const gold = s.players[0]!.gold, calls = s.rngCalls;
  const r = apply(s, { type: 'answerVictory', choice: 1 }, w);
  expect(r.state.players[0]!.gold).toBe(gold + 25);          // abs(50) / 2
  expect(r.state.cities[ci]!.slots).toEqual([11, -1, -1, -1]);
  expect(r.state.cities[ci]!.defence).toBe(1);               // one slot left
  expect(r.state.players[0]!.notoriety).toBeGreaterThanOrEqual(1);
  expect(r.state.players[0]!.notoriety).toBeLessThanOrEqual(5);
  expect(r.state.rngCalls - calls).toBe(1);
  expect(r.state.decision).toBeNull();
  expect(r.events[0]).toMatchObject({ type: 'pillageReport', sack: false, gold: 25, kept: 1 });
});
```

Sack clears every slot but the first, pays `abs(50) / 2` as well (only one slot after the
first), defence from what remains, notoriety `dice(1,10,0) + 5` (6..15), one roll. Raze sets
the owner to 0x0F, writes the four tiles `0xA0 + 2 * capturer + dx + dy * 0x10` and the owner
nibble 0x0F, notoriety `dice(1,15,0) + 10` (11..25), and emits `razed`. Occupy emits `occupy`,
leaves the slots, and does not roll. A choice whose button is disabled throws, and so does a
command with no Victory decision. Gold caps at 30000.

Run: `npx vitest run tests/unit/victory.test.ts`
Expected: FAIL (`answerVictory` has no handler).

- [ ] **Step 2: Implement**

`priceHalf(w, type)` is `Math.trunc(Math.abs(w.units[type]!.stats[S.PRICE]!) / 2)`: the full
signed short, the `abs` of FUN_10003768, then `/ 2` toward zero (Review Focus 1(b)). Not
`typeStat`, which is the low byte. `filledSlots` walks `slots` and stops at the first `-1`, as
main.c `CitySlots` does.

```ts
export function pillageValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  return n.length > 0 ? priceHalf(w, n[n.length - 1]!) : 0;     // FUN_1004645c
}
export function sackValue(s: GameState, w: World, ci: number): number {
  const n = filledSlots(s, ci);
  if (n.length < 2) return 0;
  let g = 0;
  for (let i = 1; i < n.length; i++) g += priceHalf(w, n[i]!);   // FUN_1004639c
  return g;
}
```

`answerVictory` (FUN_1004653c / FUN_10046d7c / FUN_1004702c / FUN_10047190):

- 0 Occupy: no roll. Emit `{ type: 'occupy', city }`. The flow opens the existing city window.
- 1 Pillage: add `pillageValue` (cap 30000), clear the last filled slot, set `defence` to
  `filled >= 3 ? 2 : 1` (FUN_10048c90, the same rule `newGame` uses), emit
  `{ type: 'pillageReport', sack: false, city, gold, types: [last], kept }`, then
  `notoriety += dice(s, 1, 5, 0)`.
- 2 Sack: the same for every slot after the first, `notoriety += dice(s, 1, 10, 0) + 5`,
  `sack: true`, `types` the lost ones, `kept` what remains.
- 3 Raze: owner `0x0F`; for each of the 2×2, `tiles[o] = 0xA0 + 2 * capturer + dx + dy * 0x10`
  and the owner nibble `0x0F` (`tileFlags` high bits kept). Emit `{ type: 'razed', city }`, then
  `notoriety += dice(s, 1, 15, 0) + 10`. The notice is drawn from the event (Task 7). The tiles
  are already ruins when it returns; there is no second command.

Clear `decision` before returning. A disabled choice throws before any roll.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/victory.test.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "Victory: Occupy, Pillage, Sack and Raze, with the original gold, slots, defence, ruin tiles and notoriety"
```

---

### Task 7: Dialogs, the shared frame, and the View 1020 notices

The battle windows share the MacApp placement and the marble frame the city and hero windows
already draw. This task extracts those, and it draws the two notices the engine already emits
(`sideEliminated`, `noHumanLeft`) plus the ruins notice. No battle window yet.

**Files:** `src/gfx/controls.ts`, `src/ui/game/dialogs.ts` (new), `src/ui/game/prodview.ts` (new),
`src/ui/game/notice.ts` (new), `src/ui/game/herowin.ts`, `src/ui/game/citywin.ts`,
`tests/unit/dialogs.test.ts` (new), `tests/golden/`

- [ ] **Step 1: Write the failing test**

`placeDialog(w, h)` is main.c `NewMacAppWindow` on the 1024×768 desk with a 20px menu bar:

```ts
export function placeDialog(w: number, h: number): Point {
  const left = Math.trunc((1024 - (w + 6)) / 2);
  const top = 20 + Math.trunc((768 - 20 - (h + 6) + 1) / 3);
  return { x: left, y: top };
}
```

Assert the windows the shots use: Victory 396×276 → (311, 175), Pillage 302×314 → (358, 163),
the battle 320×312 → (349, 163), a notice 392×94 → (313, 236). A 352-high window lands at y 150,
which is where the hero and city windows already are; the test checks that too, so the formula
cannot drift from them.

`formatLine(dat, name, n)` substitutes the first `%s` and the first `%d` and leaves the rest of
the DAT string alone. A line with no `%s` is unchanged. The engine stores DAT indices (Task 5's
`Line`); the UI is the only place a string is built.

The two-line notice is View 1020 at 392×94, not the remake's 114 (Review Focus 1(d)). Lines
`2st1` / `2st2` at y 26 and 44, the bottom edge pict at y 87. Copy
`$DEC/.devloop/shots/3200/fg2c_after.png` (the 8:43-8:46 run; `stat -f '%Sm' -t '%H:%M'` the file
before copying) to `tests/golden/notice_two.png` and compare a notice drawn with the two DAT
lines that shot uses. One line is the same window, the single line at the view's `1str` (the
elimination notice, y 35, edge picts 1004 / 1005 / 1006 / 1009). Copy `wg_elim_druids.png` the
same way. Both comparisons use `inGameMasks()` and a 0.5% ceiling; ratchet to the measured value
the way the replay table does. Tests never read `$DEC`.

Run: `npx vitest run tests/unit/dialogs.test.ts`
Expected: FAIL (`placeDialog` is not exported).

- [ ] **Step 2: Move the frame and the production view**

`drawT3DFrame` is copied in `herowin.ts` and `citywin.ts`. Move one of them to `controls.ts` and
import it back. Do not redraw it. `drawSunkenText(p, v, s, family, size, just)` is already in
`controls.ts`; the notices use family `'Illuria'`. `drawProdView` is the private method of
`CityWindow` that draws one production slot. Move it to `prodview.ts` with the same pixels. The
city and hero goldens must still pass, unchanged.

`dialogs.ts` exports `placeDialog`, `formatLine`, and `drawMarble(p, w, h, edges)` which paints
PICT 1001 at (7, 7) and the four edge picts the caller names. The city window's edge table is
the pattern. A dialog does not invent a second marble.

- [ ] **Step 3: The notice window**

`NoticeWindow` draws View 1020. One line or two, both 392×94 (Review Focus 1(d): the remake's
114-high two-line window is wrong). A click or a key resolves `closed`. It does not send a
command. The ruins text is the literal `%s is in ruins!` with the city name (main.c
`ShowRuinsNotice` formats it itself, it is not a DAT index). The elimination line is the DAT
index the `sideEliminated` event already carries, with the side's name.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/dialogs.test.ts && npm test`
Expected: all pass, including the existing hero and city goldens.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "Dialogs: marble placement, the shared frame and production view, and the View 1020 notices"
```

---

### Task 8: The battle window (View 4400)

**Files:** `src/ui/game/battlewin.ts` (new), `src/ui/game/mapwin.ts`, `tests/unit/battlewin.test.ts`,
`tests/golden/battle_c09.png`

- [ ] **Step 1: Write the failing test**

Copy `$DEC/.devloop/shots/3200/full_t1_t3_213_battle.c09.png` (20:45, the later run) to
`tests/golden/battle_c09.png`. Draw a `BattleWindow` from the Task 5 Myre `battle` event, at the
result lines, and compare it to that golden inside its placed rect (349, 163, 320×312). The map
behind it is not this test. Ceiling 0.5%; ratchet after three runs. The test fails until the
shields, the two rows and the two lines sit where the shot has them.

A second test steps the kills without a golden: 25 ticks, then per kill the explosion, 25 ticks,
the slot refilled, 40 ticks (FUN_100313d8). A click switches the remaining waits to 10 + 15
ticks. `speed === 'fast'` resolves every wait immediately, so the window opens on the result
frame. That is the frame the replay compares (Review Focus 10).

Run: `npx vitest run tests/unit/battlewin.test.ts`
Expected: FAIL (no window).

- [ ] **Step 2: Draw it**

View 4400, base 320×312 (main.c `ShowBattle`, FUN_10031594). `placeDialog`. Marble and the frame
from Task 7. Defender rows at y 26 / 56 / 86 / 116, attackers at y 186. A fifth defender row is
not needed for Myre; each defender row past four adds 30 to the height and pushes the attacker
band and the lines at 251 and 271 down by the same amount, and the window is placed again at the
new height.

A full row of 8 is `x = 50 + 32 * i`. A row of `m < 8` is centred: `x = 178 - 16 * m + 32 * i`.
The unit sprite is drawn at `(x, y + 4)`, the same `drawProdView` as a city slot, with the
side's colour. Shields `shed` (16, 26) and `shea` (16, 186 + the extra), 32×36. Neutral uses
plate 8. Do not use PICT 30023 (the 80×80 city art) or assume `pict/30024.png` (368×64) is this
sheet. Pin the source rect by the Sirian shield and the neutral shield in `battle_c09.png`; the
test is the pin. The kill explosion is PICT 30010, source (32, 0) size 32×29, drawn at the dead
unit's `(x, y)`.

The two lines are `lines[0]` and `lines[1]` of the event, `formatLine`, Illuria 17, centred, at
y 251 and 271 (TxSt 1015). A null line draws nothing. After the kills the window waits for a
click or a key, then resolves. It sends no command.

`showWar(p, tile)` blits `pict/10003.png` centred on the target tile. The original's picFrame is
128×120 (FUN_1002cfbc); the PNG is 240×180, so blit the file's own pixels, unscaled, and do not
invent a crop. It is held 123 ticks, human attacks only, before the window opens. Fast speed
skips the hold. There is no WAR golden: the replay never sees it (Review Focus 10). The unit
test only checks that a human battle requests the blit and the 123 ticks.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/battlewin.test.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "Battle window (View 4400): shields, the unit rows, the kills and the two result lines"
```

---

### Task 9: Victory, Pillage, the medal and the yes/no windows

`views.json` has no button entries for these views. The rects are the remake's, measured against
the original's clicks in the turn-3 script: Pillage is [471, 390], which lands in (128, 205)
only when the window is at (311, 175).

**Files:** `src/ui/game/victorywin.ts`, `pillagewin.ts`, `medalwin.ts`, `askwin.ts` (new),
`tests/unit/victorywin.test.ts`, `tests/golden/battle_victory.png`, `battle_pillage.png`

- [ ] **Step 1: Write the failing test**

Copy `full_t1_t3_216_battle.victory.png` and `full_t1_t3_219_battle.pillage.png` (the 20:45 run)
to `tests/golden/`. Draw each window from the Myre decision and the Pillage report and compare
inside the placed rect. The same 0.5% ceiling, then the ratchet.

Hit tests, no golden: Occupy (51, 204) 64×21, Pillage (128, 205), Sack (205, 204), Raze
(281, 204), the last three 64×20. Keys o / p / s / r, either case. Return activates `def` when
that button is enabled, otherwise Occupy. A disabled button does not hit. The click is in window
local pixels.

The yes/no window is View 3410, 334×214. No is (173, 173)-(237, 193). Yes is (246, 169)-(318, 198).
Keys y / Return and n / Escape. View 3400 is the same chrome plus a name field (31, 114) 256×22,
the `TextField` the hero offer already uses. No golden for either: the turn-3 fight never opens
them.

The medal window is View 4410, 396×276, placed like Victory. PICT `4410 + medals - 1` at (38, 38)
(`pict/4410.png` through `4413.png` are 320×200). No Myre golden, because Myre awards no medal.
The test draws a fixture award and checks the six line rects and the pict id, not a screenshot.

Run: `npx vitest run tests/unit/victorywin.test.ts`
Expected: FAIL.

- [ ] **Step 2: Draw them**

Victory (FUN_100472f4): PICT 1016 at (0, 0), PICT 3800 at (38, 38). "Victory!" is DAT 367,
Illuria 36, rect (38, 42, 320×39). The four lines at y 88 / 108 / 128 / 148, x 38, width 320,
Illuria 17: the decision's two rolled lines (370-373 with `who`, 374-376 with the city name),
then DAT 368 and 369. The default ring is the city window's, 4px outside the button, 3px pen,
only while that button is enabled. Labels are STR# 3800: Occupy, Pillage, Sack, Raze. A dimmed
button is the same bevel with grey text (main.c `DrawT3DButtonDim`). The choice resolves as
0..3 and the flow sends `answerVictory`. The window itself does not apply it.

Pillage (FUN_100466d4): 302×314, edges 1004 / 1005 / 1006 / 1013. Title DAT 377 or 378 (Sack),
Illuria 36, rect (7, 11) 288×39. Four lines at y 62 / 82 / 112 / 132, x 7, width 288: DAT
381 or 382 with the city name, 383 with the gold, 384 or 385 for one or many lost, 386 or 387
for one or many left. The list frame is the measured one, (16, 168)-(285, 296), a 1px black
rect, no column headers. Three rows always, empty rings included. Row `k`: `drawProdView` at
(39, 198 + 30k) [the list is (15, 167), the unit at +24, +31], the type name at +64, +37, and
`"<half> gp"` at +183, +37. The half is `priceHalf` of that type, the same number the engine
added, not the low byte. A click or a key resolves.

Medal (FUN_1002f194's window): the six lines at the remake's rects, Illuria 17, justify -2.
(92, 103) 160×19 the rolled 773-line; (92, 123) 266×19 DAT 780 with the type name; (53, 143)
191×19 the rolled 781-line; (53, 163) DAT `785 + medals - 1`; (53, 193) DAT 789; (53, 213) DAT
791 with the old and the new strength. The unit is `drawProdView` at (54, 103). A click resolves.

Ask: the five DAT strings the caller passes (the treaty is 738..742), drawn at y 58, 82, 104,
127. Yes and No as above. The name window returns the text and which button.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/victorywin.test.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "Victory, Pillage, medal and yes/no windows (Views 3800, 3810, 4410, 3410)"
```

---

### Task 10: The combat flow and the display freeze

The engine has already applied the battle when `battle` is emitted (Task 5). The windows show
it late. `GameController.display` is how, and it is UI state: `apply` is not given a second
copy of the fight and does not delay the cost.

**Files:** `src/ui/game/controller.ts`, `flow.ts`, `menus.ts`, `mapinput.ts`, `mapwin.ts`,
`tests/unit/combatflow.test.ts`

- [ ] **Step 1: Write the failing test**

Drive a `GameFlow` with the Myre attack, fast speed, and a fake clock. Assert the order the
windows open and what the map is given to draw:

1. While the kills run, `display.map` is the state from before `send`, so the hero is still on
   (88, 16) and Myre is still neutral. The info window reads that same state (MP 10).
2. At the result lines, `display.map` is null (the live state: the hero is on the city, the
   owner has changed) and `display.info` is still the pre-battle state, so the info window
   still says 10. This is `battle.c09` against `battle.victory` (Review Focus 6). Do not move
   the cost out of `fight` to get it.
3. The result window closes on a click, then Victory, and a Pillage click sends
   `answerVictory` choice 1. The report opens with gold 25. Its click clears `display`.
4. A treaty decision opens Ask (DAT 738..742) and sends nothing until Yes or No.
5. `sideEliminated` and `noHumanLeft` open the Task 7 notice and wait for a click.
6. While any of these windows is up, `menuTitles` enables Help only, the same rule as the city
   window. Phase `'over'` enables File and Help, so a stopped game can still be saved.

`__wl.idle` is true only when the top window is waiting for a click (or there is none) and no
move animation is running. Fast speed never leaves the kill steps running, so the idle check
after an attack click sees the result window, not a mid-kill frame.

Run: `npx vitest run tests/unit/combatflow.test.ts`
Expected: FAIL.

- [ ] **Step 2: The freeze**

`send` keeps the state it cloned from. When the events contain `battle` or `treaty`, store it:

```ts
display: { map: GameState | null; info: GameState | null } | null
```

`drawState()` uses `display.map ?? state` for the map, the pieces and the city owners.
The info window uses `display.info ?? drawState()`. Both are null once the battle window has
closed. `GameFlow.combat` sets `map` for the kill steps and clears it, leaving `info`, when the
result lines are drawn. A treaty uses `info` only, so the map does not rewind.

Selection indices belong to the live state. During the kills the map is the old state, so the
flow draws the pre-battle selection it saved beside the snapshot, not `this.selection` looked
up in the frozen armies. After the window, `rebuildSelection`: if the lead record is gone, the
selection clears.

- [ ] **Step 3: The sequence**

`playMoveEvents` no longer handles `attackDeferred` (the event is gone). A `battle` event is
played by `combat`, which sets phase `'battle'`:

1. `showWar` for 123 ticks (Task 8). Fast speed skips it. The phase stays not idle.
2. The battle window's kill steps, then its result lines. A click resolves it.
3. A `medal` event opens the medal window. A click resolves it.
4. A Victory decision opens the Victory window. Occupy / Pillage / Sack / Raze send
   `answerVictory` with 0..3. Return uses `decision.def` when that button is enabled, else 0.
5. `occupy` opens the existing `CityWindow` for that city. `pillageReport` opens the report.
   `razed` opens the ruins notice (`%s is in ruins!`). Each waits for a click. The razed tiles
   are already in the state; do not freeze them and do not add a command. No raze shot is in
   this plan.

Phase `'dialog'` is the treaty, the report, the medal and the notices. Phase `'over'` is set
when `state.over` is set, after the no-human notice closes. `commandEnabled` grows the file
commands in Task 13; this task only changes the titles.

`mapinput` stays as it is: an attack click is a `move`, and `runMove` delivers it. Do not add
a second attack path.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run tests/unit/combatflow.test.ts && npm test`
Expected: all pass. The headed replay still stops at `fight_turn3.t3`.

- [ ] **Step 5: Commit**

```bash
git add src tests
git commit -m "Combat flow: the display freeze, the windows in order, and the menus under a dialog"
```

---

### Task 11: The headed replay of the turn-3 battle

**Files:** `tests/e2e/replay.spec.ts`, `tests/golden/README.md`, the four PNGs copied in Tasks 8
and 9 (`battle_c09.png`, `battle_victory.png`, `battle_pillage.png`) plus `battle_after.png`
from `full_t1_t3_222_battle.after.png` (20:45).

- [ ] **Step 1: Write the failing comparison**

`STOP_AT` is `['fight_turn3.t3', 'f00']`, and the break happens before that step is played, so
the attack click at [478, 660] never runs. Remove `fight_turn3.t3` from `STOP_AT`. Leave `f00`:
screens2 still stops there.

The script then walks `fight00`..`fight19`, a click at [460, 565], and `b00`..`c08`. Those are
animation samples. `wait` means "until idle" (Review Focus 10 and 14), and the result window is
already waiting for a click, so that sample click would dismiss it. Skip every step from the
one whose shot is `fight_turn3.fight00` up to, but not including, the step whose shot is
`battle.c09`. The attack click, the select clicks, and the three dismiss clicks
([510, 300], [471, 390], [512, 384]) are delivered.

Add the four idle shots to `FULL`. The names in the script are `battle.c09`, `battle.victory`,
`battle.pillage`, `battle.after`. Start each limit at 0.5. Masks are `inGameMasks()`, the cursor
box and `hillMask`, the same as the other in-game shots. The windows cover the centre of the
map; do not mask the battle out of the comparison.

Run: `DUMP=1 npx playwright test tests/e2e/replay.spec.ts`
Expected: the four new shots print a percentage. The old shots stay inside their limits.

- [ ] **Step 2: Ratchet**

Three DUMP runs. Each limit becomes the largest measured value plus 0.05, and it stays at or
under 0.5. Write the measured number in the comment, as the existing table does. Do not invent
a limit, and do not raise one to hide a real difference. Record what the remaining pixels are
in `tests/golden/README.md` (the frame corners, the same list the other dialogs use).

`fight_turn3.t3` and `fight_turn3.t3sel` are played and not compared. They are not in `FULL`.

- [ ] **Step 3: Run the tests**

Run: `npx playwright test tests/e2e/replay.spec.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add tests
git commit -m "Headed replay of the turn-3 battle, the Victory choice and the Pillage report"
```

---

### Task 12: The save document and the save command

The format is this replica's, version 1 JSON. It is not a Mac save file. `encodeSave` and
`decodeSave` are pure. The `save` command's only mutation is the path cache, which the original
clears at every save (FUN_1001e3ec → FUN_1004248c) and which changes later routes there too
(Review Focus 7).

**Files:** `src/engine/save.ts` (new), `src/engine/commands.ts`, `tests/unit/save.test.ts`

- [ ] **Step 1: Write the failing test**

```ts
test('a round trip keeps the RNG, and the command clears the path cache', () => {
  const { w, s } = attacked();                     // a Victory decision is waiting
  s.pathCache[0]!.state = 1;
  expect(() => apply(s, { type: 'save' }, w)).toThrow(/decision/);
  const occupied = apply(s, { type: 'answerVictory', choice: 0 }, w).state;   // Occupy
  const r = apply(occupied, { type: 'save' }, w);
  expect(r.state.pathCache.every(e => e.state === 0)).toBe(true);
  expect(r.events).toEqual([{ type: 'saved' }]);
  const back = decodeSave(encodeSave(r.state), w);
  const mp = (st: GameState) => st.armies.find(a => a.types[0] === 0x1c)!.mp;
  expect(back.rng).toBe(r.state.rng);
  expect(back.rngCalls).toBe(r.state.rngCalls);
  expect(mp(back)).toBe(mp(r.state));
  expect(back.pathCache.every(e => e.state === 0)).toBe(true);
  expect(back.tiles).toBeInstanceOf(Uint8Array);
  expect(() => decodeSave('{"v":2}', w)).toThrow(/version/);
});
```

`pending` and `over` also refuse the command, and the input state is not mutated. A decoded
state fights the next battle with the same dice as the state that was saved: take one
`dice(1, 6, 0)` before the save and assert the decoded state rolls the same next value.

Run: `npx vitest run tests/unit/save.test.ts`
Expected: FAIL.

- [ ] **Step 2: Implement**

```ts
export function encodeSave(s: GameState): string {
  return JSON.stringify({ v: 1, state: s }, (_k, val) =>
    val instanceof Uint8Array ? { u8: btoa(Array.from(val, b => String.fromCharCode(b)).join('')) } : val);
}
export function decodeSave(text: string, w: World): GameState {
  const doc = JSON.parse(text) as { v?: number; state?: GameState };
  if (doc.v !== 1 || !doc.state) throw new Error('save: unknown version');
  const s = revive(doc.state);          // { u8 } via atob, back to Uint8Array: tiles, tileFlags,
  s.pathCache = newPathCache();          // roadFlags, fogExplored, fogVisible, diplomacy
  if (s.scenario !== w.scenario.file) throw new Error('save: different scenario');
  return s;
}
```

`revive` walks the tree. A plain array stays an array (`hillPool`, `armies`, `medals`). Do not
store the UI: no selection, no view, no phase, no `display`. `handle('save')` throws while
`over`, `pending` or `decision` is set, replaces `pathCache` with `newPathCache()`, and pushes
`{ type: 'saved' }`. It does not encode. The UI encodes the state `apply` returned.

Import `'./save'` from `commands.ts`.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/save.test.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "Saves: versioned JSON of the whole state including the RNG, and the save command clears the path cache"
```

---

### Task 13: Save, Save As, Open, Revert, against an in-memory store

The menu bar is not edited. `menus.json` stays the original, and a new item would miss every
menu golden (Review Focus 11). The commands are the ones the menu already has: Open 20, Save 30,
Save As 32, Revert 34, Save and End Turn 1907.

**Files:** `src/ui/saves.ts` (new), `src/ui/files.ts` (new), `src/ui/app.ts`, `src/ui/game/menus.ts`,
`src/ui/game/askwin.ts`, `tests/unit/files.test.ts`

- [ ] **Step 1: Write the failing test**

`MemorySaveStore` implements `SaveStore`: `list()`, `read(name)`, `write(name, text)`,
`remove` is not required. Names are the player's save names, an empty list at the start.

`Files` against that store, with the Myre game after Occupy (no decision):

- Save with no current name opens the name window (View 3400) and writes nothing until OK.
  Cancel writes nothing. OK writes `encodeSave` under that name and sets the current name.
- Save again overwrites that slot and does not ask.
- Save while a decision is up does not write (the command throws; `Files` catches it and does
  not open a window).
- Revert with a slot opens Ask with the four lines `Revert`, `Revert to the last`,
  `saved version of`, and the name. No closes it. Yes replaces the state with `decodeSave` of
  that slot, centres on the capital, clears the selection, and if the decoded state has
  `pending` or `decision`, the flow resumes that dialog without rolling.
- Save and End Turn writes, then sends `endTurn`. With no name it asks first, and Cancel does
  not end the turn.

`commandEnabled`: 30, 32 and 20 when the File title is enabled and the phase is not
`'battle'` or `'dialog'`. 34 when those hold and a slot exists. 1907 when it is the player's
turn and no `pending` or `decision` is waiting. `'over'` has the File title (Task 10), so Save
works after the game has stopped.

Run: `npx vitest run tests/unit/files.test.ts`
Expected: FAIL.

- [ ] **Step 2: Implement**

`App` owns the store and the current name and builds `Files`. The name window and the Revert
question are the Task 9 `AskWindow`. The Load Game list is Task 14: Open in this task calls
`store.list` and, with one fake picker the test supplies, loads the chosen name. Do not add a
menu item.

After a load, the controller's `display` is cleared and `phase` goes back to `'play'`, unless
`pending` or `decision` is set, in which case the flow shows the hero offer or the Victory /
treaty window from the state as it was saved. It does not roll.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/files.test.ts && npm test`
Expected: all pass, menu goldens included.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "File menu: Save, Save As, Open, Revert, against an in-memory store"
```

---

### Task 14: IndexedDB, the Load Game window, import and export

**Files:** `src/idbstore.ts` (new), `src/ui/game/loadwin.ts` (new), `src/ui/files.ts`,
`src/main.ts`, `tests/unit/files.test.ts`

- [ ] **Step 1: Write the failing test**

`LoadWindow` is a new 334×214 marble dialog titled Load Game, with the store's names in a list,
OK and Cancel. It has no golden: the original's Open is the Mac file dialog, and there is no
shot of it. The test renders two names, clicks the second, and gets that name; Cancel returns
null. OK with nothing selected returns null.

`Files.exportText()` returns `encodeSave` of the current state. `importText(text)` is a load of
that string with no store slot: the same centre, clear, and resume as Open. Neither is a menu
command (Review Focus 11).

`__wl.exportSave()` and `__wl.importSave(text)` call those two. A hidden `<input type="file">`
accepts `.w2save` and calls `importText`. There is no new dependency. `IdbSaveStore` is
constructed in `boot` and is not imported by any unit test (IndexedDB is the e2e, Task 15).

Run: `npx vitest run tests/unit/files.test.ts`
Expected: FAIL.

- [ ] **Step 2: Implement**

`IdbSaveStore` opens database `warlords2`, object store `saves`, key the name, value the JSON
text. `list` / `read` / `write` return promises. `MemorySaveStore` stays synchronous; `SaveStore`
is async and the memory store returns resolved promises, so `Files` has one shape. `boot` in
`main.ts` constructs `IdbSaveStore` and passes it to `App`. The hooks go on the existing `__wl`
object. Do not add Import or Export to `menus.json`.

The Load window uses `placeDialog(334, 214)`, the Task 7 marble, and the same OK / Cancel
buttons as View 3400. Double-click is OK.

- [ ] **Step 3: Run the tests**

Run: `npx vitest run tests/unit/files.test.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "IndexedDB store, the Load Game window, and import and export of a .w2save"
```

---

### Task 15: e2e saves

**Files:** `tests/e2e/saves.spec.ts` (new)

- [ ] **Step 1: Write the failing test**

Headed, the same `replaySeed()` and `/?scale=1` as the replay. Play far enough to be on the map
with no dialog (the existing script's steps through `move_army.after4s` are enough; do not walk
into the fight). Then, through `__wl` and the buttons, not through a new menu item:

1. `exportSave`, reload the page, `importSave` of that text. The hero is on the same tile, the
   MP matches, and one `dice` read back out of `__wl` (add `rng` and `rngCalls` to the hook if
   they are not already there) matches a second export taken before the reload. The path cache
   being cleared is already the unit test; do not depend on a route.
2. Save As a name, reload, Open that name from the Load window, and the same MP is back.
3. Step once, Revert, Yes, and the step is undone. Revert, No, and it is not.
4. The file input accepts the exported text and lands on the same tile.

The test fails until the hooks and the store survive a reload. `test.setTimeout` follows the
replay's 180s. It does not compare a screenshot.

Run: `npx playwright test tests/e2e/saves.spec.ts`
Expected: FAIL.

- [ ] **Step 2: Make it pass**

Whatever Task 14 left unplugged: the file input's read, the reload picking up the same
IndexedDB, `__wl.rng` / `__wl.rngCalls`. No new commands. No change to the fight replay.

- [ ] **Step 3: Run the tests**

Run: `npx playwright test tests/e2e/saves.spec.ts tests/e2e/replay.spec.ts && npm test`
Expected: all pass.

- [ ] **Step 4: Commit**

```bash
git add src tests
git commit -m "e2e: save, reload, open, revert, export and import"
```

---

## Open questions

These do not change Tasks 5-15. None of them is a stub waiting in a task.

- The spec's lockstep against the C remake over 20 turns needs the remake's per-turn dump. It is
  not part of this plan (the owner's M3 list is).
- FUN_10064498 rolls four hill dice when the overview is repainted. The overview here rebuilds
  from `hillPool` (Task 3) and does not roll them. A lockstep that counts those calls will differ.
- The anvil-marker question left open by M2 Task 17 stays parked.
- Phone mode, multiplayer, and a fast or configurable AI-turn speed are out of scope. The AI
  stays the M2 stub (Global Constraints).
- Still later, and named so they are not quietly built here: the Military Advisor, boats beyond
  the three battle cases, computer attacks (FUN_10030490), history events, hero level-ups, and
  the game-won check (FUN_1003d094).
