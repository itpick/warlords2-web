// Each city's defence, name, description, income and army production (PPC FUN_100a88d0).
import { Gen } from './gen';
import { nextTo } from './core';
import { cityAt } from './cities';
import { cstr, sprintf, strcpy, unitById, unitSummary, unitTypes, type UnitType } from './citiesUnits';

/** What lies around a city (the original's globals 0x2002c492..0x2002c49a). */
type Around = { water: boolean; c4: boolean; c0: boolean; c5: boolean; c8: boolean };

function around(g: Gen, x: number, y: number): Around {
  const has = (c: number): boolean =>
    nextTo(g, x, y, c) || nextTo(g, x + 1, y, c) || nextTo(g, x, y + 1, c) || nextTo(g, x + 1, y + 1, c);
  // evaluation order does not matter: nextTo only reads
  return { water: has(3), c4: has(4), c0: has(0), c5: has(5), c8: has(8) };
}

/** PPC FUN_100a7804: the city's defence, 0..9 (capitals 9). */
function defence(g: Gen, i: number, a: Around): number {
  if (g.gs.s8(0x1619 + i * 66) !== 15) return 9;
  let v = g.dice(1, 4, -1);
  if (a.water) v += 4;
  if (a.c0) v += 2;
  if (a.c4) v -= 1;
  if (a.c8) v -= 2;
  return Math.max(Math.min(v, 9), 0);
}

/** PPC FUN_100a78f0: the city's name, from the word lists in dat. */
function cityName(g: Gen, i: number, a: Around): void {
  const { dat } = g;
  const parts = g.dice(1, 10, 0) < 7 ? 3 : 2;
  const word = (sides: number, table: number): Uint8Array => cstr(dat.b, table + g.dice(1, sides, -1) * 10);
  const name = [...word(20, 0xa86)];
  if (parts === 3) name.push(...word(20, 0xb4e));
  if (g.dice(1, 10, 0) >= 7) name.push(...word(20, 0xc16));
  else if (a.c8) name.push(...word(10, 0xda6));
  else if (a.c4) name.push(...word(10, 0xcde));
  else if (a.water) name.push(...word(10, 0xd42));
  else if (a.c5) name.push(...word(10, 0xe0a));
  else if (g.dice(1, 10, 0) < 5) name.push(...word(10, 0xe6e));
  else name.push(...word(20, 0xc16));
  strcpy(g.gs, 0x1608 + i * 66, Uint8Array.from(name));
}

/** PPC FUN_100a7c1c: name, income and description. */
function describeCity(g: Gen, i: number, def: number, a: Around): void {
  const { dat, gs } = g;
  cityName(g, i, a);
  gs.set16(0x162e + i * 66, def * 2 + g.dice(1, 8, 0) + 14);
  const clamp9 = (v: number): number => Math.max(Math.min(v, 9), 0);
  const size = clamp9(g.dice(1, 3, def - 2)), kind = clamp9(g.dice(1, 3, def - 2));

  let t1: number, t2: number, t3: number;
  const pick = (table: number): number => table + g.dice(1, 10, -1) * 16;
  if ((a.c4 || a.c8 || a.c5) && g.dice(1, 100, 0) < 80) {
    const r = a.c8 ? g.dice(1, 2, 7) : a.c5 ? g.dice(1, 4, 3) : g.dice(1, 4, -1);
    t1 = pick(0x12e8);
    t2 = pick(0x1388);
    t3 = 0x1428 + r * 16;
  } else if (g.dice(1, 100, 0) < 50) {
    t1 = pick(0x16a8); t2 = pick(0x1748); t3 = pick(0x17e8);
  } else {
    t1 = pick(0x14c8); t2 = pick(0x1568); t3 = pick(0x1608);
  }
  const s = g.dice(1, 3, -1);
  const str = (o: number): Uint8Array => cstr(dat.b, o);
  const text = sprintf('#%03d|%s is a %s|%s, %s|%s %s|\r', i, cstr(gs.b, 0x1608 + i * 66),
    str(0x1068 + size * 48 + s * 16), str(0x1248 + kind * 16), str(t1), str(t2), str(t3));
  strcpy(dat, 0x1f56 + dat.s16(0x1064), text);
  dat.set16(0x1064, dat.s16(0x1064) + text.length);
}

/** Puts an army type in a city's production slot: id and the type's four numbers. */
function setSlot(g: Gen, i: number, slot: number, id: number, v1: number, v2: number, v0: number, v3: number): void {
  const o = i * 66 + slot;
  g.gs.set8(0x161a + o, id);
  g.gs.set8(0x161e + o, v1);
  g.gs.set8(0x162a + o, v2);
  g.gs.set8(0x1622 + o, v0);
  g.gs.set8(0x1626 + o, v3);
}

/** PPC FUN_100a7fe0: which armies the city can produce. dat +0x1d82 is a list of 29 entries of
 *  16 bytes: army id, chance out of 10, home land, kind, and the type's numbers. */
