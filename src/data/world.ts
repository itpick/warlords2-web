// The read-only world data a game runs on (resources tools/convert.py game_data copies raw).
import type { Assets } from './assets';
import type { ScenarioData } from './scenario';
import { parseHeroNames, parseItemDefs, parseUnitTable, type HeroName, type ItemDef, type UnitType } from './units';

/** Everything the engine reads but never changes. `aiNb` is the scenario's 'AI  ' 10000 (the city
 *  neighbour table, 100 x 6 indices then 100 x 6 distances: PPC FUN_1001db60 takes it as is) and
 *  `overview` its PICT 10001 (224x312 pltt 1000 indices: FUN_1002869c draws it instead of building
 *  the overview); either is absent for a map without the resource (a random map). */
export interface World {
  scenario: ScenarioData; units: UnitType[]; heroNames: HeroName[][]; mapColor: Uint8Array; items: ItemDef[];
  aiNb?: Uint8Array; overview?: Uint8Array;
}

/** A raw resource the converter wrote only when the scenario has it. */
function optionalBin(a: Assets, path: string): Uint8Array | undefined {
  try { return a.bin(path); } catch { return undefined; }
}

/** main.c GameInit (SCN/MAP/RD), LoadArmySprites (DAT 30000), LoadTerrainSprites (DAT 30010-30017
 *  hero names, DAT 30020 MAPCOLOR); PPC FUN_10039180 (items). */
export function loadWorld(a: Assets, scenarioFile: string): World {
  const d = a.scenarioDir(scenarioFile);
  return {
    scenario: { file: scenarioFile, scn: a.bin(`${d}/SCN.bin`), map: a.bin(`${d}/MAP.bin`), roads: a.bin(`${d}/RD.bin`) },
    units: parseUnitTable(a.bin('terrain/Grasslands/DAT30000.bin')),
    heroNames: Array.from({ length: 8 }, (_, p) => parseHeroNames(a.bin(`terrain/Grasslands/DAT${30010 + p}.bin`))),
    mapColor: a.bin('terrain/Grasslands/DAT30020.bin'),
    // The original reads 'ITM ' 10000 from each scenario file (PPC FUN_10039180). The app's DAT 1011
    // stands in for it only because every shipped scenario's ITM 10000 is byte-equal to it (verified).
    items: parseItemDefs(a.bin('data/DAT1011.bin')),
    aiNb: optionalBin(a, `${d}/AI.bin`),
    overview: optionalBin(a, `${d}/OV.bin`),
  };
}
