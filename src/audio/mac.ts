// The original's playback chain for sampled sounds, reproduced.
//
// Warlords II's effects are 8-bit 'snd ' resources at 11127 Hz. The Mac Sound Manager did not
// hand them to the DAC at that rate: it converted them to the hardware rate (22254.5 Hz) with
// linear interpolation, then the 8-bit DAC requantized the result. That linear step leaves the
// mirrored image band (5.5-11 kHz for an 11127 Hz source) that a band-limited resampler removes.
//
// A capture of the original (warlords2-decompile/.devloop/audio/3200/end_turn_orig.wav, the
// turn bong) measures it: pitch and duration match the resource exactly (best factor 1.000,
// r=0.99), but the capture carries ~8 dB more energy at 5.5-8 kHz and content up to 11 kHz where
// a clean resample has none. Fitting conversion models against that capture prefers linear
// interpolation + 8-bit requantization (SNR 18.1 dB) over the browser's band-limited resample
// (17.7 dB) or a zero-order hold (16.8 dB).
//
// So the effects are pre-converted here (2x, quantized to the DAC's 8-bit word) and played from a
// buffer at twice the resource's rate. The browser's resampler then has nothing left to smooth
// below 11 kHz, and the original's grit stays. The QuickTime instrument bank is already ~22 kHz
// native (assets/music/sf/qt.json), so the music does not need this step.
//
// The step size matches the stdSH format: 8-bit unsigned with 128 = zero, i.e. 1/128 per level.

/** The DAC's 8-bit word: quantize one sample to the source format's levels. */
function dac8(v: number): number {
  const u = Math.round(v * 128 + 128);
  return (Math.min(255, Math.max(0, u)) - 128) / 128;
}

/** The Sound Manager conversion of one channel: linear-interpolated 2x upsample, then the
 *  8-bit DAC's requantization. Output length is twice the input's. */
export function macUpsample(src: Float32Array): Float32Array {
  const n = src.length, out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    const a = src[i]!;
    out[i * 2] = dac8(a);
    // the midpoint toward the next sample (the last one holds)
    out[i * 2 + 1] = dac8(i + 1 < n ? (a + src[i + 1]!) / 2 : a);
  }
  return out;
}

/** `b` through the original's chain: a buffer at twice its rate, ready to play at 1.0. Returns
 *  `b` unchanged for a context without real channel data (the unit tests' fake buffers). */
export function macBuffer(ctx: BaseAudioContext, b: AudioBuffer): AudioBuffer {
  if (typeof b.getChannelData !== 'function' || typeof ctx.createBuffer !== 'function') return b;
  const out = ctx.createBuffer(b.numberOfChannels, b.length * 2, b.sampleRate * 2);
  for (let c = 0; c < b.numberOfChannels; c++) out.getChannelData(c).set(macUpsample(b.getChannelData(c)));
  return out;
}