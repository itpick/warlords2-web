import { describe, expect, test } from 'vitest';
import { WindowManager, type Win, type Layer } from '../../src/ui/wm';
import { rect, type Rect } from '../../src/gfx/bitmap';
import { ev, kev } from '../util/events';

function win(name: string, layer: Layer, r: Rect, log: string[], text = false): Win {
  return {
    name, layer, frame: () => r,
    draw: (_p, active) => log.push(`draw ${name}${active ? '*' : ''}`),
    mouseDown: e => log.push(`down ${name} ${e.x},${e.y}`),
    mouseMove: (e, down) => log.push(`move ${name} ${e.x},${e.y}${down ? ' drag' : ''}`),
    mouseUp: e => log.push(`up ${name} ${e.x},${e.y}`),
    key: e => (log.push(`key ${name} ${e.key}`), true),
    takesText: () => text,
  };
}
const fakePort = { origin: { x: 0, y: 0 }, clip: null } as never;

describe('WindowManager', () => {
  test('draw order: documents, floating, modals; active = top modal else front document', () => {
    const log: string[] = [], wm = new WindowManager();
    const map = win('map', 'document', rect(0, 20, 800, 768), log);
    const over = win('over', 'floating', rect(800, 20, 1024, 350), log);
    wm.add(over); wm.add(map);
    wm.draw(fakePort);
    expect(log).toEqual(['draw map*', 'draw over*']);
    log.length = 0;
    const dlg = win('dlg', 'modal', rect(300, 300, 500, 400), log);
    wm.add(dlg);
    wm.draw(fakePort);
    expect(log).toEqual(['draw map', 'draw over', 'draw dlg*']);
    expect(wm.active()).toBe(dlg);
  });
  test('a drag stays with the window it began in; release goes there too', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.add(win('over', 'floating', rect(800, 20, 1024, 350), log));
    wm.mouseDown(ev(100, 100)); wm.mouseMove(ev(900, 100)); wm.mouseUp(ev(900, 100));
    expect(log).toEqual(['down map 100,100', 'move map 900,100 drag', 'up map 900,100']);
  });
  test('hover moves go to the window under the mouse', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.mouseMove(ev(10, 30));
    expect(log).toEqual(['move map 10,30']);
  });
  test('with a modal up, a press outside it beeps and reaches nobody', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.add(win('dlg', 'modal', rect(300, 300, 500, 400), log));
    expect(wm.mouseDown(ev(10, 30))).toBe('beep');
    expect(log).toEqual([]);
  });
  test('keys go to the active window; takesText follows it', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    expect(wm.takesText()).toBe(false);
    wm.add(win('hero', 'modal', rect(300, 300, 500, 400), log, true));
    wm.draw(fakePort); log.length = 0;
    wm.key(kev('f'));
    expect(log).toEqual(['key hero f']);
    expect(wm.takesText()).toBe(true);
  });
  test('run() adds the window and removes it when done settles', async () => {
    const log: string[] = [], wm = new WindowManager();
    let finish!: (v: number) => void;
    const p = wm.run(win('dlg', 'modal', rect(0, 0, 10, 10), log), new Promise<number>(r => { finish = r; }));
    expect(wm.topModal()?.name).toBe('dlg');
    finish(7);
    expect(await p).toBe(7);
    expect(wm.topModal()).toBe(null);
  });
  test('a cancelled drag ends: the window gets its release, later moves are hovers again', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    wm.add(win('over', 'floating', rect(800, 20, 1024, 350), log));
    wm.mouseDown(ev(100, 100)); wm.mouseMove(ev(120, 100));
    wm.cancelDrag();
    wm.mouseMove(ev(900, 100));
    expect(log).toEqual(['down map 100,100', 'move map 120,100 drag', 'up map 120,100', 'move over 900,100']);
  });
  test('a release outside every window goes to the window the press began in', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('dlg', 'modal', rect(300, 300, 500, 400), log));
    wm.mouseDown(ev(310, 310)); wm.mouseUp(ev(5, 5));
    expect(log).toEqual(['down dlg 310,310', 'up dlg 5,5']);
  });
  test('removing the window mid-drag drops the capture', () => {
    const log: string[] = [], wm = new WindowManager();
    const map = win('map', 'document', rect(0, 20, 800, 768), log);
    const over = win('over', 'floating', rect(800, 20, 1024, 350), log);
    wm.add(map); wm.add(over);
    wm.mouseDown(ev(100, 100)); wm.remove(map);
    wm.mouseMove(ev(900, 100)); wm.mouseUp(ev(900, 100));
    expect(log).toEqual(['down map 100,100', 'move over 900,100']);
  });
  test('a newly added window ignores keys until it has been drawn', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('dlg', 'modal', rect(300, 300, 500, 400), log));
    expect(wm.key(kev('Enter'))).toBe(false);
    wm.draw(fakePort); log.length = 0;
    expect(wm.key(kev('Enter'))).toBe(true);
    expect(log).toEqual(['key dlg Enter']);
  });
  test('after a modal closes on Enter, the repeat of that Enter does not reach the window below', () => {
    const log: string[] = [], wm = new WindowManager();
    const map = win('map', 'document', rect(0, 20, 800, 768), log);
    const dlg = win('dlg', 'modal', rect(300, 300, 500, 400), log);
    wm.add(map); wm.add(dlg);
    wm.draw(fakePort); log.length = 0;
    wm.key(kev('Enter'));
    wm.remove(dlg);
    wm.draw(fakePort); log.length = 0;
    expect(wm.key(kev('Enter', {}, true))).toBe(false);
    expect(log).toEqual([]);
    wm.key(kev('Enter'));                    // a fresh press reaches it
    wm.key(kev('Enter', {}, true));          // and once it has a fresh press, its repeats too
    expect(log).toEqual(['key map Enter', 'key map Enter']);
  });

  test('a banner-style modal takes a press anywhere; a normal modal still beeps', () => {
    const log: string[] = [], wm = new WindowManager();
    wm.add(win('map', 'document', rect(0, 20, 800, 768), log));
    const banner = { ...win('banner', 'modal', rect(341, 158, 680, 489), log), takesAnyPress: true };
    wm.add(banner);
    expect(wm.mouseDown(ev(10, 10))).toBeUndefined();
    expect(log).toContain('down banner 10,10');
    expect(log.some(l => l.startsWith('down map'))).toBe(false);
    wm.remove(banner);
    wm.add(win('dlg', 'modal', rect(341, 158, 680, 489), log));
    expect(wm.mouseDown(ev(10, 30))).toBe('beep');
  });
});

test('remove() tells the window it left (removed hook)', () => {
  const wm = new WindowManager();
  let n = 0;
  const w = { name: 'x', layer: 'modal' as const, frame: () => ({ left: 0, top: 0, right: 1, bottom: 1 }), draw() {}, removed() { n++; } };
  wm.add(w); wm.remove(w);
  expect(n).toBe(1);
});
