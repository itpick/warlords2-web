// Game > Game Settings (View 3030, PPC FUN_1007b218 / OK handler FUN_1008b804): for each living
// side, Human (gs+0xd0 == 0), Enhanced (gs+0xf0: new units +2 strength, the AI's production
// score +2) and Observe (gs+0x148: the computer side's moves are shown). A current side that is
// switched to computer play has its turn taken over by the AI at once.
import { handle } from './registry';
import { aiTurn } from './ai';
import { advanceToNextPlayer, beginHumanTurn } from './turn';

handle('gameSettings', (s, c, w, ev) => {
  if (s.over) throw new Error('gameSettings: the game is over');
  if (s.pending || s.decision) throw new Error('gameSettings: a choice waits');
  // The original can play computers only; this replica's turn loop needs one human.
  if (!s.players.some((p, i) => p.alive && c.players[i]?.human)) throw new Error('gameSettings: no human side left');
  s.players.forEach((p, i) => {
    const set = c.players[i];
    if (!p.alive || !set) return;
    p.human = set.human;
    p.enhanced = set.enhanced;
    p.observe = set.observe;
  });
  if (s.players[s.current]!.human) return;
  aiTurn(s, w, s.current, ev);
  if (advanceToNextPlayer(s, w, ev)) beginHumanTurn(s, w, s.current, ev);
});
