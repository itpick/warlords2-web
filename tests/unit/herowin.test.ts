import { expect, test } from 'vitest';
import { erythea } from '../util/game';
import { newGame } from '../../src/engine/init';
import { gameScreen } from '../util/gamescreen';
import { cursorBox, hillMask } from '../util/masks';
import { HeroWindow, HERO_CONTENT } from '../../src/ui/game/herowin';
import { softShadowFrame } from '../../src/gfx/chrome';
import { testAssets } from '../util/harness';
import { ev, kev } from '../util/events';


function offerScreen(opts?: ConstructorParameters<typeof HeroWindow>[3]) {
  const { w, setup } = erythea();
  const s = newGame(w, setup, 1).state;
  const offer = { ...s.pending!, name: 'Sir Gregor', female: false };   // the shot's random name
  const g = gameScreen(w, s, 'hero_t1_full.png', c => { c.controlsLive = false; });
  const h = new HeroWindow(testAssets(), g.ctl, offer, opts);
  g.wm.add(h);
  return { g, h, w, offer };
}

test('free turn-1 offer in Mirea matches the original (hero_t1_full.png)', () => {
  const { g, w } = offerScreen();
  g.draw();
  // the overview's hills are random content (M2 Task 12): masked at the dialog's 'over' (20,20)
  const masks = [cursorBox(512, 325), ...hillMask(w, HERO_CONTENT.left + 20, HERO_CONTENT.top + 20)];
  expect(g.diff(softShadowFrame(HERO_CONTENT), masks)).toBeLessThanOrEqual(0.005);
});

test('the overview marker: the knight at the offer\u2019s city (PPC FUN_10061980(x, y, 1))', () => {
  const { g, w } = offerScreen();
  // Mirea (86,8): (((172 - 6 + 4) >> 3) << 3, 16 - 6) = (168, 10) in the overview at (277,170)
  const masks = [cursorBox(512, 325), ...hillMask(w, HERO_CONTENT.left + 20, HERO_CONTENT.top + 20)];
  expect(g.diff({ left: 445, top: 180, right: 461, bottom: 195 }, masks)).toBe(0);
});

test('Hire (the script clicks (703,470)) resolves with the field and radios', async () => {
  const { h } = offerScreen();
  // the ring around Hire is not the button: (407,308) is in 'hire' but outside its T3DButton
  let settled = false;
  void h.done.then(() => { settled = true; });
  h.mouseDown!(ev(257 + 407, 150 + 308)); h.mouseUp!(ev(257 + 407, 150 + 308));
  await Promise.resolve();
  expect(settled).toBe(false);
  h.mouseDown!(ev(703, 470)); h.mouseUp!(ev(703, 470));
  await expect(h.done).resolves.toEqual({ hire: true, name: 'Sir Gregor', female: false });
});

test('the name field takes the keyboard; Female swaps the portrait', async () => {
  const { g, h } = offerScreen();
  expect(g.wm.takesText()).toBe(true);
  h.mouseDown!(ev(257 + 372 + 5, 150 + 269 + 8));      // the Female radio
  h.key!(kev('Enter'));
  const r = await h.done;
  expect(r.female).toBe(true);
});

test('original speed: keys are ignored for the first 30 ticks (main.c ShowHeroHire startTick)', async () => {
  let t = 1000;
  const { h } = offerScreen({ speed: 'original', now: () => t });
  let settled = false;
  void h.done.then(() => { settled = true; });
  t += 400;                                             // 24 ticks
  expect(h.key!(kev('x'))).toBe(true);                  // swallowed, not typed
  h.key!(kev('Enter'));
  await Promise.resolve();
  expect(settled).toBe(false);
  t += 200;                                             // 36 ticks
  h.key!(kev('Enter'));
  await expect(h.done).resolves.toEqual({ hire: true, name: 'Sir Gregor', female: false });
});

test('a paid offer: Don\u2019t Hire on release, Escape and Command-. decline; the initial offer has neither', async () => {
  const { g, h, offer } = offerScreen();
  const paid = new HeroWindow(testAssets(), g.ctl, { ...offer, initial: false, cost: 450 });
  paid.mouseDown!(ev(257 + 330, 150 + 320)); paid.mouseUp!({ ...ev(257 + 330, 150 + 320), cancelled: true });
  paid.mouseDown!(ev(257 + 330, 150 + 320)); paid.mouseUp!(ev(257 + 330, 150 + 320));
  await expect(paid.done).resolves.toMatchObject({ hire: false });
  const esc = new HeroWindow(testAssets(), g.ctl, { ...offer, initial: false, cost: 450 });
  esc.key!(kev('Escape'));
  await expect(esc.done).resolves.toMatchObject({ hire: false });
  const cmd = new HeroWindow(testAssets(), g.ctl, { ...offer, initial: false, cost: 450 });
  expect(cmd.key!(kev('h', { command: true }))).toBe(false);   // never typed into the field
  cmd.key!(kev('.', { command: true }));
  await expect(cmd.done).resolves.toEqual({ hire: false, name: 'Sir Gregor', female: false });
  // the initial offer: no Don't Hire button, Escape and Command-. do nothing, typing replaces the name
  let settled = false;
  void h.done.then(() => { settled = true; });
  h.mouseDown!(ev(257 + 330, 150 + 320)); h.mouseUp!(ev(257 + 330, 150 + 320));
  h.key!(kev('Escape')); h.key!(kev('.', { command: true }));
  for (const c of 'Valiant') h.key!(kev(c));
  await Promise.resolve();
  expect(settled).toBe(false);
  h.key!(kev('Enter'));
  await expect(h.done).resolves.toEqual({ hire: true, name: 'Valiant', female: false });
});
