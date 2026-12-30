// Browser entry: loads the assets, runs the App on the game canvas at the largest uniform
// scale that fits the window, maps pointer and keys into game coordinates, and offers full
// screen. Wide mode (docs/superpowers/plans/2026-10-10-wide-mode.md): the canvas is the
// viewport's size (a fresh App.setViewport on resize; ?scale=N pins classic 1024x768 for the
// pixel-pinned e2e suite), the letterbox hosts the zoom and the Wide/Classic toggles, and the
// map zooms with +/-, ctrl+wheel or a two-finger pinch (src/ui/touch.ts's second finger).
import { VERSION } from './ui/version';
import { watchForUpdate } from './ui/update';
import { openMenuSheet } from './ui/menusheet';
import { loadAssets } from './data/assets';
import { audioContext, init as initAudio } from './audio';
import { musicStatus, setMusicEnabled } from './audio/music';
import { voiceBusy, setVoiceBase, VOICE } from './audio/voice';
import { displayLut } from './gfx/clut';
import { present } from './gfx/present';
import { App, fitScale, focusView, toGame, touchDesktop, SCREEN_W, SCREEN_H } from './ui/app';
import { IdbSaveStore } from './idbstore';
import { setSpeed, speed, type Speed } from './ui/speed';
import { setWide, setZoomLevel, wideOn, zoomLevelSaved, type ZoomLevel } from './ui/game/wide';
import { playIntro } from './ui/intro';
import type { Mods, MouseEv } from './ui/events';
import { setTrackpad, touchDevice, trackpadOn } from './ui/mobile';

const canvas = document.getElementById('screen') as HTMLCanvasElement;
const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
ctx.fillStyle = '#000';
ctx.fillRect(0, 0, SCREEN_W, SCREEN_H);
const fsButton = document.getElementById('fullscreen') as HTMLButtonElement | null;const params = new URLSearchParams(location.search);
/** ?scale=N pins an integer scale (tests); otherwise the largest uniform scale that fits.
 *  A pinned scale keeps the classic 1024x768 desktop (the pixel-pinned e2e suite drives it). */
const pinnedScale = Number(params.get('scale')) || 0;
/** Wide mode: the saved choice (?wide= wins for the page load), with a pinned scale forcing
 *  classic — the tests' coordinates assume the original's fixed screen. */
const wide = pinnedScale > 0 ? false : wideOn();
/** The app once boot() made it (rescale and the letterbox buttons act through it; null before). */
let appRef: App | null = null;
let scale = 1;
/** The whole desktop's scale; `scale` differs while the touch view is zoomed on a window. */
let baseScale = 1;
let focused = '';
/** The trackpad mode's pointer picture (the canvas has no CSS cursor under a finger). */
const fingerPointer = document.createElement('img');
fingerPointer.id = 'pointer';
fingerPointer.hidden = true;
let hot = { x: 0, y: 0 };

/** Touch devices: zoom in on the front dialog (the ⋯ button shows the whole desktop instead). */
function applyFocus(): void {
  const app = appRef;
  if (!app || !touchDevice()) return;
  const win = document.body.classList.contains('more') ? null : app.focusRect();
  const key = `${win ? [win.left, win.top, win.right, win.bottom] : 'all'} ${window.innerWidth}x${window.innerHeight}`;
  if (key === focused) return;
  focused = key;
  const desk = { w: canvas.width, h: canvas.height }, view = { w: window.innerWidth, h: window.innerHeight };
  const f = win ? focusView(win, desk, view) : { scale: baseScale, x: view.w / 2, y: view.h / 2 };
  scale = f.scale;
  Object.assign(canvas.style, { width: `${desk.w * scale}px`, height: `${desk.h * scale}px`, left: `${f.x}px`, top: `${f.y}px` });
  app.pointerArea = win ? { x: win.left, y: win.top, width: win.right - win.left, height: win.bottom - win.top } : null;
  const p = app.touch.pointer, a = app.pointerArea;
  if (p && a) app.touch.pointer = { x: Math.max(a.x, Math.min(a.x + a.width - 1, p.x)), y: Math.max(a.y, Math.min(a.y + a.height - 1, p.y)) };
}


