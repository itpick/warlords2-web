// The original's step scripts (tools/infinitemac/devloop/scripts in $DEC) replayed in the browser
// and compared with the original's screenshots of one run each: full_t1_t3 = the 8:43-8:44 PM run,
// screens2 = the 11:45-11:48 AM run (tests/golden/README.md). Masked: Mac OS parts, the cursor, the
// overview's hill pixels (hillMask: the original rolls them from its live seed, M2 Task 12) and the
// random hero name; nothing else.
import { expect, test, type Page } from '@playwright/test';
import { PNG } from 'pngjs';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadAssetsFs } from '../util/loadpng';
import { loadWorld } from '../../src/data/world';
import { newGame } from '../../src/engine/init';
import { newSetup } from '../../src/engine/setup';
import { inGameMasks, cursorBox, hillMask } from '../util/masks';
import { diffFraction } from '../util/pixdiff';
import { rect } from '../../src/gfx/bitmap';

type Step = { click?: [number, number]; down?: [number, number]; up?: [number, number]; move?: [number, number]; wait?: number; shot?: string; up_hold?: number; rec?: string; audio?: string };

/** The smallest seed whose turn-1 Sirian hero offer is male (the original's shots offer Sir Gregor). */
function replaySeed(): number {
  const a = loadAssetsFs('assets'), w = loadWorld(a, 'Erythea Campaign');
  const idx = a.scenarios.findIndex(s => s.name === 'Erythea Campaign');
  for (let seed = 1; ; seed++) if (!newGame(w, newSetup(a.scenarios[idx]!, idx), seed).state.pending!.female) return seed;
}
/** shot name -> golden; shots not listed are skipped (with the reason). */
const FULL: Record<string, string> = {
  'sound_erythea.splash': 'banner_t1_full.png', 'sound_erythea.hero': 'hero_t1_full.png', 'sound_erythea.city': 'city_t1_full.png',
  'sound_erythea.map': 'map_t1_full.png', 'select_army.before': 'map_t1_full.png', 'select_army.selected': 'select_t1_full.png',
  'move_army.after4s': 'move_t1_full.png', 'step_east.e1': 'step1_t1_full.png', 'step_east.e2': 'step2_t1_full.png',
  'step_east.e3': 'step3_t1_full.png', 'end_turn.t20s': 'banner_t2_full.png', 'hover_path.turn2': 't2_full.png',
  'hover_path.hover': 'hover_t2_full.png', 'drag_test.armydrag_mid': 'armydrag_mid_full.png', 'drag_test.armydrag_end': 'armydrag_end_full.png',
  'drag_test.mapdrag_mid': 'mapdrag_mid_full.png', 'drag_test.mapdrag_end': 'mapdrag_end_full.png', 'drag_test.minidrag_end': 'minidrag_end_full.png',
};
// skipped: sound_erythea.setup (M1 tests it), move_army.click1 (mid-animation), end_turn.t3s/t10s (AI-turn timing; panels.test.ts
// covers the strip), hover_path.sel and drag_test.*_mid of the overview (no distinct state), everything from fight_turn3.t3 on (combat: M3)
const S2: Record<string, string> = { map: 'map_s2_full.png', t2_banner: 't2_banner_s2_full.png', t2: 't2_s2_full.png', t3_banner: 'banner_t3_full.png', t3: 't3_s2_full.png', t3sel: 't3sel_s2_full.png' };
// skipped: picker/setup/more/setup2 (M1), city_info/city_build/city_vect (M5 tabs), the f*/victory/pillage/after shots (M3)
const STOP_AT = ['fight_turn3.t3', 'f00'];

