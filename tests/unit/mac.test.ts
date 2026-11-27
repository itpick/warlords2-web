// The original's playback conversion (src/audio/mac): the Sound Manager's linear 2x upsample
// and the 8-bit DAC's requantization that the effects are played through. The measured fit
// against the original's capture is in the source comment; here the arithmetic is checked.
import { describe, expect, test } from 'vitest';
import { macBuffer, macUpsample } from '../../src/audio/mac';

const level = (v: number) => Math.round(v * 128);

describe('macUpsample (the Sound Manager 8-bit chain)', () => {
  test('doubles the length and keeps the original levels on the even samples', () => {
    const src = Float32Array.from([level(-0.5) / 128, 0, level(0.25) / 128]);
    const out = macUpsample(src);
    expect(out.length).toBe(src.length * 2);
    for (let i = 0; i < src.length; i++) expect(out[i * 2]).toBe(src[i]);
  });
  test('the odd samples are the linear midpoint toward the next one, requantized', () => {
    const src = Float32Array.from([level(-0.5) / 128, level(0.5) / 128]);
    const out = macUpsample(src);
    expect(out[1]).toBeCloseTo(0, 10);           // midpoint of -0.5 and 0.5
  });
  test('the last sample holds (no sample past the end)', () => {
    const src = Float32Array.from([level(0.5) / 128]);
    expect(Array.from(macUpsample(src))).toEqual([level(0.5) / 128, level(0.5) / 128]);
  });
  test('every value is on the 8-bit grid (the DAC word) and clipped to full scale', () => {
    const src = Float32Array.from([-2, -1, 0, 1, 2, 0.3333]);
    const out = macUpsample(src);
    for (const v of out) {
      expect(Math.abs(v * 128 - Math.round(v * 128))).toBeLessThan(1e-6);
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(127 / 128);   // 255 is the largest unsigned code
    }
  });
});

describe('macBuffer', () => {
  test('writes the converted channel at twice the buffer rate', () => {
    const data = Float32Array.from([0, level(0.5) / 128, 0]);
    const made: { ch: Float32Array; len: number; rate: number; count: number }[] = [];
    const ctx = {
      createBuffer(ch: number, len: number, rate: number) {
        const rec = { ch: new Float32Array(len), len, rate, count: ch };
        made.push(rec);
        return { numberOfChannels: ch, length: len, sampleRate: rate, getChannelData: () => rec.ch };
      },
    } as unknown as BaseAudioContext;
    const b = {
      numberOfChannels: 1, length: data.length, sampleRate: 11127,
      getChannelData: () => data,
    } as unknown as AudioBuffer;
    const out = macBuffer(ctx, b);
    expect(made).toHaveLength(1);
    expect(made[0]).toMatchObject({ len: 6, rate: 22254, count: 1 });
    expect(out.length).toBe(6);
    expect(Array.from(made[0]!.ch)).toEqual(Array.from(macUpsample(data)));
  });
  test('a fake buffer without channel data passes through (the unit tests\' fakes)', () => {
    const b = { duration: 0.1 } as unknown as AudioBuffer;
    const ctx = {} as BaseAudioContext;
    expect(macBuffer(ctx, b)).toBe(b);
  });
});