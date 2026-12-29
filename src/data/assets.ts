import type { RGB } from '../gfx/clut';
import { generatedCty, generatedSpc } from './generated';
import { setDirs, type Sets } from './sets';
import { citySheet, towerSheet } from './citySet';
import type { Bitmap } from '../gfx/bitmap';
export type ViewRec = { kind: string; cls: string; id: string; v: number; h: number; height: number; width: number; refs: number[] };
export type TxSt = { font: string; size: number; face: number; color: RGB };
export type ScenarioInfo = { file: string; name: string; title: string; description: string; cities: number; ruins: number; players: number; sides: { name: string; used: boolean }[] };
/** assets/data/menus.json (tools/convert.py menus): the app's MBAR 128 menus, Apple menu left out. */
export type MenuItemDef = { text: string; key: string; enabled: boolean; command?: number; mark: number; style: number };
export type MenuDef = { id: number; title: string; enabled: boolean; items: MenuItemDef[] };
export interface Assets {
  menus: MenuDef[];
  pal: RGB[]; strings: Record<string, string[]>; dat: string[]; views: Record<string, ViewRec[]>;
  /** DESC 1000-3008: each computer character's name and description lines. */
  characters: Record<string, string[]>;
  txst: Record<string, TxSt>; scenarios: ScenarioInfo[];
  pict(id: number): Bitmap; cicn(id: number): Bitmap; font(family: string, size: number): FontData;
  /** Small colour icon 'ics8' id with its 'ics#' mask as alpha (tools/mac/icondec.py). */
  icon(id: number): Bitmap;
  /** Captured smoothed glyph sets (tools/glyphcap) for a family/size; [] when none. */
  smooth(family: string, size: number): SmoothSet[];
  /** The Mac's smoothed-text blend for fore colour `fore` (tools/glyphcap/blend.py):
   *  rows[dest pltt index][coverage level 0..15] = pltt index drawn; undefined when not measured. */
  blend(fore: RGB): number[][] | undefined;
  /** A raw resource copied by tools/convert.py game_data (manifest "bin"); throws on an unknown path. */
  bin(path: string): Uint8Array;
  /** Makes pict() and cicn() show these terrain/army/city/shield sets (null: the standard ones). */
  useSets(sets: Sets | null): void;
  /** The assets directory of a scenario, by its scenarios.json `file` ("scenarios/<slug>"). */
  scenarioDir(file: string): string;
  /** The CTY 10000 records (main.c sCityDescs): [cityIndex] -> the description with its '|'
   *  breaks kept, indexed by the record's #NNN. Parsed by tools/cty.py from the scenario file. */
  cty?: Record<string, string>;
  /** The scenario's CTY descriptions (assets/data/cty.json, tools/cty.py), read once. */
  cityDescs(file: string): Record<string, string>;
  /** The scenario's SPC descriptions of its ruins and temples, by site ordinal. */
  siteDescs(file: string): Record<string, string>;
  /** An app 'crsr' cursor (tools/mac/crsrdec.py): 16x16 RGBA and its hotspot. */
  cursor(id: number): Cursor;
}
export type Cursor = { image: Bitmap; hotX: number; hotY: number };
export type Glyph = { x: number; w: number; advance: number; offset: number };
export type FontMeta = { family: string; size: number; ascent: number; descent: number; leading: number; fRectHeight: number; firstChar: number; lastChar: number; widMax: number; kernMax: number; glyphs: Record<string, Glyph>; missing: Glyph };
export type FontData = { meta: FontMeta; strike: Bitmap };
/** One captured glyph: atlas columns [x, x+w) x rows [0, h), drawn at (pen + dx, baseline + dy). */
export type SmoothGlyph = { x: number; w: number; h: number; dx: number; dy: number; advance: number };
export type SmoothMeta = { family: string; size: number; fg: RGB; bg: RGB; ascent: number; descent: number; leading: number; widMax: number; glyphs: Record<string, SmoothGlyph> };
/** Glyphs as the Mac drew them in `fg` on `bg` (palette colours, alpha 0 outside the ink). */
export type SmoothSet = { meta: SmoothMeta; atlas: Bitmap };
/** blend.json: per measured fore colour, [dest pltt index][level 0..15] -> pltt index. */
export type SmoothBlend = { fores: RGB[]; table: number[][][] };
export type Manifest = { pict: number[]; cicn: number[]; icon?: number[]; fonts?: string[]; smooth?: string[]; blend?: string;
  bin?: string[]; scenarioDirs?: Record<string, string>; cursors?: number[]; sounds?: number[];
  sets?: Record<string, { pict: number[]; cicn: number[]; bin: string[] }>;
  /** tools/music.py: tune id -> assets/music file (src/audio/music.ts musicFile builds the same names). */
  music?: Record<string, string> };
