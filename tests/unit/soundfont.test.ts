// The SoundFont bank (src/audio/soundfont.ts, tools/soundfont.py): the stream's sync burst,
// zone choice, pitch, the SF2 volume envelope, and the committed assets/music/sf bank.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import {
  attenuationGain, envelope, findSync, playbackRate, presetKey, regionsFor, syncBurst, velocityGain,
  type BankMeta, type Region,
} from '../../src/audio/soundfont';

const ROOT = join(__dirname, '..', '..');
const meta = JSON.parse(readFileSync(join(ROOT, 'assets', 'music', 'sf', 'gm.json'), 'utf8')) as BankMeta;
const qt = JSON.parse(readFileSync(join(ROOT, 'assets', 'music', 'sf', 'qt.json'), 'utf8')) as BankMeta;
type Song = { parts: { part: number; gm: number; drum: boolean }[]; notes: number[][] };
const songs = Object.values(JSON.parse(readFileSync(join(ROOT, 'assets', 'manifest.json'), 'utf8')).music as Record<string, string>)
  .map(f => JSON.parse(readFileSync(join(ROOT, 'assets', 'music', f), 'utf8')) as Song);

const region = (o: Partial<Region> = {}): Region => ({
  lo: 0, hi: 127, vlo: 0, vhi: 127, s: 0, root: 60, tune: 0, scale: 100, start: 0, end: 1000, loop: [100, 900],
  att: 0, pan: 0, fc: 20000, q: 0, env: [0, 0.01, 0, 1, 100, 0.5], kdecay: 0, khold: 0, excl: 0, ...o,
});

describe('the sync burst', () => {
  test('the same LCG frames as tools/soundfont.py sync_burst (test_soundfont.py pins them)', () => {
    const b = syncBurst(3);
    expect([...b].map(v => +v.toFixed(6))).toEqual([0.155154, -0.195186, 0.174961]);
  });

  test('findSync finds the burst behind a decoder delay, in noise', () => {
    const n = 2048, burst = syncBurst(n);
    const data = new Float32Array(20000);
    let x = 7;
    for (let i = 0; i < data.length; i++) { x = (Math.imul(x, 69069) + 1) >>> 0; data[i] = (x / 2 ** 32 - 0.5) * 0.05; }
    const at = 4410 + 1105;   // LAME's 576 + the decoder's 529
    for (let i = 0; i < n; i++) data[at + i]! += burst[i]! * 0.9;
    expect(findSync(data, burst, 4410, 4410 + 8192)).toBe(at);
    expect(findSync(new Float32Array(20000), burst, 4410, 4410 + 8192)).toBe(-1);   // silence: not found
  });
});

describe('zones and pitch', () => {
  test('a QTMA part -> preset: GM program - 1 on bank 0; a kit (16385 = Standard) on bank 128', () => {
    expect(presetKey(7, false)).toBe('0:6');          // Harpsichord
    expect(presetKey(16385, true)).toBe('128:0');     // Standard Kit
  });

  test('playback rate: an octave over the root doubles; tune cents shift it', () => {
    expect(playbackRate(region(), 72)).toBeCloseTo(2, 10);
    expect(playbackRate(region(), 60)).toBe(1);
    expect(playbackRate(region({ tune: -100 }), 61)).toBeCloseTo(1, 10);
    expect(playbackRate(region({ scale: 0 }), 90)).toBe(1);   // scale tuning 0: every key at the root's pitch
  });

  test('the committed bank answers every part of every tune (Harpsichord F4 at velocity 21, kick 36)', () => {
    const harp = regionsFor(meta, '0:6', 65, 21);
    expect(harp.length).toBeGreaterThan(0);
    for (const r of harp) {
      // the zone's root and tuning put key 65 within a cent of 349.2 Hz
      const [, , srate] = meta.samples[r.s]!;
      expect(srate).toBeGreaterThan(8000);
      expect(Math.abs(1200 * Math.log2(playbackRate(r, 65)) - ((65 - r.root) * r.scale + r.tune))).toBeLessThan(1e-9);
    }
    expect(regionsFor(meta, '128:0', 36, 81).length).toBeGreaterThan(0);
    expect(regionsFor(meta, '0:999', 60, 100)).toEqual([]);
    for (const s of meta.samples) expect(s[0] + s[1]).toBeGreaterThan(0);
  });
});

