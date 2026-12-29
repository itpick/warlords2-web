// The read-only world data a game runs on (resources tools/convert.py game_data copies raw).
import type { Assets } from './assets';
import type { ScenarioData } from './scenario';
import { isRandomFile, randomScenario, randomSets, setTables } from './randomMap';
import { parseHeroNames, parseItemDefs, parseUnitTable, type HeroName, type ItemDef, type UnitType } from './units';

/** Everything the engine reads but never changes. */
export interface World { scenario: ScenarioData; units: UnitType[]; heroNames: HeroName[][]; mapColor: Uint8Array; items: ItemDef[] }

/** main.c GameInit (SCN/MAP/RD), LoadArmySprites (DAT 30000), LoadTerrainSprites (DAT 30010-30017
 *  hero names, DAT 30020 MAPCOLOR); PPC FUN_10039180 (items). */
export function loadWorld(a: Assets, scenarioFile: string): World {
  const shipped = (): ScenarioData => {
    const d = a.scenarioDir(scenarioFile);
    return { file: scenarioFile, scn: a.bin(`${d}/SCN.bin`), map: a.bin(`${d}/MAP.bin`), roads: a.bin(`${d}/RD.bin`), sgn: a.bin(`${d}/SGN.bin`) };
  };
  const sets = isRandomFile(scenarioFile) ? randomSets(scenarioFile) : null;
  const own = sets ? setTables(a, sets) : null;
  a.useSets(sets);
  return {
    scenario: isRandomFile(scenarioFile) ? randomScenario(a, scenarioFile) : shipped(),
    units: parseUnitTable(own?.army ?? a.bin('terrain/Grasslands/DAT30000.bin')),
    heroNames: Array.from({ length: 8 }, (_, p) => parseHeroNames(a.bin(`terrain/Grasslands/DAT${30010 + p}.bin`))),
    mapColor: own?.mapColor ?? a.bin('terrain/Grasslands/DAT30020.bin'),
    // The original reads 'ITM ' 10000 from each scenario file (PPC FUN_10039180). The app's DAT 1011
    // stands in for it only because every shipped scenario's ITM 10000 is byte-equal to it (verified).
    items: parseItemDefs(a.bin('data/DAT1011.bin')),
  };
}
