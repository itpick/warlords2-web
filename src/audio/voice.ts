// The voice channel: the helmet's spoken lines (the original's 'snd ' 1008+ "v*" resources,
// main.c PlayVoice 485-510) on their own SndChannel beside the effects and the music.
//
// The channel differs from the effects' (src/audio PlaySound) in three ways, all main.c:
// - no effects mute: PlaySound returns at sSoundEffects == 0 (main.c:214), PlayVoice only
//   at sSoundMaster == 0 (main.c:491) — the Sound Volumes dialog's two sliders; the web has
//   one master mute (wl.mute) and no effects toggle, so the voice respects only that,
// - no speed gate: PlaySound returns at sGameSpeed >= 3 (main.c:215), PlayVoice does not
//   read the speed: the helmet talks at Instant speed too (HelmetVoice main.c:32018 gates
//   on sSoundMaster alone),
// - one line at a time on the channel: HelmetVoice calls WaitVoiceDone() (main.c:32031,
//   511-523) before every line and SndPlay replaces a busy channel's sound (the SndPlay
//   reference: a new sound on a busy channel stops the old), so a new voice cancels the
//   previous one rather than queueing or overlapping.
//
// Gain: PlayVoice sets amplitude sSoundMaster * 25 (main.c:499-501), the effects' own
// amplitude is sSoundEffects * 25 (main.c:223) which the web renders as 0.7 of full
// (src/audio start); the voice plays at the same 0.7 for one master at full.
import { audioContext, muted, volumes } from './index';
import { macBuffer } from './mac';

/** assets/sounds stems of the voice lines (src/data/assets.ts SOUND_NAMES 1008+). */
export const VOICE = {
  vbegin: '1008-vbegin',       // "Let the war begin!" (Begin Game, main.c:39171)
  vmoment: '1025-vmoment',     // "One moment..." (random-map setup, main.c:8934)
  vquit: '1026-vquit',         // "Farewell" (quit, main.c:40301)
} as const;

export type VoiceName = typeof VOICE[keyof typeof VOICE];

/** The channel's one playing source, and the play that created it (a stale onended may
 *  fire after a newer play cancelled it). */
let playing: { src: AudioBufferSourceNode; gen: number } | null = null;
let generation = 0;

const buffers = new Map<string, AudioBuffer>();

/** The assets directory playVoice fetches from (init's baseUrl; the tests' setContext). */
let base = '/assets';

/** Points the voice at an assets directory (App/main.ts pass the same base as init). */
export function setVoiceBase(baseUrl: string): void {
  base = baseUrl;
}

/** Stops the current line (the channel's SndPlay replacement): one at a time. The awaited
 *  play resolves, as the original's WaitVoiceDone returns when the channel goes idle. */
export function stopVoice(): void {
  if (!playing) return;
  const p = playing;
  playing = null;
  generation++;                        // its onended is stale
  try { p.src.stop(); } catch { /* already stopped */ }
  try { p.src.onended?.(new Event('ended')); } catch { /* a fake source's handler may throw */ }
}

/** Nothing is playing (tests read this; main.c HelmetVoice's !st.scChannelBusy). */
export function voiceBusy(): boolean {
  return playing !== null;
}

/** The line's length in seconds, once its buffer is decoded (the flow sizes the head's
 *  show window from it, HelmetVoice's channel-busy loop); 0 before that. */
export function voiceSeconds(name: VoiceName): number {
  return buffers.get(name)?.duration ?? 0;
}

/** The master mute only (PlayVoice's sSoundMaster == 0 test, main.c:491): the effects'
 *  mute does not exist in the web's model and the speed does not gate the voice. */
export function voiceAudible(): boolean {
  return audioContext() !== null && !muted() && volumes().master > 0;
}

/** PlayVoice (main.c:485): fetch, decode and fire one line, cancelling the previous one.
 *  Resolves when the line ends (HelmetVoice loops until the channel idles), when a later
 *  line cancels it (stopVoice), or at once when nothing can play (no context / muted /
 *  decode failed: a silent helmet like the original's failed GetResource). `load` injects
 *  the decode for tests. */
export async function playVoice(name: VoiceName, load?: (b: string) => Promise<AudioBuffer | null>): Promise<void> {
  stopVoice();
  const ctx = audioContext();
  const gen = ++generation;
  if (!ctx || muted()) return;
  let buf: AudioBuffer | undefined = buffers.get(name);
  if (buf === undefined) {
    const got = await (load ?? defaultLoad)(name);
    if (gen !== generation) return;    // cancelled while loading
    if (got) buffers.set(name, got);   // a failed decode fetches again next time
    buf = got ?? undefined;
  }
  if (!buf || !audioContext() || muted() || volumes().master <= 0 || gen !== generation) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    // PlayVoice's ampCmd: sSoundMaster * 25 of 255 (main.c:499-501) — the master slider
    // alone (the effects' amplitude is the other channel's command, main.c:223)
    g.gain.value = (volumes().master / 10) * 0.7 * (10 / 7);
    src.connect(g).connect(ctx.destination);
    playing = { src, gen };
    const me = gen;
    await new Promise<void>(res => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const done = () => { clearTimeout(timer); if (playing?.gen === me) playing = null; res(); };
      src.onended = done;
      src.start();
      // a suspended or interrupted context (iOS) never ends the line: do not wait on it for ever
      timer = setTimeout(done, (buf.duration || 0) * 1000 + 1500);
    });
  } catch {
    if (playing?.gen === gen) playing = null;
  }
}

async function defaultLoad(name: string): Promise<AudioBuffer | null> {
  const ctx = audioContext();
  if (!ctx) return null;
  try {
    const r = await fetch(`${base}/sounds/${name}.wav`);
    if (!r.ok) return null;
    // the original's conversion, as the effects are played (./mac)
    return macBuffer(ctx, await ctx.decodeAudioData(await r.arrayBuffer()));
  } catch {
    return null;
  }
}

/** Only for tests: forget the decoded lines and the base. */
export function resetVoice(): void {
  stopVoice();
  buffers.clear();
  base = '/assets';
}
