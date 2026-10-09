# Warlords II Web

An exact replica of Warlords II (Mac, 1995) as a TypeScript browser game. Private repo.

The design is in `docs/superpowers/specs/2026-10-02-warlords2-web-design.md`. The reference implementation and the decompiles live in `itpick/warlords2-decompile`.

Music: the original tunes are decoded from its QuickTime `Tune`/`Head` resources (`npm run assets:music`, which needs ffmpeg) and play on the QuickTime Musical Instruments they were written for (Roland's GM/GS sample set, extracted from the emulator's System Folder into `assets/music/sf/qt.*`), falling back to a cut-down copy of the GeneralUser GS SoundFont v2.0.3 by S. Christian Collins (GeneralUser GS License v2.0, `assets/music/sf/LICENSE.txt`).
