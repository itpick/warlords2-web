# Web full-game video capture, for comparison against the original's recordings

*2026-10-10 — the harness `tests/e2e/record-game.spec.ts` records the web port playing a
scripted Erythea Campaign as one video WITH sound, to be watched against the original's
captures in `warlords2-decompile/.devloop/movies/`.*

## What exists

| file | what it is |
| --- | --- |
| `videos/web-fullgame.mp4` | **the deliverable**: 1024×768 H.264 + AAC, the web port playing the Erythea Campaign from picker to the recorded round count, muxed video + sound |
| `videos/erythea-web-<speed>-<n>r-<timestamp>.mp4` | the same capture under its dated name (the stable name is always the newest) |
| `videos/raw/<timestamp>/page@….webm` | the raw Playwright video (VP8, no audio track) |
| `videos/raw/<timestamp>/audio-NNN.webm` | the raw in-page MediaRecorder audio takes (Opus), tapped off the app's own AudioContext — one per 4-minute span, joined at the mux |
| `videos/raw/<timestamp>/audio.txt` | the takes list ffmpeg's concat demuxer consumes |
| `videos/raw/<timestamp>/manifest.json` | rounds requested/completed, turn reached, battle and AI-turn counters, wall time, mux verdict |
| `videos/raw/<timestamp>/log.txt` | the second-by-second drive log (round, turn, AI cities/armies) |

`videos/` is gitignored (large binaries are not committed); the harness and this doc are.

## The reference recordings (sibling repo)

`warlords2-decompile/.devloop/movies/`, all 1024×768, **video only — no audio track**:

- `orig_fullgame.mp4` — 13042 s (3.6 h), a full original game.
- `orig_wingame.mp4` — 4355 s (1.2 h), an original game played to victory.
- `full_t1_t3_orig.mp4` / `endturns_12_orig.mp4` — short reference cuts (turns 1–3; 12 end
  turns), also as `_remake` and `_sbs` side-by-side cuts from earlier comparisons.
- The decompile's devloop taps audio separately as WAVs in `.devloop/audio/3200` (original)
  and `3201` (remake) — e.g. `end_turn_orig.wav`, `battle_orig_orig.wav`,
  `full_t1_t3_orig.wav` — so the original's *sound* for the same flows is on disk even
  though the mp4s are silent.

## How the capture works

1. **Video** — a dedicated Playwright browser context (viewport exactly 1024×768,
   `recordVideo.size` 1024×768) records the page; `?scale=1` pins the canvas to 1024×768 CSS
   px, so the recording is the game's pixels 1:1. The dev speed/full-screen buttons are hidden
   for the capture (they live in the letterbox at other scales). Playwright video has no audio
   track, hence the tap below.
2. **Audio** — an init script (runs before the app loads) replaces the
   `AudioContext.prototype.destination` getter: every connect the app makes — the sound
   effects (`src/audio`), the helmet voice (`src/audio/voice`) and the background music
   (`src/audio/music`) all go through `ctx.destination` — lands on a tap gain that feeds both
   the real output and a `MediaStreamAudioDestinationNode`. After the first keypress unlocks
   the context (the app inits audio on the first gesture), the harness mutes the speaker
   branch (recording stays silent on the machine) and starts an in-page `MediaRecorder`
   (Opus in WebM) on the tap's stream, restarted every 4 minutes (one long take loses its
   tail in Chromium, see the limits) and the takes are concatenated. The blobs come back in
   4 MB slices at the end.
3. **Drive** — the game is played through the dev hooks (`src/main.ts` `__wl`), the same
   pattern as `tests/e2e/aimove.spec.ts`: `selectScenario('Erythea Campaign')` → Enter (Begin
   Game) → per round `__wl.command(1900)` (Game ▸ End Turn) → a dispatcher that answers every
   waiting phase: the turn banner (click 510,323), the hero offer (click 704,471 = Hire),
   the city-production window (click 720,456 = Done), dialogs and battle windows (any key —
   they are modals), AI turns (waited out). Between End Turns the current side's hero takes
   `WL_STEPS` steps (E/S/W/N circuit) so the video shows movement, fog reveals, sieges and
   human battles. The loop ends at the round count, the wall-clock cap, or the game's end.
4. **Mux** — the video is always **re-encoded, not stream-copied**: a stream copy of the raw
   webm trusts its truncated header duration (a long capture's header says 347 s for 812 s
   of frames — count them with `ffprobe -count_frames`), while the re-encode walks the real
   frame timeline. The audio takes are joined with ffmpeg's concat demuxer (a byte join is
   not decodable past the first take), encoded to AAC 128k, and muxed with the video
   (`-shortest`). `ffprobe` verifies both streams and logs the duration.

### Parameters (env)

| var | default | meaning |
| --- | --- | --- |
| `WL_RECORD=1` | off | opt-in (the normal e2e run skips the test) |
| `WL_ROUNDS` | 60 | End Turn rounds to record |
| `WL_MAX_MINUTES` | 75 | wall-clock cap; the recording stops cleanly at a round boundary |
| `WL_SPEED` | `fast` | `fast` (no waits: banners/battles resolve at once) or `original` (the WAR hold, the kill steps, the AI strip's pacing — the pace the original's recordings show) |
| `WL_SEED` | 7 | the game's seed, pinned for repeatable captures |
| `WL_STEPS` | 6 | hero steps per own turn (0 = stand still) |
| `WL_OUT` | dated name | the output mp4 under `videos/` |

