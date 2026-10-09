// The history lines (PPC FUN_10038c60, gs+0x1422 + p*0x2C) and the round's record (FUN_10038890 /
// FUN_1003865c / FUN_10038860).
import { describe, expect, test } from 'vitest';
import { apply } from '../../src/engine/commands';
import { addHistoryLine, blankHistoryLines, historySnapshot } from '../../src/engine/history';
import { breakTreaty } from '../../src/engine/attack';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { turn1, cityNamed, addRecord } from '../util/game';
import { applyBattle, type Battle, type BattleUnit } from '../../src/engine/battle';

describe('a side\'s lines of the round (FUN_10038c60)', () => {
  test('two lines; then the higher kind (the second on a tie) gives way to a lower one only', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.historyLines = blankHistoryLines();
    addHistoryLine(t, 3, 6, 101, 0, 'Sir A');
    addHistoryLine(t, 3, 5, -1, 9, 'Sir B');
    expect(t.historyLines[3]!.n).toBe(2);
    addHistoryLine(t, 3, 6, 100, 0, 'Sir C');                  // not lower than the worst (6): dropped
    expect(t.historyLines[3]!.e.map(e => e.text)).toEqual(['Sir A', 'Sir B']);
    addHistoryLine(t, 3, 1, 4, 0, 'Sir D');                    // replaces the kind 6 (slot 0)
    expect(t.historyLines[3]!.e.map(e => [e.kind, e.a, e.text])).toEqual([[1, 4, 'Sir D'], [5, -1, 'Sir B']]);
    addHistoryLine(t, 3, 1, 5, 0, 'Sir E');                    // replaces the kind 5 (slot 1)
    expect(t.historyLines[3]!.e.map(e => e.kind)).toEqual([1, 1]);
    addHistoryLine(t, 3, 0, 5, 0, 'Sir F');                    // a tie of kinds: the second slot goes
    expect(t.historyLines[3]!.e.map(e => e.text)).toEqual(['Sir D', 'Sir F']);
    addHistoryLine(t, 9, 0, 0, 0, 'x');                        // not a side: nothing
    expect(t.historyLines.every((h, p) => p === 3 || h.n === 0)).toBe(true);
  });
});

describe('the round\'s record (FUN_10038890)', () => {
  test('first lines of every side, then second lines while under 10, by side; the counts clear', () => {
    const { s, w } = turn1();
    const t = structuredClone(s);
    t.historyLines = blankHistoryLines();
    t.history = [];
    t.turn = 5;
    for (let p = 0; p < 8; p++) { addHistoryLine(t, p, 6, p, 0, `a${p}`); addHistoryLine(t, p, 6, p, 1, `b${p}`); }
    historySnapshot(t, w);
    const r = t.history[0]!;
    expect(r.turn).toBe(5);
    expect(r.lines.map(l => l.text)).toEqual(['a0', 'b0', 'a1', 'b1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7']);
    expect(r.gold).toEqual(t.players.map(p => p.gold));
    expect(r.cities).toHaveLength(t.cityCount);
    expect(r.cities[cityNamed(t, 'Mirea')]).toBe(0);
    expect(t.historyLines.every(h => h.n === 0)).toBe(true);
    t.turn = 202;
    addHistoryLine(t, 0, 0, 0, 0, 'late');
    historySnapshot(t, w);                                      // past turn 201: nothing, the line stays
    expect(t.history).toHaveLength(1);
    expect(t.historyLines[0]!.n).toBe(1);
  });

  test('a game: the hired heroes are kind 0 at their cities, the round boundary keeps them; saves keep it all', () => {
    const { s, w } = turn1();
    const mirea = cityNamed(s, 'Mirea');
    expect(s.historyLines[0]!.n).toBe(1);
    expect(s.historyLines[0]!.e[0]).toEqual({ kind: 0, a: mirea, b: 0, text: 'Sir Gregor' });
    const r = apply(s, { type: 'endTurn' }, w).state;           // the computer sides' heroes, then turn 2
    expect(r.turn).toBe(2);
    const rec = r.history[r.history.length - 1]!;
    expect(rec.turn).toBe(2);
    expect(rec.lines.some(l => l.side === 0 && l.kind === 0 && l.text === 'Sir Gregor')).toBe(true);
    expect(rec.lines.filter(l => l.kind === 0).length).toBeGreaterThan(1);
    expect(r.historyLines.every(h => h.n === 0 || h.e.slice(0, h.n).every(e => e.kind !== 0 || e.text !== 'Sir Gregor'))).toBe(true);
    const back = decodeSave(encodeSave(r), w);
    expect(back.history).toEqual(r.history);
    expect(back.historyLines).toEqual(r.historyLines);
    const doc = JSON.parse(encodeSave(r)) as { v: number; state: Record<string, unknown> };
    delete doc.state.history; delete doc.state.historyLines;   // a save from before the history
    const old = decodeSave(JSON.stringify(doc), w);
    expect(old.history).toEqual([]);
    expect(old.historyLines).toEqual(blankHistoryLines());
  });

  test('a broken treaty is the breaker\'s kind 8 (FUN_100300e8)', () => {
    const { s } = turn1();
    const t = structuredClone(s);
    t.historyLines = blankHistoryLines();
    breakTreaty(t, 2, 5);
    expect(t.historyLines[2]!.n).toBe(1);
    expect(t.historyLines[2]!.e[0]).toEqual({ kind: 8, a: 2, b: 5, text: '' });
  });

  test('a battle (FUN_1002e7d4): a great win at a city is the attacker\'s kind 5 under its hero, a fallen hero kind 1', () => {
    const { s, w } = turn1();
    const t = structuredClone(s);
    t.historyLines = blankHistoryLines();
    const myre = cityNamed(t, 'Myre'), c = t.cities[myre]!;
    const hero = t.armies.findIndex(a => a.owner === 0 && a.types[0] === 0x1c);
    const name = t.armies[hero]!.name;
    const unit = (rec: number, type: number, hp: number): BattleUnit => ({ rec, slot: 0, type, str: 3, order: 0, value: 3, hp, embarked: false });
    const att = [unit(hero, 0x1c, -1)];
    for (let k = 0; k < 4; k++) att.push(unit(addRecord(t, w, 0, c.x, c.y + 2, [2]), 2, 0));
    const def: BattleUnit[] = [];
    for (let k = 0; k < 4; k++) def.push(unit(addRecord(t, w, 0x0f, c.x, c.y, [2]), 2, -1));
    const b: Battle = { attacker: 0, at: { x: c.x, y: c.y }, city: myre, anchor: { x: c.x, y: c.y }, terr: 10, cls: 0,
      tileOwner: 0x0f, firstDef: def[0]!.rec, defOwner: 0x0f, att, def, kills: [] };
    applyBattle(t, w, b, att.map(u => u.rec));
    expect(t.historyLines[0]!.n).toBe(2);
    expect(t.historyLines[0]!.e).toEqual([{ kind: 5, a: -1, b: myre, text: name }, { kind: 1, a: myre, b: 0, text: name }]);
  });
});