/** The bin/scenarioDir/cursor accessors over loaded data (shared by loadAssets and loadAssetsFs). */
export function gameDataAccessors(bins: Map<string, Uint8Array>, dirs: Record<string, string>, cursors: Map<number, Cursor>,
  cty = new Map<string, Record<string, string>>(), spc = new Map<string, Record<string, string>>()):
  Pick<Assets, 'bin' | 'scenarioDir' | 'cursor' | 'cityDescs' | 'siteDescs'> {
  return {
    siteDescs: file => spc.get(file) ?? generatedSpc.get(file) ?? {},
    bin: path => { const b = bins.get(path); if (!b) throw new Error(`missing bin ${path}`); return b; },
    scenarioDir: file => { const d = dirs[file]; if (d === undefined) throw new Error(`missing scenario dir ${file}`); return d; },
    cursor: id => { const c = cursors.get(id); if (!c) throw new Error(`missing cursor ${id}`); return c; },
    // assets/data/cty.json (tools/cty.py): scenario file name -> { '#NNN' -> description }; each
    // host's loader pre-fills `cty` (the browser fetches, Node readFileSync)
    cityDescs: file => {
      const r = cty.get(file) ?? generatedCty.get(file);
      if (r === undefined) throw new Error(`missing cty ${file}`);
      return r;
    },
  };
}
/** The chosen sets' pictures, keyed "<set>/pict/<id>", laid over the standard ones. */
export function setSwitch(art: Map<string, Bitmap>, standard: Map<number, Bitmap>) {
  let dirs: string[] = [];
  const made = new Map<number, Bitmap>();
  const find = (kind: string, id: number) => {
    for (let i = dirs.length - 1; i >= 0; i--) {
      const hit = art.get(`${dirs[i]}/${kind}/${id}`);
      if (hit) return hit;
    }
    return undefined;
  };
  const sheet = (id: number) => find('pict', id) ?? standard.get(id);
  return {
    use: (sets: Sets | null) => {
      dirs = sets ? setDirs(sets) : [];
      made.clear();
      const city = find('pict', 25000);
      if (!city) return;
      made.set(30023, citySheet(city, sheet(30022)!, sheet(30023)!));
      made.set(30021, towerSheet(city, sheet(30021)!));
    },
    pict: (id: number) => made.get(id) ?? find('pict', id), cicn: (id: number) => find('cicn', id),
  };
}
export function blendLookup(b: SmoothBlend | null): (fore: RGB) => number[][] | undefined {
  const by = new Map<number, number[][]>();
  b?.fores.forEach((c, i) => by.set((c[0] << 16) | (c[1] << 8) | c[2], b.table[i]!));
  return fore => by.get((fore[0] << 16) | (fore[1] << 8) | fore[2]);
}
export function groupSmooth(sets: SmoothSet[]): (family: string, size: number) => SmoothSet[] {
  const by = new Map<string, SmoothSet[]>();
  for (const s of sets) { const k = `${s.meta.family}-${s.meta.size}`; by.set(k, [...(by.get(k) ?? []), s]); }
  return (family, size) => by.get(`${family}-${size}`) ?? [];
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`asset ${url}: HTTP ${r.status}`);
  return r;
}
async function json<T>(url: string): Promise<T> { return (await get(url)).json() as Promise<T>; }
/** A PNG's exact stored RGBA: no colour management and no premultiplication on decode (the
 *  assets are palette colours; an sRGB/display conversion would round them off the CLUT). */