const asBitmap = (p: PNG) => ({ width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) });
async function canvas(page: Page) {
  const d: string = await page.evaluate(() => (document.getElementById('screen') as HTMLCanvasElement).toDataURL('image/png'));
  return asBitmap(PNG.sync.read(Buffer.from(d.split(',')[1]!, 'base64')));
}
async function idle(page: Page) {
  await page.waitForFunction(() => (window as any).__wl?.idle === true);
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
}
/** DUMP=1: ours, the golden and the diff of a compared shot to tests/out/replay-<name>-*.png. */
function dump(name: string, ours: ReturnType<typeof asBitmap>, gold: ReturnType<typeof asBitmap>) {
  mkdirSync('tests/out', { recursive: true });
  const w = (f: string, b: ReturnType<typeof asBitmap>) => {
    const png = new PNG({ width: b.width, height: b.height });
    png.data = Buffer.from(b.rgba);
    writeFileSync(f, PNG.sync.write(png));
  };
  const d = { width: ours.width, height: ours.height, rgba: new Uint8ClampedArray(ours.rgba.length) };
  for (let i = 0; i < d.rgba.length; i += 4) {
    const bad = [0, 1, 2].some(k => Math.abs(ours.rgba[i + k]! - gold.rgba[i + k]!) > 2);
    d.rgba[i] = bad ? 255 : gold.rgba[i]! >> 2; d.rgba[i + 1] = bad ? 0 : gold.rgba[i + 1]! >> 2; d.rgba[i + 2] = bad ? 0 : gold.rgba[i + 2]! >> 2; d.rgba[i + 3] = 255;
  }
  w(`tests/out/replay-${name}-ours.png`, ours); w(`tests/out/replay-${name}-golden.png`, gold); w(`tests/out/replay-${name}-diff.png`, d);
}

const world = loadWorld(loadAssetsFs('assets'), 'Erythea Campaign');

async function replay(page: Page, script: string, shots: Record<string, string>) {
  await page.goto(`/?scale=1&seed=${replaySeed()}`);
  await page.waitForFunction(() => (window as any).__wl?.screen === 'picker');
  const box = (await page.locator('#screen').boundingBox())!;
  const at = (p: [number, number]) => [box.x + p[0], box.y + p[1]] as const;
  let mouse: [number, number] = [0, 0];
  const steps: Step[] = JSON.parse(readFileSync(`tests/scripts/${script}.json`, 'utf8')).steps;
  for (const st of steps) {
    if (st.shot && STOP_AT.includes(st.shot)) break;
    if (st.click) { mouse = st.click; await page.mouse.click(...at(st.click)); }
    if (st.down) { mouse = st.down; await page.mouse.move(...at(st.down)); await page.mouse.down(); }
    if (st.move) { mouse = st.move; await page.mouse.move(...at(st.move), { steps: 4 }); }
    if (st.up) { mouse = st.up; await page.mouse.move(...at(st.up)); await page.mouse.up(); }
    if (st.wait !== undefined) await idle(page);
    if (st.shot && shots[st.shot]) {
      const gold = asBitmap(PNG.sync.read(readFileSync(`tests/golden/${shots[st.shot]}`)));
      const masks = [...inGameMasks(), cursorBox(mouse[0], mouse[1]), ...hillMask(world)];
      if (st.shot.endsWith('hero')) {
        masks.push(rect(257 + 266 + 3, 150 + 241 + 3, 257 + 266 + 207, 150 + 241 + 19));   // the random hero name
        masks.push(...hillMask(world, 277, 170));                                            // the hero window's overview
      }
      if (st.shot.endsWith('city')) masks.push(...hillMask(world, 269, 170));               // the city window's overview
      const ours = await canvas(page);
      const d = diffFraction(ours, gold, rect(0, 0, 1024, 768), masks);
      if (process.env.DUMP) { console.log(`${script} ${st.shot}: ${(d * 100).toFixed(3)}%`); dump(`${script}-${st.shot}`, ours, gold); }
      expect.soft(d, `${script} ${st.shot}`).toBeLessThanOrEqual(0.005);
    }
  }
}

test('full_t1_t3: turns 1-2 match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'full_t1_t3', FULL); });
test('screens2: turns 1-3 match the original', async ({ page }) => { test.setTimeout(180_000); await replay(page, 'screens2', S2); });
