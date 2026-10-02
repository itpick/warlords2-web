import type { RGB } from '../gfx/clut';
import type { Bitmap } from '../gfx/bitmap';
export type ViewRec = { kind: string; cls: string; id: string; v: number; h: number; height: number; width: number; refs: number[] };
export type TxSt = { font: string; size: number; face: number; color: RGB };
export type ScenarioInfo = { file: string; name: string; title: string; description: string; cities: number; ruins: number; players: number; sides: { name: string; used: boolean }[] };
export interface Assets {
  pal: RGB[]; strings: Record<string, string[]>; dat: string[]; views: Record<string, ViewRec[]>;
  txst: Record<string, TxSt>; scenarios: ScenarioInfo[];
  pict(id: number): Bitmap; cicn(id: number): Bitmap; font(family: string, size: number): FontData;
}
export type Glyph = { x: number; w: number; advance: number; offset: number };
export type FontMeta = { family: string; size: number; ascent: number; descent: number; leading: number; fRectHeight: number; firstChar: number; lastChar: number; widMax: number; kernMax: number; glyphs: Record<string, Glyph>; missing: Glyph };
export type FontData = { meta: FontMeta; strike: Bitmap; smooth?: Record<string, Bitmap> };

async function json<T>(url: string): Promise<T> { return (await fetch(url)).json() as Promise<T>; }
async function png(url: string): Promise<Bitmap> {
  const img = new Image(); img.src = url; await img.decode();
  const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0);
  return { width: img.width, height: img.height, rgba: g.getImageData(0, 0, img.width, img.height).data };
}
export async function loadAssets(base = '/assets'): Promise<Assets> {
  const [pal, strings, dat, views, txst, scenarios, manifest] = await Promise.all([
    json<RGB[]>(`${base}/data/pltt1000.json`), json<Record<string, string[]>>(`${base}/data/strings.json`),
    json<string[]>(`${base}/data/dat1000.json`), json<Record<string, ViewRec[]>>(`${base}/data/views.json`),
    json<Record<string, TxSt>>(`${base}/data/txst.json`), json<ScenarioInfo[]>(`${base}/data/scenarios.json`),
    json<{ pict: number[]; cicn: number[]; fonts?: string[] }>(`${base}/manifest.json`),
  ]);
  const picts = new Map<number, Bitmap>(), cicns = new Map<number, Bitmap>(), fonts = new Map<string, FontData>();
  await Promise.all(manifest.pict.map(async id => picts.set(id, await png(`${base}/pict/${id}.png`))));
  await Promise.all(manifest.cicn.map(async id => cicns.set(id, await png(`${base}/cicn/${id}.png`))));
  for (const f of manifest.fonts ?? []) {
    fonts.set(f, { meta: await json(`${base}/fonts/${f}.json`), strike: await png(`${base}/fonts/${f}.png`) });
  }
  const need = <T>(m: Map<any, T>, k: any, what: string) => { const v = m.get(k); if (!v) throw new Error(`missing ${what} ${k}`); return v; };
  return { pal, strings, dat, views, txst, scenarios,
    pict: id => need(picts, id, 'PICT'), cicn: id => need(cicns, id, 'cicn'),
    font: (fam, size) => need(fonts, `${fam}-${size}`, 'font') };
}
