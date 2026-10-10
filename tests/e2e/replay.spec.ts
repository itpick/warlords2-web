// The original's step scripts (tools/infinitemac/devloop/scripts in $DEC) replayed in the browser
// and compared with the original's screenshots of one run each: full_t1_t3 = the 8:43-8:44 PM run,
// screens2 = the 11:45-11:48 AM run (tests/golden/README.md). Masked: Mac OS parts, the cursor and
// the random hero name; nothing else. (The overview's hill pixels were masked while the replica
// rolled its own pool; it draws Erythea's PICT 10001 now, as the original does, and they match.)
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadAssetsFs } from '../util/loadpng';
import { loadWorld } from '../../src/data/world';
import { newGame } from '../../src/engine/init';
import { newSetup } from '../../src/engine/setup';
import { inGameMasks, cursorBox } from '../util/masks';
import { diffFraction } from '../util/pixdiff';
import { rect, type Rect } from '../../src/gfx/bitmap';

type Step = { click?: [number, number]; down?: [number, number]; up?: [number, number]; move?: [number, number]; wait?: number; shot?: string; up_hold?: number; rec?: string; audio?: string };

/** The original's runs were made with seeds nobody recorded, so the replay takes the smallest seed
 *  whose random outcomes the shots show agree with them: the turn-1 Sirian hero offer is male (the
 *  original's shots offer Sir Gregor); the treasury shows 234 and Mirea's Heavy Cav. 16 moves
 *  (the slot jitter, FUN_1003b9f8); and the sites around Mirea that the shots show are hidden
 *  (FUN_10038fb8; a hidden site is drawn as an intact building) as they are there: The Old Cave
 *  (89,20), Vallandar's Tomb (92,33) and Old Gwindhor (107,37) hidden, Old Marspray (99,14) and the
 *  Statue of War (89,27) not (drag_test.minidrag_end shows the Statue as a plain ruin). Seed 1 met
 *  all of it until the Begin Game computer blocks (FUN_1000c67c's 24 dice) moved the setup stream. */
const SHOWN_SITES: [number, boolean][] = [[82, false], [83, true], [84, false], [87, true], [88, true]];
function replaySeed(): number {
  const a = loadAssetsFs('assets'), w = loadWorld(a, 'Erythea Campaign');
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  for (let seed = 1; ; seed++) {
    const s = newGame(w, newSetup(a.scenarios[idx]!, idx), seed).state;
    if (s.pending!.female || s.players[0]!.gold !== 234) continue;
    const cav = s.armies.find(r => r.owner === 0 && r.x === 86 && r.y === 8);
    if (cav?.mp !== 16) continue;
    if (SHOWN_SITES.every(([i, hidden]) => !!s.cities[i]!.site.hard === hidden)) return seed;
  }
}
/** shot name -> [golden, the most differing pixels allowed, in % of the unmasked screen]; shots not
 *  listed are skipped (with the reason). Each limit is the shot's measured value (the largest of
 *  three runs, DUMP=1, 3 Oct 2026, after the menu bar / File title fixes; six runs where a
 *  value was measured before them too) plus 0.05% absolute (~390 px), rounded up: a ratchet, far
 *  below the 0.5% screen rule, so a regression of a few hundred pixels fails. The run-to-run
 *  spread (up to ~0.02%) is the selected stack's halo frame, which depends on timing. What the
 *  measured pixels are (the 13-px baseline of every in-game shot, the dialogs' frame corners, ...)
 *  is listed in tests/golden/README.md,
 *  "Known differences". Never raise a limit to pass: find the regression. */
