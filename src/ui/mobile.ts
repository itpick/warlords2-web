// The touch view's persisted choices: trackpad mode (on by default where the main pointer is a
// finger) and the quarter-turn rotation. ?touch=1 shows the controls on a desktop, for tests.
const TRACKPAD_KEY = 'wl.trackpad', ROTATE_KEY = 'wl.rotate';

function stored(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}
function save(key: string, on: boolean): void {
  try { window.localStorage.setItem(key, on ? 'on' : 'off'); } catch { /* private mode */ }
}

export const touchDevice = (): boolean =>
  window.matchMedia('(pointer: coarse)').matches || new URLSearchParams(location.search).get('touch') === '1';
export const trackpadOn = (): boolean => touchDevice() && stored(TRACKPAD_KEY) !== 'off';
export const setTrackpad = (on: boolean): void => save(TRACKPAD_KEY, on);
export const rotatedOn = (): boolean => touchDevice() && stored(ROTATE_KEY) === 'on';
export const setRotated = (on: boolean): void => save(ROTATE_KEY, on);