function production(g: Gen, i: number, def: number, a: Around, units: UnitType[], info: Int8Array[], anyType: boolean): void {
  const { dat, gs } = g;
  const sector = Math.trunc((gs.s16(0x1606 + i * 66) * 2) / 156) * 4 + Math.trunc((gs.s16(0x1604 + i * 66) * 4) / 112);
  let want = (def >> 1) + g.dice(1, 4, -1);
  let count = 0;
  if (a.c4) want++;
  if (a.c5) want++;
  want = Math.max(Math.min(want, 4), 0);

  for (let k = 0; k < 29; k++) {
    const e = 0x1d82 + k * 16, u = unitById(units, dat.s16(e));
    if (!u) continue;
    dat.set16(e + 10, u.v[1]!);
    dat.set16(e + 8, u.v[0]!);
    dat.set16(e + 12, u.v[2]!);
    dat.set16(e + 14, u.v[3]!);
  }
  const add = (e: number): void => {
    setSlot(g, i, count, dat.s16(e), dat.s16(e + 10), dat.s16(e + 12), dat.s16(e + 8), dat.s16(e + 14));
    count++;
  };
  const atHome = (e: number): boolean => dat.s16(e + 4) === dat.s16(0x1d72 + sector * 2);
  const suits = (e: number): boolean => {
    const kind = dat.s16(e + 6);
    return kind === 7 || (kind === 4 && a.c4) || (kind === 5 && a.c5);
  };

  for (let k = 0; k < 29 && count < want; k++) {
    const e = 0x1d82 + k * 16, id = dat.s16(e);
    if (!anyType && info[id]![4] !== 0) continue;
    if (g.dice(1, 10, -1) >= dat.s16(e + 2)) continue;
    let ok = suits(e) || (dat.s16(e + 6) === 3 && a.water) || atHome(e);
    if (id === 5 && !a.water) ok = false;
    if (ok) add(e);
  }
  if (count === 0) add(0x1d82);
  if (def > 6 && g.dice(1, 10, -1) < 5 && count <= 3) {
    for (let j = 0; j < count; j++) {
      if (info[gs.s8(0x161a + i * 66 + j)]![0] !== 0) { want = count; break; }
    }
    for (let k = 0; k < 29 && count < want; k++) {
      const e = 0x1d82 + k * 16, id = dat.s16(e);
      if (info[id]![0] !== 0 && info[id]![4] === 0 && (atHome(e) || suits(e))) { add(e); break; }
    }
  }
  for (let j = count; j < 4; j++) gs.set8(0x161a + i * 66 + j, -1);
}

/** PPC FUN_100a85f8: two or three of the special army types in random cities with a free slot. */
function specialArmies(g: Gen, units: UnitType[], info: Int8Array[]): void {
  let n = g.dice(2, 3, 0), rec: UnitType | undefined;
  for (let tries = 0; n > 0 && tries < 100; tries++) {
    const c = g.dice(1, g.gs.s16(0x1602), -1);
    let used = 0;
    for (let k = 0; k < 4; k++) if (g.gs.s8(0x161a + c * 66 + k) >= 0) used++;
    if (used >= 4) continue;
    const id = specialType(g, info);
    rec = unitById(units, id) ?? rec!;
    setSlot(g, c, used, id, rec.v[1]!, rec.v[2]!, rec.v[0]!, rec.v[3]!);
    n--;
  }
}

/** PPC FUN_10032d4c: a random army type among those flagged in summary byte 4. */
function specialType(g: Gen, info: Int8Array[]): number {
  const special: number[] = [];
  for (let i = 0; i < 28; i++) if (info[i]![4] !== 0) special.push(i);
  return special[g.dice(1, special.length, -1)] ?? 25;
}

/** PPC FUN_100a8724: every capital gets a strong ordinary army type in its last free slot. */
function capitalArmies(g: Gen, units: UnitType[], info: Int8Array[]): void {
  const { gs } = g;
  for (let side = 0; side < 8; side++) {
    const c = cityAt(g, gs.s16(0x18a + side * 20), gs.s16(0x18c + side * 20));
    if (c < 0) continue;
    let slot = 3;
    while (slot >= 0 && gs.s8(0x161a + c * 66 + slot) >= 0) slot--;
    if (slot < 0) slot = 3;
    for (let tries = 0; tries < 40;) {
      const id = g.dice(1, 28, -1);
      if (id === 5 || info[id]![4] !== 0) continue;
      tries++;
      if ([0, 1, 2, 3].some(k => gs.s8(0x161a + c * 66 + k) === id)) continue;
      if (unitById(units, id)!.v[0]! < 5) continue;
      if (tries < 40) gs.set8(0x161a + c * 66 + slot, id);
      break;
    }
  }
}

/** PPC FUN_100a88d0: defence, names, income and production of every city, then the capitals'
 *  extra army. `anyType` is the original's global at 0x2000c5fa (0 in a normal game): it lets any
 *  city build the special army types and scatters a few of them. */
export function cityDefenceAndProduction(g: Gen, anyType = false): void {
  const units = unitTypes(g), info = unitSummary(units);
  for (let i = 0; i < g.gs.s16(0x1602); i++) {
    const a = around(g, g.gs.s16(0x1604 + i * 66), g.gs.s16(0x1606 + i * 66));
    const def = defence(g, i, a);
    describeCity(g, i, def, a);
    production(g, i, def, a, units, info, anyType);
  }
  if (anyType) specialArmies(g, units, info);
  capitalArmies(g, units, info);
}
