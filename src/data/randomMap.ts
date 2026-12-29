// A generated map as a scenario. Its file name carries the seed, the four sliders and the four
// sets ("random/<seed>-<water><hills><cities><forest>-<terrain><army><city><shield>", then "-a"
// when cities can produce allies), so a save or a reload rebuilds it exactly.
import type { Assets, ScenarioInfo } from './assets';
import { le16, macRoman } from './bytes';
import { scnSides, scnSites, type ScenarioData } from './scenario';
import { generatedCty, generatedSpc } from './generated';
import { generateMap } from '../engine/randmap';
import type { MapChoices } from '../engine/randmap/setup';
import { DEFAULT_SETS, SET_NAMES, type Sets } from './sets';

export const isRandomFile = (file: string): boolean => file.startsWith('random/');

export function randomFile(seed: number, c: MapChoices, s: Sets = DEFAULT_SETS, allies = false): string {
  return `random/${seed}-${c.water}${c.hills}${c.cities}${c.forest}-${s.terrain}${s.army}${s.city}${s.shield}${allies ? '-a' : ''}`;
}

function parse(file: string): { seed: number; choices: MapChoices; sets: Sets; allies: boolean } {
  const m = /^random\/(\d+)-([0-7])([0-7])([0-7])([0-7])(?:-([0-2])([01])([01])([01]))?(-a)?$/.exec(file);
  if (!m) throw new Error(`not a random map: ${file}`);
  const n = m.slice(1, 10).map(v => Number(v ?? 0)) as number[];
  return {
    seed: n[0]!,
    choices: { water: n[1]!, hills: n[2]!, cities: n[3]!, forest: n[4]! },
    sets: { terrain: n[5]!, army: n[6]!, city: n[7]!, shield: n[8]! },
    allies: m[10] !== undefined,
  };
}

export const randomSets = (file: string): Sets => parse(file).sets;

/** The unit table (DAT 30000, or the army set's DAT 20000) and overview colours (DAT 30020). */
export function setTables(a: Assets, sets: Sets): { army: Uint8Array | null; mapColor: Uint8Array | null } {
  const terrain = SET_NAMES.terrain[sets.terrain];
  return {
    army: sets.army ? a.bin('sets/spectremia-armies/ARMY.bin') : null,
    mapColor: terrain === 'Ice World' ? a.bin('sets/ice-world/MAPCOLOR.bin')
      : terrain === 'Mudflats' ? a.bin('sets/mudflats/MAPCOLOR.bin') : null,
  };
}

/** "#NNN|line|line|\r" records, keyed by number (as tools/cty.py reads the shipped ones). */
function descriptions(text: Uint8Array): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rec of macRoman(text).split('\r')) {
    const m = /#(\d+)\|(.*)/.exec(rec);
    if (m) out[String(Number(m[1]))] = m[2]!.replace(/[ |]+$/, '');
  }
  return out;
}

const cache = new Map<string, ScenarioData>();

export function randomScenario(a: Assets, file: string): ScenarioData {
  const hit = cache.get(file);
  if (hit) return hit;
  const { seed, choices, sets, allies } = parse(file);
  const f = (n: string) => a.bin(`data/randmap/${n}.bin`);
  const made = generateMap(
    { dat1010: f('dat1010'), string: f('string'), error: f('error'), file: f('file'),
      scn30000: sets.terrain === 1 ? a.bin('sets/ice-world/SCN.bin') : f('scn30000'),
      terrinfo: sets.terrain === 2 ? a.bin('sets/mudflats/TERRINFO.bin') : f('terrinfo'),
      armytype: setTables(a, sets).army ?? f('armytype') },
    seed, choices, allies);
  generatedCty.set(file, descriptions(made.cty));
  generatedSpc.set(file, descriptions(made.spc));
  const scenario = { file, scn: made.scn, map: made.map, roads: made.roads, sgn: made.sgn };
  cache.set(file, scenario);
  return scenario;
}

/** What Game Setup shows of a scenario (the picker's list entry for shipped ones). */
export function randomInfo(a: Assets, file: string): ScenarioInfo {
  const { scn } = randomScenario(a, file);
  a.useSets(randomSets(file));
  return {
    file, name: 'A Random World', title: 'A Random World', description: '',
    cities: le16(scn, 0x157b), ruins: scnSites(scn).length, players: scnSides(scn).filter(s => s.used).length,
    sides: scnSides(scn).map(s => ({ name: s.name, used: s.used })),
  };
}