const FULL: Record<string, [string, number]> = {
  'sound_erythea.splash':   ['banner_t1_full.png', 0.052],      // measured 0.0015%
  'sound_erythea.hero':     ['hero_t1_full.png', 0.060],        // measured 0.0092%
  'sound_erythea.city':     ['city_t1_full.png', 0.072],        // measured 0.0214%
  'sound_erythea.map':      ['map_t1_full.png', 0.052],         // measured 0.0018%
  'select_army.before':     ['map_t1_full.png', 0.052],         // measured 0.0018%
  'select_army.selected':   ['select_t1_full.png', 0.062],      // measured 0.0117%
  'move_army.after4s':      ['move_t1_full.png', 0.062],        // measured 0.0114%
  'step_east.e1':           ['step1_t1_full.png', 0.062],       // measured 0.0116%
  'step_east.e2':           ['step2_t1_full.png', 0.062],       // measured 0.0114%
  'step_east.e3':           ['step3_t1_full.png', 0.074],       // measured 0.0233%
  'end_turn.t20s':          ['banner_t2_full.png', 0.052],      // measured 0.0015%
  'hover_path.turn2':       ['t2_full.png', 0.052],             // measured 0.0018%
  'hover_path.hover':       ['hover_t2_full.png', 0.074],       // measured 0.0235%
  'drag_test.armydrag_mid': ['armydrag_mid_full.png', 0.074],   // measured 0.0233%
  'drag_test.armydrag_end': ['armydrag_end_full.png', 0.062],   // measured 0.0116%
  'drag_test.mapdrag_mid':  ['mapdrag_mid_full.png', 0.074],    // measured 0.0234%
  'drag_test.mapdrag_end':  ['mapdrag_end_full.png', 0.067],    // measured 0.0166%
  'drag_test.minidrag_end': ['minidrag_end_full.png', 0.067],   // measured 0.0166%
  // turn-3 battle (20:45). Three DUMP runs; limit = largest + 0.05, under the 0.5% ceiling.
  'battle.c09':                 ['battle_c09.png', 0.297],      // measured 0.2462%
  'battle.victory':             ['battle_victory.png', 0.437],  // measured 0.3861%
  'battle.pillage':             ['battle_pillage.png', 0.086],  // measured 0.0360%
  'battle.after':               ['battle_after.png', 0.087],    // measured 0.0367%
};
// skipped: sound_erythea.setup (M1 tests it), move_army.click1 (mid-animation), end_turn.t3s/t10s (AI-turn timing; panels.test.ts
// covers the strip), hover_path.sel and drag_test.*_mid of the overview (no distinct state),
// fight_turn3.t3 / t3sel (played, not compared) and the fight00..c08 animation samples (skipped).
// [460, 565] is not one of those samples: on the original it is the attack (WAR is battle.b00).
const S2: Record<string, [string, number]> = {
  'map':       ['map_s2_full.png', 0.055],         // measured 0.0045%
  't2_banner': ['t2_banner_s2_full.png', 0.055],   // measured 0.0042%
  't2':        ['t2_s2_full.png', 0.055],          // measured 0.0045%
  't3_banner': ['banner_t3_full.png', 0.055],      // measured 0.0042%
  't3':        ['t3_s2_full.png', 0.055],          // measured 0.0045%
  't3sel':     ['t3sel_s2_full.png', 0.077],       // measured 0.0262%
};
// skipped: picker/setup/more/setup2 (M1), city_info/city_build/city_vect (M5 tabs), the f*/victory/pillage/after shots (M3)
const STOP_AT = ['f00'];

const asBitmap = (p: PNG) => ({ width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) });
async function canvas(page: Page) {
  const d: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return asBitmap(PNG.sync.read(Buffer.from(d.split(',')[1]!, 'base64')));
}
async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
/** DUMP=1: ours, the golden and the diff of a compared shot to tests/out/replay-<name>-*.png (red:
 *  a counted pixel; masked pixels are not marked). */
