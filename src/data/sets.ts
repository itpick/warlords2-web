// The art and army sets "A Random World" offers: the original's Terrain, Armies, Cities and
// Shields folders. Index 0 is the standard set built into Grasslands.
export const SET_NAMES = {
  terrain: ['Grasslands', 'Ice World', 'Mudflats'],
  army: ['Standard', 'Spectremia'],
  city: ['Standard', 'Spectremia'],
  shield: ['Standard', 'Elemental'],
} as const;

export type Sets = { terrain: number; army: number; city: number; shield: number };
export const DEFAULT_SETS: Sets = { terrain: 0, army: 0, city: 0, shield: 0 };

/** The assets/sets directories in use, in the order their pictures override each other. */
export function setDirs(s: Sets): string[] {
  return [
    ['', 'ice-world', 'mudflats'][s.terrain]!,
    ['', 'spectremia-armies'][s.army]!,
    ['', 'spectremia-cities'][s.city]!,
    ['', 'elemental-shields'][s.shield]!,
  ].filter(d => d !== '');
}
