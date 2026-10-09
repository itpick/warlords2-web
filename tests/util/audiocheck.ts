// Listening without ears: onset times and pitches measured from rendered audio, to compare a
// music render (tests/e2e/music.spec.ts) against the decoded note data.

/** In-place radix-2 FFT (re/im of a power-of-two length). */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j]!, re[i]!]; [im[i], im[j]] = [im[j]!, im[i]!]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q]! * cr - im[q]! * ci, ti = re[q]! * ci + im[q]! * cr;
        re[q] = re[p]! - tr; im[q] = im[p]! - ti; re[p] = re[p]! + tr; im[p] = im[p]! + ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Hann-windowed magnitude spectrum of x[at, at + n). */
export function spectrum(x: Float32Array, at: number, n: number): Float64Array {
  const re = new Float64Array(n), im = new Float64Array(n);
  for (let i = 0; i < n; i++) re[i] = (x[at + i] ?? 0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1)));
  fft(re, im);
  const m = new Float64Array(n / 2 + 1);
  for (let i = 0; i <= n / 2; i++) m[i] = Math.hypot(re[i]!, im[i]!);
  return m;
}

/** Onset times (s): peaks of the positive log-spectral flux over an adaptive threshold. */
export function onsets(x: Float32Array, sr: number, hop = 128, n = 1024): number[] {
  const frames = Math.floor((x.length - n) / hop);
  const flux = new Float64Array(frames);
  let prev: Float64Array | null = null;
  for (let f = 0; f < frames; f++) {
    const s = spectrum(x, f * hop, n);
    for (let i = 0; i < s.length; i++) s[i] = Math.log1p(100 * s[i]!);
    if (prev) { let v = 0; for (let i = 0; i < s.length; i++) v += Math.max(0, s[i]! - prev[i]!); flux[f] = v; }
    prev = s;
  }
  const mean = flux.reduce((a, b) => a + b, 0) / frames;
  const out: number[] = [];
  for (let f = 1; f < frames - 1; f++) {
    let local = 0;
    for (let k = Math.max(0, f - 15); k <= Math.min(frames - 1, f + 15); k++) local += flux[k]!;
    const thr = local / 31 * 1.5 + mean * 0.3;
    if (flux[f]! > thr && flux[f]! >= flux[f - 1]! && flux[f]! > flux[f + 1]!) {
      const t = (f * hop + n / 2) / sr;
      if (!out.length || t - out.at(-1)! > 0.04) out.push(t);
    }
  }
  return out;
}

/** Expected onsets matched one-to-one to the nearest unused detection within `tol` s. */
export function matchOnsets(expected: number[], detected: number[], tol = 0.05): [number, number][] {
  const used = new Set<number>();
  const pairs: [number, number][] = [];
  for (const e of expected) {
    let best = -1;
    for (let i = 0; i < detected.length; i++) {
      if (used.has(i) || Math.abs(detected[i]! - e) > tol) continue;
      if (best < 0 || Math.abs(detected[i]! - e) < Math.abs(detected[best]! - e)) best = i;
    }
    if (best >= 0) { used.add(best); pairs.push([e, detected[best]!]); }
  }
  return pairs;
}

/** Least-squares slope of detected against expected times (1 = the decoded tempo). */
export function slope(pairs: [number, number][]): number {
  const n = pairs.length;
  const mx = pairs.reduce((a, p) => a + p[0], 0) / n, my = pairs.reduce((a, p) => a + p[1], 0) / n;
  let sxy = 0, sxx = 0;
  for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; }
  return sxy / sxx;
}

/** The pitch error (cents) of a note starting at `t` s with fundamental `f0`: the strongest
 *  partial the note adds (the spectrum just after its onset less the one just before), searched
 *  within ±60 cents of f0, 2·f0 and 3·f0, refined by parabolic interpolation; the partial
 *  nearest in cents wins. Null when the note adds nothing there. */
export function pitchError(x: Float32Array, sr: number, t: number, f0: number, n = 8192): number | null {
  const a = Math.round((t + 0.03) * sr), b = Math.round((t - 0.002) * sr) - n;
  if (b < 0 || a + n > x.length) return null;
  const post = spectrum(x, a, n), pre = spectrum(x, b, n);
  const d = post.map((v, i) => Math.max(0, v - pre[i]!));
  const top = d.reduce((m, v) => Math.max(m, v), 0);
  let best: number | null = null;
  for (const h of [1, 2, 3]) {
    const lo = Math.floor(h * f0 * Math.pow(2, -0.6 / 12) * n / sr), hi = Math.ceil(h * f0 * Math.pow(2, 0.6 / 12) * n / sr);
    if (lo < 2 || hi + 1 >= d.length) continue;
    let k = lo;
    for (let i = lo; i <= hi; i++) if (d[i]! > d[k]!) k = i;
    if (d[k]! <= 0 || d[k]! < 1e-3 * top) continue;
    const y0 = Math.log(d[k - 1]! + 1e-12), y1 = Math.log(d[k]! + 1e-12), y2 = Math.log(d[k + 1]! + 1e-12);
    const den = y0 - 2 * y1 + y2;
    const off = den !== 0 ? 0.5 * (y0 - y2) / den : 0;
    const c = 1200 * Math.log2((k + off) * sr / n / h / f0);
    if (best === null || Math.abs(c) < Math.abs(best)) best = c;
  }
  return best;
}
