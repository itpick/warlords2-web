// Build > Raze (main.c ShowCityWindow's bldR[1] branch, PPC FUN_1004f388): razing is allowed
// only with the game option "always" (sRazingCities == 0); the window's AskYesNo asks first.
// The raze itself: notoriety Dice(1,25,0) + 100 (FUN_1004f664), the city to 0x0F, its 2x2
// stamped with the razer's ruin tiles (ClearCityToRuin / razeCity), production cleared, the
// window closes as if cancelled (done = true, cancelled = true).
import type { World } from '../data/world';
import type { GameState } from './state';
import { handle } from './registry';
import { dice } from './rng';
import { razeCity } from './victory';

handle('raze', (s, c, w, ev) => {
  const city = s.cities[c.city];
  if (!city || c.city >= s.cityCount || city.owner !== s.current) throw new Error(`raze: city ${c.city} is not the current player's`);
  if (s.options.razing !== 'always') throw new Error('raze: the game option does not allow razing');
  s.players[s.current]!.notoriety += dice(s, 1, 25, 0) + 100;   // FUN_1004f664
  razeCity(s, c.city, s.current);                               // FUN_1004f438 (city 0x0F, tiles, prod -1)
  ev.push({ type: 'razed', city: c.city });
});