/** Puts the trackpad pointer picture where the game's pointer is. */
function placePointer(): void {
  const p = appRef?.trackpad ? appRef.touch.pointer : null;
  fingerPointer.hidden = !p;
  if (!p) return;
  const r = canvas.getBoundingClientRect();
  const x = r.left + p.x * scale;
  const y = r.top + p.y * scale;
  fingerPointer.style.transformOrigin = `${hot.x}px ${hot.y}px`;
  fingerPointer.style.transform = `translate(${x - hot.x}px, ${y - hot.y}px)`;
}
const wrap = document.getElementById('wrap') as HTMLElement | null;

/** In a game the touch buttons live in the docked column beside the minimap, where they cover
 *  nothing; on the other screens (and over a zoomed-in dialog) they keep their corner. */
function placeTouchBox(): void {
  const box = document.getElementById('touch');
  if (!box) return;
  const L = appRef?.game?.ctl.layout;
  const docked = !!L?.dock && !appRef!.focusRect();
  box.classList.toggle('docked', docked);
  if (!docked) { box.removeAttribute('style'); return; }
  const d = L!.buttons!, r = canvas.getBoundingClientRect(), top = d.top;
  const gx = (d.left + d.right) / 2, gy = (d.top + d.bottom) / 2;
  const x = r.left + gx * scale;
  const y = r.top + gy * scale;
  Object.assign(box.style, {
    left: `${x}px`, top: `${y}px`, width: `${(d.right - d.left) * scale}px`, height: `${(d.bottom - top) * scale}px`,
    transform: 'translate(-50%,-50%)',
  });
}

/** The game desktop's size: the viewport in wide mode, 1024x768 classic (the CSS px the
 *  canvas covers at scale 1; ?wide= / wl.wide decide, a pinned scale forces classic). */
function desktopSize(): { w: number; h: number } {
  if (!wide) return { w: SCREEN_W, h: SCREEN_H };
  const v = { w: window.innerWidth, h: window.innerHeight };
  if (touchDevice()) return touchDesktop(v.w, v.h);
  // before a game the screens keep their places on the 1024x768 desktop, which sits in the middle
  if (!appRef?.game) return { w: SCREEN_W, h: SCREEN_H };
  return { w: Math.max(SCREEN_W, v.w), h: Math.max(SCREEN_H, v.h) };
}

/** Dev speed toggle and Full screen sit in the letterbox, never on the game canvas. */
function layoutChrome() {
  const { w: dw, h: dh } = desktopSize();
  const mx = Math.max(0, (window.innerWidth - dw * scale) / 2);
  const my = Math.max(0, (window.innerHeight - dh * scale) / 2);
  const gap = 6;
  const place = (el: HTMLElement | null, side: 'left' | 'right') => {
    if (!el) return;
    const w = el.offsetWidth, h = el.offsetHeight;
    el.style.top = 'auto';
    el.style.left = 'auto';
    el.style.right = 'auto';
    el.style.bottom = 'auto';
    // Bottom bar when it can hold the control; otherwise the side pillar (the thicker bar if neither fits).
    if (h + gap <= my || (w + gap > mx && my >= mx)) {
      el.style.bottom = `${gap}px`;
      el.style.setProperty(side, `${gap}px`);
    } else {
      el.style.setProperty(side, `${gap}px`);
      el.style.bottom = `${my + gap}px`;
    }
  };
  place(fsButton, 'right');
  place(document.getElementById('speed'), 'left');
  place(document.getElementById('wide'), 'left');
  // the zoom/wide box stacks above the speed box when both landed on the left pillar
  const sp = document.getElementById('speed'), wd = document.getElementById('wide');
  if (sp && wd) {
    const sr = sp.getBoundingClientRect(), wr = wd.getBoundingClientRect();
    if (sr.left === wr.left && !(wr.bottom < sr.top || sr.bottom < wr.top)) {
      wd.style.bottom = `${parseFloat(wd.style.bottom || '6') + (sr.bottom <= wr.bottom ? sr.height + 3 : 0)}px`;
    }
  }
}
/** The window's size the canvas was last fitted to. */
let sizedFor = '';
function rescale() {
  sizedFor = `${window.innerWidth}x${window.innerHeight}`;
  const { w: dw, h: dh } = desktopSize();
  const v = { w: window.innerWidth, h: window.innerHeight };
  const fit = fitScale(v.w, v.h, dw, dh);
  // that centred pre-game screen is not blown up past the size the game will be shown at
  scale = pinnedScale > 0 ? Math.trunc(pinnedScale) : wide && !touchDevice() ? Math.min(1, fit) : fit;
  baseScale = scale;
  focused = '';
  canvas.width = dw; canvas.height = dh;
  canvas.style.width = `${dw * scale}px`;
  canvas.style.height = `${dh * scale}px`;
  // Unpinned fit stays inside the window. A pinned test scale may be larger, so it can still scroll.
  if (wrap) wrap.style.overflow = pinnedScale > 0 ? 'auto' : 'hidden';
  if (fsButton) fsButton.hidden = !!document.fullscreenElement;
  appRef?.setViewport(dw, dh);
  applyFocus();
  layoutChrome();
  placePointer();
  placeTouchBox();
}
function toggleFullScreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen().catch(() => {});
}
rescale();
window.addEventListener('resize', rescale);
document.addEventListener('fullscreenchange', rescale);
fsButton?.addEventListener('click', toggleFullScreen);

