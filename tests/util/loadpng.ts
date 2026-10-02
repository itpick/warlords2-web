import { readFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import type { Bitmap } from '../../src/gfx/bitmap';
export function loadPng(path: string): Bitmap {
  const p = PNG.sync.read(readFileSync(path));
  return { width: p.width, height: p.height, rgba: new Uint8ClampedArray(p.data) };
}

import type { RGB } from '../../src/gfx/clut';
import type { Assets, ViewRec, TxSt, ScenarioInfo, FontData } from '../../src/data/assets';

const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** Node twin of loadAssets: reads the same files from `dir` (default ./assets), PNGs decoded with pngjs. */
export function loadAssetsFs(dir = 'assets'): Assets {
  const manifest = readJson<{ pict: number[]; cicn: number[]; fonts?: string[] }>(`${dir}/manifest.json`);
  const picts = new Map<number, Bitmap>(), cicns = new Map<number, Bitmap>(), fonts = new Map<string, FontData>();
  for (const id of manifest.pict) picts.set(id, loadPng(`${dir}/pict/${id}.png`));
  for (const id of manifest.cicn) cicns.set(id, loadPng(`${dir}/cicn/${id}.png`));
  for (const f of manifest.fonts ?? []) fonts.set(f, { meta: readJson(`${dir}/fonts/${f}.json`), strike: loadPng(`${dir}/fonts/${f}.png`) });
  const need = <T>(m: Map<any, T>, k: any, what: string) => { const v = m.get(k); if (!v) throw new Error(`missing ${what} ${k}`); return v; };
  return {
    pal: readJson<RGB[]>(`${dir}/data/pltt1000.json`),
    strings: readJson<Record<string, string[]>>(`${dir}/data/strings.json`),
    dat: readJson<string[]>(`${dir}/data/dat1000.json`),
    views: readJson<Record<string, ViewRec[]>>(`${dir}/data/views.json`),
    txst: readJson<Record<string, TxSt>>(`${dir}/data/txst.json`),
    scenarios: readJson<ScenarioInfo[]>(`${dir}/data/scenarios.json`),
    pict: id => need(picts, id, 'PICT'), cicn: id => need(cicns, id, 'cicn'),
    font: (fam, size) => need(fonts, `${fam}-${size}`, 'font'),
  };
}
