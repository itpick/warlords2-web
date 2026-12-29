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

/** The scenario's sides as the setup sees them (assets ScenarioInfo.sides). */
export interface SetupScenario { sides: { name: string; used: boolean }[] }

export type ComputerLevel = 'knight' | 'lord' | 'warlord';
export type PresetName = 'beginner' | 'intermediate' | 'advanced' | 'custom';

/** The Game Setup choices (View 3024; main.c:8147 ShowGameSetup's selectedSide/computerSkill
 *  and the sOpt* globals). */
export interface SetupState {
  scenario: number;
  /** character: a computer side's card 1..8 (View 3022), 0 or absent the standard one. */
  sides: { name: string; used: boolean; level: Level; character?: number }[];
  selectedSide: number;
  computerLevel: ComputerLevel;
  preset: PresetName;
  options: Options;
  greatest: boolean;
  /** main.c:7504 aiAssigned: the original rates the game state's AI players, and a fresh SCN
   *  has none until a side or level radio is clicked (or "I am the Greatest" is checked). */
  aiAssigned: boolean;
}

/** Defaults: the first used side human, other used sides Knight, unused sides off, Beginner. */
export function newSetup(scn: SetupScenario, scenario: number): SetupState {
  const first = Math.max(0, scn.sides.findIndex(s => s.used));
  const st: SetupState = {
    scenario,
    sides: scn.sides.map(s => ({ name: s.name, used: s.used, level: 'off' as Level })),
    selectedSide: first, computerLevel: 'knight', preset: 'beginner',
    options: { ...PRESETS.beginner }, greatest: false, aiAssigned: false,
  };
  syncSetupLevels(st);
  return st;
}

/** A change of level drops the side's character (PPC FUN_10059b7c: gs+0xE0 = 0). */
function setLevel(s: SetupState['sides'][number], level: Level): void {
  if (s.level !== level) delete s.character;
  s.level = level;
}

/** A side that can have a character: the computer's (View 3020 'chaN' is dimmed for the others). */
export const isComputer = (l: Level): boolean => l !== 'human' && l !== 'off';

/** main.c:8183 the per-side levels from the setup: unused off, the chosen side human, others the
 *  computer level (every one a Warlord with "I am the Greatest"); the preset follows the options. */
export function syncSetupLevels(st: SetupState): void {
  st.sides.forEach((s, i) => {
    setLevel(s, !s.used ? 'off' : i === st.selectedSide ? 'human' : st.greatest ? 'warlord' : st.computerLevel);
  });
  st.preset = matchPreset(st.options);
}

/** main.c:7591 the View 3024 rating: CalcDifficultyRating over the sides once AI players are
 *  assigned, else CalcDifficultyRatingNoAI (options term + 80). */
export function setupRating(st: SetupState): number {
  return difficultyRating(st.options, st.aiAssigned ? st.sides.map(s => s.level) : []);
}

/** The Game Setup clicks that change the setup (View 3024's radios and 'grea' checkbox). */
export type SetupCommand =
  | { type: 'setupSide'; side: number }
  | { type: 'setupLevel'; level: ComputerLevel }
  | { type: 'setupGreatest' }
  // the preset popup and Edit Options
  | { type: 'setupPreset'; preset: Exclude<PresetName, 'custom'> }
  | { type: 'setupOptions'; options: Options }
  // View 3020 "More Choices"
  | { type: 'setupMore' }
  | { type: 'setupRoller'; side: number }
  | { type: 'setupGreatestAll' }
  | { type: 'setupFewer' }
  // View 3022 "Side Setup" OK, the unchecked 'chaN', and 'sele' "Select Random Characters"
  | { type: 'setupCharacter'; side: number; character: number; name?: string }
  | { type: 'setupRandomCharacters'; characters: number[] };

/** 'Roll' 3020: the order a More Choices roller steps through (PPC FUN_10059b7c). */
export const ROLLER: Level[] = ['human', 'knight', 'lord', 'warlord', 'off'];

/** Begin Game is dimmed under two playing sides (main.c RunMoreGameSetup). The replica also
 *  needs a human: without one its game stops at once (engine/turn.ts 'noHuman'). */
export function canBegin(st: SetupState): boolean {
  return st.sides.filter(s => s.level !== 'off').length >= 2 && st.sides.some(s => s.level === 'human');
}

/** main.c:7611-7659 (RunEasyGameSetup's mouse-down branches) as pure transitions: each sets
 *  aiAssigned and re-syncs the levels. The input is never changed. */
export function applySetup(st: SetupState, c: SetupCommand): SetupState {
  const n = structuredClone(st);
  switch (c.type) {
    case 'setupSide':
      if (!n.sides[c.side]?.used) return n;   // main.c:7697 SetupSlotUnused: not selectable
      n.selectedSide = c.side; n.aiAssigned = true;
      syncSetupLevels(n);
      break;
    case 'setupLevel':
      n.computerLevel = c.level; n.aiAssigned = true;
      syncSetupLevels(n);
      break;
    case 'setupGreatest':
      // FUN_1005aac8: checking it makes every side a Warlord and moves the Computer Level
      // radio to Warlord; unchecking only clears the flag.
      n.greatest = !n.greatest;
      if (n.greatest) { n.computerLevel = 'warlord'; n.aiAssigned = true; }
      syncSetupLevels(n);
      break;
    case 'setupPreset':
      n.options = { ...PRESETS[c.preset] }; n.preset = c.preset;
      break;
    case 'setupOptions':
      n.options = { ...c.options }; n.preset = matchPreset(n.options);
      break;
    // The More Choices commands edit the sides one by one, so they must not re-sync the levels
    // from the easy view's two radios.
    case 'setupMore':
      n.aiAssigned = true;                      // its rating always counts the sides' levels
      break;
    case 'setupRoller': {
      const s = n.sides[c.side];
      if (s?.used) setLevel(s, ROLLER[(ROLLER.indexOf(s.level) + 1) % ROLLER.length]!);
      break;
    }
    case 'setupGreatestAll':
      // FUN_1005aac8 on View 3020: every playing slot, the human's too, becomes a Warlord.
      n.greatest = !n.greatest;
      if (n.greatest) { n.computerLevel = 'warlord'; for (const s of n.sides) if (s.used) setLevel(s, 'warlord'); }
      break;
    case 'setupCharacter': {
      const s = n.sides[c.side];
      if (!s || !isComputer(s.level)) break;
      s.character = c.character;
      if (c.name !== undefined) s.name = c.name;
      break;
    }
    case 'setupRandomCharacters':
      // FUN_1005b938: a card 1..8 for every computer side
      n.sides.forEach((s, i) => { if (isComputer(s.level)) s.character = c.characters[i] ?? 0; });
      break;
    case 'setupFewer': {
      // FUN_10057e5c: 'side' = the first human side, 'comp' = the first computer side's level
      const human = n.sides.findIndex(s => s.level === 'human');
      if (human >= 0) n.selectedSide = human;
      const ai = n.sides.find(s => s.level !== 'human' && s.level !== 'off')?.level;
      if (ai) n.computerLevel = ai as ComputerLevel;
      syncSetupLevels(n);
      break;
    }
  }
  return n;
}