function dump(name: string, ours: ReturnType<typeof asBitmap>, gold: ReturnType<typeof asBitmap>, masks: Rect[]) {
  mkdirSync('tests/out', { recursive: true });
  const w = (f: string, b: ReturnType<typeof asBitmap>) => {
    const png = new PNG({ width: b.width, height: b.height });
    png.data = Buffer.from(b.rgba);
    writeFileSync(f, PNG.sync.write(png));
  };
  const d = { width: ours.width, height: ours.height, rgba: new Uint8ClampedArray(ours.rgba.length) };
  for (let i = 0; i < d.rgba.length; i += 4) {
    const x = (i >> 2) % ours.width, y = Math.trunc((i >> 2) / ours.width);
    const masked = masks.some(m => x >= m.left && x < m.right && y >= m.top && y < m.bottom);
    const bad = !masked && [0, 1, 2].some(k => Math.abs(ours.rgba[i + k]! - gold.rgba[i + k]!) > 2);
    d.rgba[i] = bad ? 255 : gold.rgba[i]! >> 2; d.rgba[i + 1] = bad ? 0 : gold.rgba[i + 1]! >> 2; d.rgba[i + 2] = bad ? 0 : gold.rgba[i + 2]! >> 2; d.rgba[i + 3] = 255;
  }
  w(`tests/out/replay-${name}-ours.png`, ours); w(`tests/out/replay-${name}-golden.png`, gold); w(`tests/out/replay-${name}-diff.png`, d);
}


async function replay(page: Page, script: string, shots: Record<string, [string, number]>) {
  await page.goto(`/?scale=1&seed=${replaySeed()}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const at = (p: [number, number]) => [box.x + p[0], box.y + p[1]] as const;
  let mouse: [number, number] = [0, 0];
  const steps: Step[] = JSON.parse(readFileSync(`tests/scripts/${script}.json`, 'utf8')).steps;
  // Animation samples from fight_turn3.fight00 up to, but not including, battle.c09.
  // [478, 660] (before fight00) steps onto the clicked tile. [460, 565] is the attack that
  // opens the battle: the 20:45 frames show WAR only at battle.b00, after that click, so it is
  // delivered even though the plan treated it as a sample that would dismiss a result window.
  // The three dismiss clicks sit after battle.c09.
  let skipAnim = false;
  for (const st of steps) {
    if (st.shot && STOP_AT.includes(st.shot)) break;
    if (st.shot === 'fight_turn3.fight00') skipAnim = true;
    if (st.shot === 'battle.c09') skipAnim = false;
    if (skipAnim && !(st.click && st.click[0] === 460 && st.click[1] === 565)) continue;
    if (st.click) { mouse = st.click; await page.mouse.click(...at(st.click)); }
    if (skipAnim) { await idle(page); continue; }
    if (st.down) { mouse = st.down; await page.mouse.move(...at(st.down)); await page.mouse.down(); }
    if (st.move) { mouse = st.move; await page.mouse.move(...at(st.move), { steps: 4 }); }
    if (st.up) { mouse = st.up; await page.mouse.move(...at(st.up)); await page.mouse.up(); }
    if (st.wait !== undefined) await idle(page);
    if (st.shot && shots[st.shot]) {
      const [golden, maxPct] = shots[st.shot]!;
      const gold = asBitmap(PNG.sync.read(readFileSync(`tests/golden/${golden}`)));
      const masks = [...inGameMasks(), cursorBox(mouse[0], mouse[1])];
      if (st.shot.endsWith('hero')) {
        masks.push(rect(257 + 266 + 3, 150 + 241 + 3, 257 + 266 + 207, 150 + 241 + 19));   // the random hero name
      }
      if (st.shot === 'battle.victory') {
        // the result text names Sir Roger where the original names Sir Gregor
        // (tests/golden/README.md, turn-3 battle shots) — mask the two name lines
        masks.push(rect(340, 246, 680, 274));
      }
      const ours = await canvas(page);
      const d = diffFraction(ours, gold, rect(0, 0, 1024, 768), masks);
      if (process.env.DUMP) { console.log(`${script} ${st.shot}: ${(d * 100).toFixed(4)}%`); dump(`${script}-${st.shot}`, ours, gold, masks); }
      expect.soft(d * 100, `${script} ${st.shot} (% differing)`).toBeLessThanOrEqual(maxPct);
    }
  }
}

test('full_t1_t3: turns 1-2 and the turn-3 battle match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'full_t1_t3', FULL); });
test('screens2: turns 1-3 match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'screens2', S2); });
