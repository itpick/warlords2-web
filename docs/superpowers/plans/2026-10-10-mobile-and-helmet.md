# 10 Oct 2026 — the talking head and the mobile touches

Owner's asks from the first mobile session:

1. **The talking head is part of the original** — not a mobile extra. At Begin
   Game the helmet says "prepare thyself" (VBEGIN, snd 1008): PICT 1050 keyed
   into an 'Rgn ' 1001 silhouette at (357,124), voice plays on a second channel,
   PICT 1051's frames blink the eyes while the voice runs (rows 47/94/47/0,
   158x47 at X+78,Y+246, Dice(1,30,10) ticks per cycle, Wait(2) between frames,
   Wait(6) after). Also VMOMENT (1025, main.c:8934) and VQUIT (1026, 40301).
2. **Mobile: scroll instead of Option-drag** — one-finger scroll moves the map
   (the desktop keeps Option-drag).
3. **Mobile: exact tap targeting** — taps land on the thing under the finger
   (armies/tiles at finger precision; the finger's tolerance handled).
4. **QuickTime music** — DONE: music.ts plays the Tune/Head resources on the
   soundfont (the QuickTime Musical Instruments stand-in).
5. **Mobile: export the game and save it to the local device** — a save/share
   sheet: the .w2save JSON as a downloadable file (Web Share API where present,
   download fallback).