async function png(url: string): Promise<Bitmap> {
  const bmp = await createImageBitmap(await (await get(url)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(bmp, 0, 0);
  bmp.close();
  return { width: c.width, height: c.height, rgba: g.getImageData(0, 0, c.width, c.height).data };
}
export async function loadAssets(base = '/assets'): Promise<Assets> {
  const [pal, strings, dat, views, txst, scenarios, menus, manifest] = await Promise.all([
    json<RGB[]>(`${base}/data/pltt1000.json`), json<Record<string, string[]>>(`${base}/data/strings.json`),
    json<string[]>(`${base}/data/dat1000.json`), json<Record<string, ViewRec[]>>(`${base}/data/views.json`),
    json<Record<string, TxSt>>(`${base}/data/txst.json`), json<ScenarioInfo[]>(`${base}/data/scenarios.json`),
    json<MenuDef[]>(`${base}/data/menus.json`), json<Manifest>(`${base}/manifest.json`),
  ]);
  const setArt = new Map<string, Bitmap>(), setBins: string[] = [];
  for (const [dir, set] of Object.entries(manifest.sets ?? {})) {
    await Promise.all([...set.pict.map(id => `pict/${id}`), ...set.cicn.map(id => `cicn/${id}`)]
      .map(async n => setArt.set(`${dir}/${n}`, await png(`${base}/sets/${dir}/${n}.png`))));
    setBins.push(...set.bin.map(b => `sets/${dir}/${b}.bin`));
  }
  const picts = new Map<number, Bitmap>(), art = setSwitch(setArt, picts), cicns = new Map<number, Bitmap>(), fonts = new Map<string, FontData>();
  await Promise.all(manifest.pict.map(async id => picts.set(id, await png(`${base}/pict/${id}.png`))));
  await Promise.all(manifest.cicn.map(async id => cicns.set(id, await png(`${base}/cicn/${id}.png`))));
  const icons = new Map<number, Bitmap>();
  await Promise.all((manifest.icon ?? []).map(async id => icons.set(id, await png(`${base}/icons/${id}.png`))));
  for (const f of manifest.fonts ?? []) {
    fonts.set(f, { meta: await json(`${base}/fonts/${f}.json`), strike: await png(`${base}/fonts/${f}.png`) });
  }
  const smooth = await Promise.all((manifest.smooth ?? []).map(async n =>
    ({ meta: await json<SmoothMeta>(`${base}/fonts/smooth/${n}.json`), atlas: await png(`${base}/fonts/smooth/${n}.png`) })));
  const blend = manifest.blend ? await json<SmoothBlend>(`${base}/${manifest.blend}`) : null;
  const bins = new Map<string, Uint8Array>(), cursors = new Map<number, Cursor>();
  await Promise.all([...(manifest.bin ?? []), ...setBins].map(async p => bins.set(p, new Uint8Array(await (await get(`${base}/${p}`)).arrayBuffer()))));
  if (manifest.cursors?.length) {
    const hot = await json<Record<string, { hotX: number; hotY: number }>>(`${base}/data/cursors.json`);
    await Promise.all(manifest.cursors.map(async id =>
      cursors.set(id, { image: await png(`${base}/cursors/${id}.png`), hotX: hot[String(id)]!.hotX, hotY: hot[String(id)]!.hotY })));
  }
  const cty = await json<Record<string, Record<string, string>>>(`${base}/data/cty.json`);
  const spc = await json<Record<string, Record<string, string>>>(`${base}/data/spc.json`);
  const characters = await json<Record<string, string[]>>(`${base}/data/characters.json`);
  const need = <T>(m: Map<any, T>, k: any, what: string) => { const v = m.get(k); if (!v) throw new Error(`missing ${what} ${k}`); return v; };
  return { characters, pal, strings, dat, views, txst, scenarios, menus,
    useSets: art.use, pict: id => art.pict(id) ?? need(picts, id, 'PICT'), cicn: id => art.cicn(id) ?? need(cicns, id, 'cicn'), icon: id => need(icons, id, 'icon'),
    font: (fam, size) => need(fonts, `${fam}-${size}`, 'font'), smooth: groupSmooth(smooth), blend: blendLookup(blend),
    ...gameDataAccessors(bins, manifest.scenarioDirs ?? {}, cursors,
      new Map(Object.entries(cty)), new Map(Object.entries(spc))) };
}

/** The original's 'snd ' resources, copied one-time from warlords2-decompile/assets/sounds
 *  into assets/sounds/<id>-<name>.wav (manifest key "sounds" lists the ids; tools/convert.py
 *  preserves the key). The numeric prefix is the snd id (main.c's SND_ defines), the name
 *  the resource's, lowercased. */
const SOUND_NAMES: Record<number, string> = {
  1000: 'army', 1001: 'army2', 1002: 'chord', 1003: 'ding', 1004: 'dramatic',
  1005: 'orch', 1006: 'splash', 1007: 'turn', 1008: 'vbegin', 1009: 'vgold00',
  1010: 'vgold01', 1011: 'vgold01a', 1012: 'vgreet0', 1013: 'vhero00', 1014: 'vhero01',
  1015: 'vlose05', 1016: 'vlose10', 1017: 'vlose15', 1018: 'vlose20', 1019: 'vlose25',
  1020: 'vlose35', 1021: 'vmess00', 1022: 'vmess01', 1023: 'vmess02', 1024: 'vmess03',
  1025: 'vmoment', 1026: 'vquit', 1027: 'vwin05', 1028: 'vwin05a', 1029: 'vwin10',
  1030: 'vwin15', 1031: 'vwin20', 1032: 'vwin25', 1033: 'vwin30', 1034: 'vwin35',
  1035: 'war',
};

const soundCache = new Map<string, Promise<ArrayBuffer>>();

/** Fetches assets/sounds/<id>-<name>.wav once and caches the bytes; the caller decodes
 *  them with AudioContext.decodeAudioData (src/audio). Rejects on an unknown id or a
 *  failed fetch (a missing file is a deployment bug, unlike a silent optional asset). */
export async function soundFile(base: string, id: number): Promise<ArrayBuffer> {
  const name = SOUND_NAMES[id];
  if (!name) throw new Error(`unknown sound ${id}`);
  const url = `${base}/sounds/${id}-${name}.wav`;
  let p = soundCache.get(url);
  if (!p) {
    p = (async () => {
      const r = await fetch(url);
      if (!r.ok) throw new Error(`asset ${url}: HTTP ${r.status}`);
      return r.arrayBuffer();
    })();
    soundCache.set(url, p);
  }
  return p;
}