Example — re-record 80 rounds at the original's pacing:

```sh
WL_RECORD=1 WL_ROUNDS=80 WL_SPEED=original WL_MAX_MINUTES=180 \
  npx playwright test tests/e2e/record-game.spec.ts --reporter=line
```

## What the captures hold

Three captures from 2026-10-10, all the Erythea Campaign, seed 7, side 1 (Sirians) vs 7
computer sides, 6 hero steps per own turn; authoritative numbers in each
`videos/raw/<timestamp>/manifest.json`:

| | fast capture | original capture (pre-fix) | **original capture (final)** |
| --- | --- | --- | --- |
| file | `videos/erythea-web-fast-60r-2026-10-10T17-20-52.mp4` | *(raw kept in `videos/raw/2026-10-10T17-26-38`)* | `videos/erythea-web-original-40r-2026-10-10T18-38-20.mp4` (`web-fullgame.mp4`) |
| rounds / turn reached | 60 / turn 61 | 40 / turn 41 | 40 / turn 41 |
| video duration | 88 s | 812 s (13.5 min) | 832 s (13.9 min) |
| wall time to record | 93 s | 828 s | 869 s |
| battle windows shown | 0 (fast skips them) | 47 | 47 |
| AI turn episodes | — (too fast to sample) | 87 | 87 |
| AI cities at the end | 47 (from 7) | 47 (from 7) | 47 (from 7) |
| audio | AAC from the tap, −20 dB mean, full length | first ~347 s only (single-take limit) | **full length** — 4 takes, −29 dB mean, verified 0–832 s |

The player does not play to victory in these captures (the original's `orig_wingame.mp4`
did); the point is a long, comparable record of the turn loop, AI turns, expansion and
battles. The fast capture shows the whole 60-round arc compactly; the original-speed capture
shows the pacing and the battle sequence the original's recordings show.

## Comparison checklist against the original's recordings

Watch `videos/web-fullgame.mp4` next to `orig_fullgame.mp4` (and the short reference cuts),
and the sound against `.devloop/audio/3200/*.wav`. Per item: web / original.

- [ ] **Talking head at Begin Game** — the helmet up on the bare desktop saying "prepare
      thyself" before the first turn banner, the eyes blinking (orig: `full_t1_t3_orig.mp4`
      head; audio `.devloop/audio/3200/orighelm.wav`).
- [ ] **Turn banner** — the splash art, the side name and turn number, the bong as it
      appears (orig: `end_turn_orig.wav`), the click to dismiss.
- [ ] **Turn-strip behaviour** — the computer side's name strip sliding in at the bottom,
      holding while the side moves, sliding out; the view following the moving stack with its
      halo (`__wl.ai.shown` proves the pairing; compare the strip's hold against
      `endturns_12_orig.mp4`).
- [ ] **Hero offer** — the portrait, name field, Male/Female, Hire (the ringed default); the
      web's dispatcher always Hires, the original's player may decline — compare the window
      itself, not the choice.
- [ ] **City production window** — the marble window over a just-founded/producing city at
      the turn start, Done closing it (orig: `sound_erythea_orig.wav` covers the flow).
- [ ] **Expansion** — the computer sides' cities changing hands (the web log's
      `ai cities` count rises), new armies produced, boats when ports allow.
- [ ] **Battle window** — defenders on top, attackers below, shields at the edge, the kill
      booms one by one, the result lines, dismiss (original speed shows the whole sequence;
      fast speed jumps to the result — record with `WL_SPEED=original` for this item). The
      WAR intro over the target tile for a human attacker (orig audio: `battle_orig_orig.wav`).
- [ ] **Sounds present** — turn bong, WAR cry, kill booms, city-captured chord, medal
      RINT18, the voice lines; the web's capture has them on the AAC track, the original's
      reference WAVs in `.devloop/audio/3200/`.
- [ ] **AI turn pacing** — fast speed is the dev build's (no waits); for a fair pacing
      comparison record a second capture with `WL_SPEED=original` and compare against
      `endturns_12_orig.mp4` (551 s for 12 end turns ≈ 46 s/round) and the 3.6 h full game.
- [ ] **Fog / reveal** — stacks revealed as the view follows AI moves (RevealTile), the map
      re-drawn to the state at the next human turn.

## Known limits of the capture

- The player side does not play to victory in these captures; the win flow (victory window,
  the victory sounds) is covered by the unit/e2e suite instead. Extend `WL_ROUNDS` and drive
  the hero at cities to reach one on video later.
- At `WL_SPEED=fast` the WAR hold and the kill-step animation are skipped by design (the
  app's fast mode), and the battle phase never shows — use the original-speed capture (or
  re-record with `WL_SPEED=original`) for those.
- The browser mutes nothing by itself: the tap's speaker branch is disconnected at record
  start, so the capture is silent on the machine while still feeding the recorder.
- The sound differs from the original's in one structural way: the web's music is a General
  MIDI/SoundFont rendering (or the QuickTime instruments) of the original's tunes, not the
  original's MIDI file playback — compare the tunes' structure, not their timbre.
- **Chromium's MediaRecorder stops delivering Opus packets after ~5–6 minutes in one take**
  (the first 828 s original-speed session kept only its first 347 s; a byte join of the takes
  decodes only the first, because each take is its own webm stream with restarted
  timestamps). The harness now restarts the recorder every 4 min and joins the takes with
  ffmpeg's concat demuxer — the final capture's sound runs the full 832 s (verified per
  quarter).
