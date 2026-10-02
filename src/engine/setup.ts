// Game setup rules: option presets and the difficulty rating.
export type Level = 'knight' | 'lord' | 'warlord' | 'off' | 'human';

export interface Options {
  neutral: 0 | 1 | 2; // Average / Strong / Active
  razing: 'always' | 'onCapture' | 'never';
  quests: boolean;
  viewEnemies: boolean;
  hiddenMap: boolean;
  diplomacy: boolean;
  viewProduction: boolean;
  intenseCombat: boolean;
  militaryAdvisor: boolean;
  quickStart: boolean;
  randomTurns: boolean;
}

// main.c:6879 ApplyOptionsPreset
export const PRESETS: Record<'beginner' | 'intermediate' | 'advanced', Options> = {
  beginner: {
    neutral: 0, razing: 'always', quests: false, viewEnemies: true, hiddenMap: false, diplomacy: false,
    viewProduction: true, intenseCombat: false, militaryAdvisor: true, quickStart: false, randomTurns: false,
  },
  intermediate: {
    neutral: 1, razing: 'onCapture', quests: true, viewEnemies: false, hiddenMap: false, diplomacy: true,
    viewProduction: true, intenseCombat: true, militaryAdvisor: true, quickStart: false, randomTurns: false,
  },
  advanced: {
    neutral: 2, razing: 'never', quests: true, viewEnemies: false, hiddenMap: true, diplomacy: true,
    viewProduction: false, intenseCombat: true, militaryAdvisor: true, quickStart: false, randomTurns: false,
  },
};

const KEYS = Object.keys(PRESETS.beginner) as (keyof Options)[];

// main.c:6929 MatchingOptionsPreset (PPC FUN_10059d30)
export function matchPreset(o: Options): 'beginner' | 'intermediate' | 'advanced' | 'custom' {
  for (const name of ['beginner', 'intermediate', 'advanced'] as const) {
    if (KEYS.every((k) => PRESETS[name][k] === o[k])) return name;
  }
  return 'custom';
}

// main.c:7008 DifficultyOptionsTerm (PPC FUN_100584c8)
export function difficultyOptionsTerm(o: Options): number {
  let opt =
    3 * (o.neutral + (o.diplomacy ? 1 : 0) + (o.quests ? 1 : 0) + (o.hiddenMap ? 1 : 0)) -
    (o.viewEnemies ? 1 : 0) +
    (o.viewProduction ? 0 : 1);
  if (o.razing === 'onCapture') opt += 3;
  else if (o.razing === 'never') opt += 6;
  return opt > 19 ? 20 : opt;
}

// main.c:7040 CalcDifficultyRatingSides: each computer side adds (level+1)*80/(3n); none -> 80; >77 -> 80
export function difficultyRating(o: Options, levels: Level[]): number {
  let sum = 0;
  let n = 0;
  for (const l of levels) {
    const code = l === 'knight' ? 1 : l === 'lord' ? 2 : l === 'warlord' ? 3 : 0;
    if (code >= 1) {
      sum += code * 80;
      n++;
    }
  }
  let ai = n ? Math.trunc(sum / (n * 3)) : 80;
  if (ai > 77) ai = 80;
  return difficultyOptionsTerm(o) + ai;
}
