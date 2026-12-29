// The "Startup movie" the original plays at launch, before the title music and the scenario list
// (main.c "Startup Movie": centred on the screen, a mouse press or a key ends it). tools/movie.py
// makes the picture (movie/intro.mp4) and its tune (movie/intro-music.json).
//
// A browser plays sound only after the player has touched the page. The picture has no sound
// track, so it starts at once; a touch then plays it again from the start with its tune (and
// unlocks the game's audio). Where even a silent start is refused (iOS Low Power Mode), it waits
// for the touch on its first frame.
import { audioContext } from '../audio';
import { musicEnabled, playSong, preloadBank, stopSong, type Song } from '../audio/music';

export function playIntro(base: string, touch: boolean): Promise<void> {
  const box = document.createElement('div');
  box.id = 'intro';
  box.style.cssText = 'position:fixed;inset:0;z-index:1000;background:#000;display:flex;align-items:center;'
    + 'justify-content:center;cursor:pointer;touch-action:none;user-select:none';
  const video = document.createElement('video');
  video.src = `${base}/movie/intro.mp4#t=0.001`;       // #t makes Safari show the first frame
  video.preload = 'auto';
  video.playsInline = true;
  video.muted = true;
  video.style.cssText = 'width:100%;height:100%;object-fit:contain;pointer-events:none';
  const tap = touch ? 'Tap' : 'Click';
  const hint = document.createElement('div');
  hint.textContent = `${tap} to start`;
  hint.style.cssText = 'position:absolute;bottom:8%;left:50%;transform:translateX(-50%);padding:10px 24px;'
    + 'background:rgba(0,0,0,.75);color:#f4e8c8;border:1px solid #f4e8c8;border-radius:6px;font:18px Georgia,serif;white-space:nowrap';
  const skip = document.createElement('button');
  skip.type = 'button';
  skip.textContent = 'Skip';
  skip.style.cssText = 'position:absolute;top:max(12px,env(safe-area-inset-top));right:max(12px,env(safe-area-inset-right));'
    + 'padding:8px 18px;background:rgba(0,0,0,.75);color:#f4e8c8;border:1px solid #f4e8c8;border-radius:6px;font:16px Georgia,serif';
  box.append(video, hint, skip);
  document.body.append(box);

  preloadBank();
  const tune: Promise<Song | null> = fetch(`${base}/movie/intro-music.json`)
    .then(r => (r.ok ? r.json() as Promise<Song> : null)).catch(() => null);

  return new Promise(resolve => {
    let sound = false, done = false;
    const finish = () => {
      if (done) return;
      done = true;
      window.removeEventListener('keydown', onKey, true);
      video.pause();
      stopSong();
      box.remove();
      resolve();
    };
    const press = () => {
      if (sound) { finish(); return; }
      sound = true;
      hint.hidden = true;
      void audioContext()?.resume();                    // inside the gesture
      video.currentTime = 0;
      video.play().then(() => tune).then(song => {
        if (song && !done && musicEnabled()) void playSong(song);
      }).catch(finish);
    };
    video.play().then(
      () => { if (!sound) hint.textContent = `${tap} for sound`; },
      () => {},                                          // refused: "to start" stands
    );
    const onKey = (e: KeyboardEvent) => { e.preventDefault(); e.stopPropagation(); if (!e.repeat) press(); };
    window.addEventListener('keydown', onKey, true);
    skip.addEventListener('pointerup', e => { e.preventDefault(); e.stopPropagation(); finish(); });
    box.addEventListener('pointerup', e => { e.preventDefault(); e.stopPropagation(); press(); });
    video.addEventListener('ended', finish);
    video.addEventListener('error', finish);             // no movie: straight to the game
  });
}