/** The letterbox's zoom/wide buttons repaint through this (set by mountWideToggle below). */
let widePaint: () => void = () => {};

mountSpeedToggle();
mountWideToggle();
if (touchDevice()) mountTouchToggle();

/** Touch devices: trackpad or direct touch, the menu and full screen. */
function mountTouchToggle(): void {
  const box = document.createElement('div');
  box.id = 'touch';
  const pad = document.createElement('button');
  pad.type = 'button';
  const paint = () => {
    pad.textContent = trackpadOn() ? 'Trackpad' : 'Touch';
  };
  pad.addEventListener('click', () => {
    setTrackpad(!trackpadOn());
    if (appRef) appRef.trackpad = trackpadOn();
    paint(); placePointer();
  });
  paint();
  // the zoom and speed boxes would cover the map on a phone: behind a button
  const more = document.createElement('button');
  more.type = 'button';
  more.textContent = '⋯';
  more.title = more.ariaLabel = 'Menu';
  // the sheet's Settings tab: the speed and zoom controls (the desktop's corner buttons, hidden
  // here) and the close-up of dialogs
  // full screen, unless opened from the home screen (already without the browser's bars)
  const fullScreen = window.matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches ? [] : [{
    text: 'Full screen', on: !!document.fullscreenElement,
    // Safari on iPhone has no page full screen
    run: () => {
      if ('requestFullscreen' in document.documentElement) toggleFullScreen();
      else window.alert('For full screen on iPhone: tap Share, then "Add to Home Screen", and open Warlords II from its icon.');
    },
  }];
  const settings = () => [
    ...fullScreen,
    ...Array.from(document.querySelectorAll<HTMLButtonElement>('#speed button, #wide button'), b => (
      { text: b.textContent ?? '', on: b.getAttribute('aria-pressed') === 'true', run: () => b.click() })),
    {
      text: 'Show whole screen', on: document.body.classList.contains('more'),
      run: () => { document.body.classList.toggle('more'); layoutChrome(); applyFocus(); placePointer(); placeTouchBox(); },
    },
  ];
  more.addEventListener('click', () => {
    if (appRef) openMenuSheet(appRef, settings());
  });
  document.body.classList.add('touch');
  // a pinch is the game's, never Safari's page zoom (iOS ignores user-scalable=no)
  document.addEventListener('gesturestart', e => e.preventDefault(), { passive: false });
  box.append(pad, more);
  document.body.append(box, fingerPointer);
}

/** The zoom control (the plan's ask 6) next to the speed toggle: +, − and reset, persisted in
 *  wl.zoom (src/ui/game/wide.ts); the +/− keys and ctrl+wheel do the same on the game. */
