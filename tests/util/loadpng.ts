import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import type { Bitmap } from '../../src/gfx/bitmap';
export function loadPng(path: string): Bitmap {
  const p = PNG.sync.read(readFileSync(path));
  return { width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) };
}

/** assets/data/rgn1001.json ('Rgn ' 1001 "Talking head", tools/convert.py): parsed once. */
let rgnJson: unknown | null = null;
export function loadRgnJson(dir = 'assets'): unknown {
  rgnJson ??= JSON.parse(readFileSync(`${dir}/data/rgn1001.json`, 'utf8'));
  return rgnJson;
}

import type { RGB } from '../../src/gfx/clut';
import { groupSmooth, blendLookup, gameDataAccessors, setSwitch, type Cursor, type Manifest, type SmoothBlend, type Assets, type ViewRec, type TxSt, type ScenarioInfo, type MenuDef, type FontData, type FontMeta, type SmoothMeta } from '../../src/data/assets';

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** Node twin of loadAssets: reads the same files from `dir` (default ./assets), PNGs decoded with pngjs. */
export function loadAssetsFs(dir = 'assets'): Assets {
  const manifest = readJson<Manifest>(`${dir}/manifest.json`);
  const picts = new Map<number, Bitmap>(), cicns = new Map<number, Bitmap>(), fonts = new Map<string, FontData>();
  for (const id of manifest.pict) picts.set(id, loadPng(`${dir}/pict/${id}.png`));
  for (const id of manifest.cicn) cicns.set(id, loadPng(`${dir}/cicn/${id}.png`));
  const icons = new Map<number, Bitmap>();
  for (const id of manifest.icon ?? []) icons.set(id, loadPng(`${dir}/icons/${id}.png`));
  for (const f of manifest.fonts ?? []) fonts.set(f, { meta: readJson(`${dir}/fonts/${f}.json`), strike: loadPng(`${dir}/fonts/${f}.png`) });
  const smooth = (manifest.smooth ?? []).map(n =>
    ({ meta: readJson<SmoothMeta>(`${dir}/fonts/smooth/${n}.json`), atlas: loadPng(`${dir}/fonts/smooth/${n}.png`) }));
  const need = <T>(m: Map<any, T>, k: any, what: string) => { const v = m.get(k); if (!v) throw new Error(`missing ${what} ${k}`); return v; };
  const bins = new Map<string, Uint8Array>(), cursors = new Map<number, Cursor>();
  const setArt = new Map<string, Bitmap>();
  for (const [d, set] of Object.entries(manifest.sets ?? {})) {
    for (const n of [...set.pict.map(id => `pict/${id}`), ...set.cicn.map(id => `cicn/${id}`)]) setArt.set(`${d}/${n}`, loadPng(`${dir}/sets/${d}/${n}.png`));
    for (const b of set.bin) bins.set(`sets/${d}/${b}.bin`, new Uint8Array(readFileSync(`${dir}/sets/${d}/${b}.bin`)));
  }
  const art = setSwitch(setArt, picts);
  for (const p of manifest.bin ?? []) bins.set(p, new Uint8Array(readFileSync(`${dir}/${p}`)));
  if (manifest.cursors?.length) {
    const hot = readJson<Record<string, { hotX: number; hotY: number }>>(`${dir}/data/cursors.json`);
    for (const id of manifest.cursors) cursors.set(id, { image: loadPng(`${dir}/cursors/${id}.png`), hotX: hot[String(id)]!.hotX, hotY: hot[String(id)]!.hotY });
  }
  const cty = readJson<Record<string, Record<string, string>>>(`${dir}/data/cty.json`);
  const spc = readJson<Record<string, Record<string, string>>>(`${dir}/data/spc.json`);
  return {
    ...gameDataAccessors(bins, manifest.scenarioDirs ?? {}, cursors, new Map(Object.entries(cty)), new Map(Object.entries(spc))),
    pal: readJson<RGB[]>(`${dir}/data/pltt1000.json`),
    strings: readJson<Record<string, string[]>>(`${dir}/data/strings.json`),
    dat: readJson<string[]>(`${dir}/data/dat1000.json`),
    views: readJson<Record<string, ViewRec[]>>(`${dir}/data/views.json`),
    characters: readJson<Record<string, string[]>>(`${dir}/data/characters.json`),
    txst: readJson<Record<string, TxSt>>(`${dir}/data/txst.json`),
    scenarios: readJson<ScenarioInfo[]>(`${dir}/data/scenarios.json`),
    menus: readJson<MenuDef[]>(`${dir}/data/menus.json`),
    useSets: art.use, pict: id => art.pict(id) ?? need(picts, id, 'PICT'), cicn: id => art.cicn(id) ?? need(cicns, id, 'cicn'), icon: id => need(icons, id, 'icon'),
    font: (fam, size) => need(fonts, `${fam}-${size}`, 'font'),
    smooth: groupSmooth(smooth),
    blend: blendLookup(manifest.blend ? readJson<SmoothBlend>(`${dir}/${manifest.blend}`) : null),
  };
}

const fontCache = new Map<string, FontData>();
/** One bitmap font (strike PNG + metrics JSON) from `dir`, cached. */
export function loadFontFs(dir: string, family: string, size: number): FontData {
  const k = `${dir}/${family}-${size}`;
  let f = fontCache.get(k);
  if (!f) { f = { meta: readJson<FontMeta>(`${k}.json`), strike: loadPng(`${k}.png`) }; fontCache.set(k, f); }
  return f;
}