describe('the committed banks', () => {
  test('every note of every tune has a zone in both banks (QuickTime instruments and GeneralUser GS)', () => {
    for (const bank of [qt, meta]) {
      let n = 0;
      for (const song of songs) {
        for (const [, part, pitch, vel] of song.notes) {
          const p = song.parts.find(q => q.part === part)!;
          expect(regionsFor(bank, presetKey(p.gm, p.drum), Math.round(pitch!), vel!).length, `${p.gm} ${pitch}`).toBeGreaterThan(0);
          n++;
        }
      }
      expect(n).toBeGreaterThan(20000);
    }
  });

  test('the QuickTime bank: native 8-bit samples at their own rates; Harpsichord as the extension has it', () => {
    expect(qt.audio).toBe('qt.wav');
    expect(qt.rate).toBe(22050);
    for (const s of qt.samples) expect(s[3]).toBe(1);
    // ssai 7: keys 0-54 on a sample at 22050 Hz rooted at 48, looped 5506..6686 (its last frame)
    const low = regionsFor(qt, '0:6', 48, 64)[0]!;
    expect([low.lo, low.hi, low.root, low.loop]).toEqual([0, 54, 48, [5506, 6686]]);
    expect(qt.samples[low.s]![2]).toBe(22050);
    // the Standard kit's hi-hats choke each other (exclusion group 1)
    expect([42, 44, 46].map(k => regionsFor(qt, '128:0', k, 100)[0]!.excl)).toEqual([1, 1, 1]);
  });
});

describe('levels and the envelope', () => {
  test('velocity and CC7: 40 log10 (GM); attenuation with the EMU 0.4 factor', () => {
    expect(velocityGain(127)).toBe(1);
    expect(20 * Math.log10(velocityGain(64))).toBeCloseTo(40 * Math.log10(64 / 127), 10);
    expect(20 * Math.log10(attenuationGain(250))).toBeCloseTo(-10, 10);   // 250 cB * 0.4 = 10 dB
  });

  test('attack, hold, dB-linear decay to sustain, release from the level at note off', () => {
    // attack 0.1, hold 0.2, decay 1 s per 100 dB, sustain 200 cB (-20 dB), release 2 s
    const r = region({ env: [0, 0.1, 0.2, 1, 200, 2] });
    const { points, end } = envelope(r, 60, 1, 5, 1);
    expect(points[0]).toEqual([1, 0, 'set']);
    expect(points).toContainEqual([1.1, 1, 'lin']);              // the peak after the attack
    expect(points).toContainEqual([1.3, 1, 'lin']);              // held
    const sus = points.find(p => p[2] === 'exp')!;               // -20 dB after 20% of the decay
    expect(sus[0]).toBeCloseTo(1.5, 10);
    expect(sus[1]).toBeCloseTo(0.1, 10);
    expect(points.at(-2)).toEqual([6, sus[1], 'lin']);           // sustained to note off
    expect(end).toBeCloseTo(6 + 2 * 0.8, 10);                    // 80 dB left to fall at 100 dB per 2 s
    for (let i = 1; i < points.length; i++) expect(points[i]![0]).toBeGreaterThanOrEqual(points[i - 1]![0]);
  });

  test('a note released during its attack releases from where the attack reached', () => {
    const { points } = envelope(region({ env: [0, 1, 0, 1, 0, 0.5] }), 60, 0, 0.25, 1);
    expect(points[1]).toEqual([0.25, 0.25, 'lin']);
    expect(points.at(-1)![2]).toBe('exp');
  });
});