function mountWideToggle(): void {
  const box = document.createElement('div');
  box.id = 'wide';
  const zoomOut = document.createElement('button');
  const zoomIn = document.createElement('button');
  const zoomFit = document.createElement('button');
  const wideBtn = document.createElement('button');
  zoomOut.type = zoomIn.type = zoomFit.type = wideBtn.type = 'button';
  zoomOut.textContent = 'Zoom −';
  zoomIn.textContent = 'Zoom +';
  zoomFit.textContent = 'Zoom 1:1';
  zoomOut.title = zoomOut.ariaLabel = 'Zoom the map out (also the − key): 40 → 30 → 20 px tiles';
  zoomIn.title = zoomIn.ariaLabel = 'Zoom the map in (also the + key): 20 → 30 → 40 px tiles';
  zoomFit.title = zoomFit.ariaLabel = 'Reset the map zoom to the original\'s 40 px tiles';
  wideBtn.title = wideBtn.ariaLabel = 'Wide screen: the windows fill the browser window (Classic keeps the original\'s 1024x768)';
  // mousedown preventDefault keeps focus on the game (Space/Enter must not activate the buttons)
  for (const b of [zoomOut, zoomIn, zoomFit, wideBtn]) b.addEventListener('mousedown', e => e.preventDefault());
  zoomOut.addEventListener('click', () => { appRef?.zoomStep(-1); paint(); });
  zoomIn.addEventListener('click', () => { appRef?.zoomStep(1); paint(); });
  zoomFit.addEventListener('click', () => { appRef?.setZoom(1); paint(); });
  wideBtn.addEventListener('click', () => {
    setWide(!wideOn());   // the choice persists; a reload brings the other geometry up
    location.reload();
  });
  const paint = () => {
    const z = appRef?.zoom ?? 1;
    zoomIn.setAttribute('aria-pressed', z > 1 ? 'true' : 'false');
    zoomOut.setAttribute('aria-pressed', z > 1 ? 'true' : 'false');
    zoomFit.setAttribute('aria-pressed', z === 1 ? 'true' : 'false');
    wideBtn.setAttribute('aria-pressed', wide ? 'true' : 'false');
    wideBtn.textContent = wide ? 'Wide screen' : 'Classic screen';
  };
  // the app does not exist yet (mount runs before boot): the paint polls nothing — the buttons
  // act through appRef once boot() sets it, and paint() runs again on every zoom change below
  for (const b of [zoomOut, zoomIn, zoomFit, wideBtn]) box.appendChild(b);
  paint();
  document.body.appendChild(box);
  layoutChrome();
  widePaint = paint;
}

/** Two labelled buttons in the letterbox, outside the game port. */
function mountSpeedToggle(): void {
  const box = document.createElement('div');
  box.id = 'speed';
  const modes: Speed[] = ['original', 'quick', 'fast'];
  const labels: Record<Speed, [string, string]> = {
    original: ['Original speed', 'Original pacing, including the WAR hold'],
    quick: ['Fast speed', 'Armies walk at the original pace; battles and the turns between sides are quicker'],
    fast: ['Faster speed', 'Skip the waits and animations'],
  };
  const buttons = new Map<Speed, HTMLButtonElement>();
  const paint = () => {
    const cur = speed();
    for (const [mode, b] of buttons) b.setAttribute('aria-pressed', mode === cur ? 'true' : 'false');
  };
  for (const mode of modes) {
    const b = document.createElement('button');
    b.type = 'button';
    [b.textContent, b.title] = labels[mode];
    // mousedown preventDefault keeps focus on the game (Space/Enter must not activate the button)
    b.addEventListener('mousedown', e => e.preventDefault());
    b.addEventListener('click', () => { setSpeed(mode); paint(); });
    buttons.set(mode, b);
    box.appendChild(b);
  }
  paint();
  document.body.appendChild(box);
  layoutChrome();
}

const SKIP_INTRO = 'wl.skipIntro';

