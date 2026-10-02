import { describe, expect, test } from 'vitest';
import { readFileSync } from 'node:fs';
import { Clut, displayLut, rgb16 } from '../../src/gfx/clut';

const pal: [number, number, number][] = Array.from({ length: 256 }, (_, i) => [i, i, i]);
pal[10] = [0xbb, 0xbb, 0xbb];

describe('Clut', () => {
  test('exact colour maps to its index', () => {
    expect(new Clut(pal).index([0xbb, 0xbb, 0xbb])).toBe(10);
  });
  test('absent colour snaps to the nearest entry', () => {
    const c = new Clut([[0, 0, 0], [100, 100, 100], [255, 255, 255]]);
    expect(c.index([90, 95, 110])).toBe(1);
  });
  test('rgb16 drops the low byte', () => {
    expect(rgb16(0xbbbb, 0x5555, 0xffff)).toEqual([0xbb, 0x55, 0xff]);
  });
});

describe('display gamma', () => {
  test('matches the six greys measured on the emulator (±1)', () => {
    const lut = displayLut();
    const pairs: [number, number][] = [[0xbb, 0xcd], [0x77, 0x96], [0x55, 0x77], [0x88, 0xa5], [0xdd, 0xe7], [0xcc, 0xda]];
    for (const [i, o] of pairs) expect(Math.abs(lut[i]! - o)).toBeLessThanOrEqual(1);
    expect(lut[0]).toBe(0);
    expect(lut[255]).toBe(255);
  });
});

describe('Clut.color2Index (inverse table, 4-bit cells + hidden colours)', () => {
  const game = new Clut(JSON.parse(readFileSync('assets/data/pltt1000.json', 'utf8')));
  test('PICT 3000 red 0x3F lands on the 0x37 entry, not the nearer 0x43', () => {
    expect(game.rgb(game.color2Index([63, 0, 0]))).toEqual([55, 0, 0]);
    expect(game.rgb(game.index([63, 0, 0]))).toEqual([67, 0, 0]);
  });
  test('TxSt 1011 teal (0x12B8,0x88A3,0xD000) is the (0,139,231) entry, as the picker shows', () => {
    expect(game.rgb(game.color2Index([0x12, 0x88, 0xd0]))).toEqual([0, 139, 231]);
  });
  test('a colour hidden in a cell is found: (179,111,31) -> (179,111,30)', () => {
    expect(game.rgb(game.color2Index([179, 111, 31]))).toEqual([179, 111, 30]);
  });
  test('every palette colour maps to itself', () => {
    for (let i = 0; i < 256; i++) expect(game.rgb(game.color2Index(game.rgb(i)))).toEqual(game.rgb(i));
  });
});