async function boot() {
  const assets = await loadAssets(`${import.meta.env.BASE_URL}assets`);
  setVoiceBase(`${import.meta.env.BASE_URL}assets`);   // the voice fetches from the same tree
  // ?seed=N pins the game's seed (development builds only); otherwise the clock (App.macSeed)
  const seedParam = import.meta.env.DEV ? params.get('seed') : null;
  const app = new App(assets, {
    store: new IdbSaveStore(),
    ...(seedParam !== null && /^\d+$/.test(seedParam) ? { seed: Number(seedParam) & 0x7fffffff } : {}),
  });
  appRef = app;
  app.onGameStart = () => rescale();
  app.trackpad = trackpadOn();
  app.docked = touchDevice();
  app.zoom = zoomLevelSaved(touchDevice() ? 0 : 1);   // a phone's map starts at 1.25x   // the persisted zoom (wl.zoom) before any game starts
  const size = desktopSize();
  app.setViewport(size.w, size.h);
  widePaint();
  const lut = displayLut();
  // the release, in the corner of the scenario picker (in a game it heads the ⋯ sheet)
  const release = document.createElement('div');
  release.id = 'version';
  release.textContent = `version ${VERSION}`;
  document.body.appendChild(release);
  const frame = () => { app.render(); present(app.port, ctx, lut); applyFocus(); placePointer(); placeTouchBox(); release.hidden = app.drawnName !== 'picker'; };
  let pending = false;
  app.onInvalidate = () => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; frame(); });
  };

  // crsr ids -> CSS cursors (16x16 PNG data URLs with their hotspots, made once per id); the
  // game's arrow (crsr 1000) when the map shows none. At scales above 1 the CSS cursor stays
  // 16x16 (browsers do not scale cursor images): a known gap.
  const cursorCss = new Map<number, string>();
  const cssFor = (id: number): string => {
    const k = id >= 1000 ? id : 1000;
    let css = cursorCss.get(k);
    if (css === undefined) {
      try {
        const c = assets.cursor(k), cv = document.createElement('canvas');
        cv.width = c.image.width; cv.height = c.image.height;
        cv.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(c.image.rgba), c.image.width, c.image.height), 0, 0);
        css = `url(${cv.toDataURL()}) ${c.hotX} ${c.hotY}, auto`;
      } catch { css = 'auto'; }
      cursorCss.set(k, css);
    }
    return css;
  };
  app.onError = showError;
  app.onCursor = id => {
    const css = cssFor(id);
    canvas.style.cursor = css;
    const m = /^url\((.*)\) (\d+) (\d+), auto$/.exec(css);
    if (m) { fingerPointer.src = m[1]!; hot = { x: Number(m[2]), y: Number(m[3]) }; placePointer(); }
  };
  app.onCursor(-1);

  // The selected stack's halo (PICT 1002, 4 frames; main.c sHaloFrame) advances every 6 ticks
  // while a stack is selected, in every speed mode (M2 preflight P18).
  setInterval(() => {
    const ctl = app.game?.ctl;
    if (!ctl?.selection) return;
    ctl.haloFrame = (ctl.haloFrame + 1) & 3;
    app.onInvalidate();
  }, 100);

  // The idle pass (MacApp DoSetCursor; PPC FUN_10083144): the map cursor follows a changed
  // selection, a finished move or a new turn with the pointer at rest, as the original's
  // cursor is recomputed on every idle, not only on mouse motion.
  // and a phone mid-rotation can report a half-turned screen with no later event, so the size
  // and the places of the page's buttons are checked here too
  setInterval(() => {
    app.idle();
    if (!touchDevice()) return;
    if (sizedFor !== `${window.innerWidth}x${window.innerHeight}`) { rescale(); app.onInvalidate(); }
    placeTouchBox(); placePointer();
    if (!app.takesText()) document.getElementById('keys')?.blur();   // the box has closed
  }, 50);

  canvas.style.touchAction = 'none';   // pointer events, not browser panning/zooming, on the desktop
  // Audio needs a user gesture before browsers allow it: the first click or key unlocks
  // the sound context (src/audio). Later gestures are cheap no-ops.
  const audioInit = (): void => {
    initAudio(`${import.meta.env.BASE_URL}assets`);
    window.removeEventListener('pointerdown', audioInit, true);
    window.removeEventListener('keydown', audioInit, true);
  };
  window.addEventListener('pointerdown', audioInit, true);
  window.addEventListener('keydown', audioInit, true);
  const mods = (e: MouseEvent | KeyboardEvent): Mods => ({ shift: e.shiftKey, option: e.altKey, command: e.metaKey || e.ctrlKey });
  const at = (e: PointerEvent): MouseEv => ({ ...toGame(e.clientX, e.clientY, canvas.getBoundingClientRect(), scale), mods: mods(e), when: e.timeStamp });
  canvas.addEventListener('pointerdown', e => {
    if (e.button !== 0 || e.pointerType === 'touch') return;   // touch goes to the adapter below
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    // 'beep': a press outside the modal window — the Mac's SysBeep, hooked up with sound (M5)
    app.mouseDown(at(e));
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch') return;   // a touch drag pans; the cursor does not follow (ui/touch.ts)
    app.mouseMove(at(e));
  });
  canvas.addEventListener('pointerup', e => {
    if (e.button === 0 && e.pointerType !== 'touch') app.mouseUp(at(e));
  });
  // a cancelled pointer (touch scroll, system gesture, lost capture) ends the drag; after a
  // normal release the capture is already gone and this does nothing
  canvas.addEventListener('pointercancel', e => {
    if (e.pointerType !== 'touch') app.cancelDrag();
  });
  canvas.addEventListener('lostpointercapture', () => app.cancelDrag());
  // Touch pointers (ui/touch.ts): one-finger drag pans, a short tap dispatches a click (pad-
  // widened on the small chrome); the mouse stream above is untouched. Pans and multi-touch
  // end on a cancelled pointer; a tap is dispatched at its release.
  canvas.addEventListener('pointerdown', e => {
    if (e.pointerType !== 'touch' || e.button !== 0) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    app.touch.down(at(e), e.pointerId);
  });
  canvas.addEventListener('pointermove', e => {
    if (e.pointerType !== 'touch') return;
    app.touch.move(at(e), e.pointerId);
  });
  canvas.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') return;
    app.touch.up(at(e), e.pointerId);
  });
  canvas.addEventListener('pointercancel', e => app.touch.cancel(e.pointerId));
  // Ctrl+wheel zooms on the desktop (the plan's ask 7); plain wheel scrolls nothing (the page
  // does not scroll), so only the ctrl gesture is taken. The focus is the pointer in game px.
  canvas.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    const g = toGame(e.clientX, e.clientY, canvas.getBoundingClientRect(), scale);
    const L = app.game?.ctl.layout;
    if (!L) return;
    const f = { x: g.x - L.mapContent.left, y: g.y - L.mapContent.top };
    app.zoomStep(e.deltaY < 0 ? 1 : -1, (f.x >= 0 && f.x < L.mapViewW && f.y >= 0 && f.y < L.mapViewH) ? f : null);
    setZoomLevel(app.zoom);
    widePaint();
  }, { passive: false });
  // modifier keys alone change the map cursor (Shift: advisor/select, Option: pan, Command: set path)
  // a phone raises its keyboard only for a focused input, and only from inside a touch: the
  // game's name boxes are drawn on the canvas, so a hidden input stands in for them
  const keys = document.createElement('input');
  keys.id = 'keys';
  keys.autocomplete = 'off';
  keys.setAttribute('autocorrect', 'off');
  keys.setAttribute('autocapitalize', 'off');
  keys.spellcheck = false;
  if (touchDevice()) {
    document.body.appendChild(keys);
    const follow = () => { if (app.takesText()) keys.focus({ preventScroll: true }); else keys.blur(); };
    window.addEventListener('touchend', follow);
    window.addEventListener('click', follow);
    // keyboards that name their keys arrive as keydown below; the rest only say what they insert
    keys.addEventListener('beforeinput', e => {
      const typed = e.inputType === 'insertText' ? [...(e.data ?? '')]
        : e.inputType === 'deleteContentBackward' ? ['Backspace'] : e.inputType === 'insertLineBreak' ? ['Enter'] : [];
      e.preventDefault();
      for (const key of typed) app.key({ key, repeat: false, mods: { shift: false, option: false, command: false } });
      app.onInvalidate();
    });
  }
  const MOD_KEYS = ['Shift', 'Alt', 'Meta', 'Control'];
  window.addEventListener('keyup', e => { if (MOD_KEYS.includes(e.key)) app.modifiers(mods(e)); });
  window.addEventListener('keydown', e => {
    if (MOD_KEYS.includes(e.key)) { app.modifiers(mods(e)); return; }
    // F toggles full screen, except as a menu-key equivalent or while a text field owns the keyboard
    if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !app.takesText()) {
      if (!e.repeat) toggleFullScreen();
      e.preventDefault();
      return;
    }
    // the map zoom (wide mode): +/- (and = as the unshifted +), reset on 0 — not while a text
    // field owns the keyboard; the choice persists (wl.zoom)
    if ((e.key === '+' || e.key === '=' || e.key === '-' || e.key === '_') && !e.metaKey && !app.takesText()) {
      if (!e.repeat) {
        app.zoomStep(e.key === '+' || e.key === '=' ? 1 : -1);
        setZoomLevel(app.zoom);
        widePaint();
      }
      e.preventDefault();
      return;
    }
    if (e.key === '0' && !e.metaKey && !e.ctrlKey && !app.takesText()) {
      if (!e.repeat) { app.setZoom(1); setZoomLevel(1); widePaint(); }
      e.preventDefault();
      return;
    }
    const used = app.key({ key: e.key, repeat: e.repeat, mods: mods(e) });
    if (used || ['Enter', 'Escape', 'Tab', ' ', 'Backspace'].includes(e.key) || e.key.startsWith('Arrow')) e.preventDefault();
  });

  // Hidden .w2save file input (import); not a menu item.
  const fileIn = document.createElement('input');
  fileIn.type = 'file';
  // iOS greys out files of an extension it does not know, so a phone is offered every file
  if (!touchDevice()) fileIn.accept = '.w2save,application/json,text/plain';
  fileIn.style.display = 'none';
  document.body.appendChild(fileIn);
  fileIn.addEventListener('change', () => {
    const f = fileIn.files?.[0];
    fileIn.value = '';
    if (!f) return;
    void f.text().then(text => app.openSaveText(text, null)).then(() => frame()).catch(showError);
  });
  // File > Import Save File opens the same picker (the export/import of the save as a device
  // file, ui/savefile.ts; the picker itself is not a menu item)
  app.onImportSaveFile = () => fileIn.click();

  if (import.meta.env.DEV) {
    // test hooks (development builds only): the last drawn screen, picker selection, the game's
    // phase, whether the flow waits for the player (true outside a game: M2 preflight P25), seed,
    // save export/import, and RNG
    (window as unknown as { __wl: unknown }).__wl = {
      get screen() { return app.drawnName; },
      get phase() { return app.game?.ctl.phase ?? null; },
      get idle() { return app.game?.flow.idle ?? true; },
      get seed() { return app.seed; },
      get rng() { return app.game?.ctl.state.rng ?? null; },
      get rngCalls() { return app.game?.ctl.state.rngCalls ?? null; },
      get saveName() { return app.saveName; },
      /** The game's flow (the trace hook the lockstep harness sets; null outside a game). */
      get flow() { return app.game?.flow ?? null; },
      /** The current side's living hero tile and MP (null if none). */
      get hero() {
        const s = app.game?.ctl.state;
        if (!s) return null;
        const a = s.armies.find(x => x.owner === s.current && x.x >= 0 && (x.types[0] === 0x1c || x.types[0] === 0x1d));
        return a ? { x: a.x, y: a.y, mp: a.mp } : null;
      },
      /** Every record on the map: owner, tile, units, embarked (the computer turns' evidence). */
      get armies() {
        const s = app.game?.ctl.state;
        return s ? s.armies.map(a => ({ owner: a.owner, x: a.x, y: a.y, units: a.types.filter(t => t !== 0xff).length, embarked: (a.status & 0x10) !== 0 })) : [];
      },
      /** The city owners (index order) and the turn. */
      get cities() { const s = app.game?.ctl.state; return s ? s.cities.slice(0, s.cityCount).map(c => c.owner) : []; },
      get turn() { return app.game?.ctl.state.turn ?? null; },
      /** The computer side whose turn plays, its strip and the stack shown with the halo. */
      get ai() {
        const c = app.game?.ctl;
        if (!c || !c.ai) return null;
        const sel = c.display?.selection, a = sel ? c.drawState().armies[sel.lead] : undefined;
        return { player: c.ai.player, progress: c.ai.progress, shown: a ? { owner: a.owner, x: a.x, y: a.y } : null, view: { ...c.view } };
      },
      get speed() { return speed(); },
      /** The map's crsr id (1000 + MapCursorType; -1 the arrow) and the canvas's CSS cursor. */
      get cursorId() { return app.game?.ctl.cursorId ?? null; },
      get cssCursor() { return canvas.style.cursor; },
      /** The selected stack's lead record and selected records (null with no selection). */
      get selection() {
        const ctl = app.game?.ctl;
        return ctl?.selection ? { lead: ctl.selection.lead, armies: ctl.selectedArmies() } : null;
      },
      /** The current side's records on the map: index and tile. */
      get own() {
        const s = app.game?.ctl.state;
        if (!s) return [];
        return s.armies.flatMap((a, i) => (a.owner === s.current && a.x >= 0 && a.types[0] !== 0xff ? [{ i, x: a.x, y: a.y }] : []));
      },
      /** Centres the map on tile (x, y) and returns the tile centre in game coordinates. */
      tileCentre(x: number, y: number) {
        const ctl = app.game?.ctl;
        if (!ctl) return null;
        const L = ctl.layout, t = 40 * ctl.tile();
        ctl.centerOn(x, y); frame();
        return { x: L.mapContent.left + x * t - ctl.view.x + t / 2, y: L.mapContent.top + y * t - ctl.view.y + t / 2 };
      },
      /** The sound layer: the AudioContext's state (null before the first gesture) and the
       *  music player's track, scheduled note count and live voices (src/audio/music). */
      get audio() { return audioContext()?.state ?? null; },
      get music() { return musicStatus(); },
      setMusic(on: boolean) { setMusicEnabled(on); },
      /** The talking head while a voice line runs: up, its blink frame and the line playing. */
      get helmet() {
        const h = app.wm.helmet;
        if (!h) return null;
        return { up: h.showing, cycle: h.cycle, playing: voiceBusy() };
      },
      voiceBusy() { return voiceBusy(); },
      /** Says a line through the helmet (dev/tests: vmoment, vquit). */
      sayVoice(name: 'vbegin' | 'vmoment' | 'vquit') {
        app.game?.flow.helmet(VOICE[name]).catch(err => app.onError(err));
      },
      get selected() { return app.selectedScenarioName(); },
      selectScenario(name: string) { app.selectScenario(name); frame(); },
      command(cmd: number) { app.command(cmd); frame(); },
      /** Select the current side's hero if needed, then step `dir` (0..7). */
      stepHero(dir: number) {
        const ctl = app.game?.ctl;
        if (!ctl) return;
        const s = ctl.state;
        let lead = ctl.selection?.lead;
        if (lead === undefined || !s.armies[lead] || s.armies[lead]!.x < 0) {
          lead = s.armies.findIndex(a => a.owner === s.current && a.x >= 0 && (a.types[0] === 0x1c || a.types[0] === 0x1d));
          if (lead < 0) return;
          ctl.select(lead);
        }
        ctl.runMove({ type: 'step', armies: ctl.selectedArmies(), dir }, true);
        frame();
      },
      exportSave() { return app.files.exportText(); },
      importSave(text: string) { return app.files.importText(text).then(() => frame()); },
      openSaveFile() { fileIn.click(); },
      /** The wide mode (dev/tests): the layout rects the windows draw, the zoom level, the
       *  zoom and wide setters (persisting), and the tile's on-screen width in px. */
      layout() {
        const L = app.game?.ctl.layout;
        return L ? { ...L } : null;
      },
      zoom() { return app.zoom; },
      setZoom(z: ZoomLevel) { app.setZoom(z); setZoomLevel(z); frame(); },
      tileDistance(tx: number, ty: number) {
        const ctl = app.game?.ctl;
        if (!ctl) return null;
        return Math.trunc(tx * 40 * ctl.tile()) - Math.trunc((tx - 1) * 40 * ctl.tile());
      },
      setWide(on: boolean) { setWide(on); },
    };
  }
  console.info(`Warlords II: speed ${speed()}`);
  // the startup movie, then the title music and the scenario list. Not again after the game's own
  // reload for a new game, and not for scripted browsers unless they ask (?intro=on)
  const fromNew = sessionStorage.getItem(SKIP_INTRO) === '1';
  sessionStorage.removeItem(SKIP_INTRO);
  const intro = params.get('intro');
  const showIntro = intro === 'on' || (intro !== 'off' && !fromNew && !navigator.webdriver && !params.get('start'));
  app.restart = () => { sessionStorage.setItem(SKIP_INTRO, '1'); location.reload(); };
  (showIntro ? playIntro(`${import.meta.env.BASE_URL}assets`, touchDevice()) : Promise.resolve())
    .then(() => app.run()).catch(showError);
  frame();
  // ?start=<scenario> goes straight to the first turn (development builds only): for trying a
  // game on a simulator or a phone, where nothing can script the taps
  const startName = import.meta.env.DEV ? params.get('start') : null;
  // &menu=1 then taps the ⋯ button
  watchForUpdate(() => app.keepGame());
  if (startName) void startGameAt(app, startName).then(() => {
    if (params.get('menu')) document.querySelector<HTMLButtonElement>('#touch button[aria-label="Menu"]')?.click();
  });
}
/** Picks the scenario and answers the setup, banner, hero and production windows with Return. */
async function startGameAt(app: App, name: string): Promise<void> {
  const pause = () => new Promise(res => setTimeout(res, 700));
  await pause();
  app.selectScenario(name);
  for (let i = 0; i < 30 && app.game?.ctl.phase !== 'play'; i++) {
    app.key({ key: 'Enter', repeat: false, mods: { shift: false, option: false, command: false } });
    app.onInvalidate();
    await pause();
  }
}
function showError(err: unknown): void {
  console.error(err);
  ctx.fillStyle = '#fff'; ctx.font = '14px monospace';
  ctx.fillText(String(err), 16, 32);
}
boot().catch(showError);
