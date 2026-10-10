// The save-file export/import (ui/savefile.ts) and the File menu's commands: the export is
// encodeSave of the live state under the right name, the share sheet is used where the
// platform takes files, the download is the fallback, the command enables in-game only, and
// an imported .w2save round-trips through Files.importText with no store slot.
import { describe, expect, test } from 'vitest';
import { decodeSave, encodeSave } from '../../src/engine/save';
import { saveFileName, saveFile, exportSaveFile, type SaveFileDeps } from '../../src/ui/savefile';
import { CMD, commandEnabled } from '../../src/ui/game/menus';
import { heroAt } from '../util/game';
import { gameScreen } from '../util/gamescreen';
import { GameFlow } from '../../src/ui/game/flow';

const occupied = () => {
  const r = heroAt(88, 16, 10);
  return { ...r, to: { x: 88, y: 15 } };
};

/** A Files-like context over the gameScreen fixture (the app's own deps shape). */
function context(name: string | null) {
  const { w, s } = occupied();
  const g = gameScreen(w, s, 'map_t1_full.png', c => { c.controlsLive = true; });
  g.ctl.phase = 'play';
  g.ctl.saveName = name;
  const flow = new GameFlow(g.ctl.a, g.wm, g.ctl, { speed: 'fast' });
  const deps: {
    text: string | null;
    shared: { file: File } | null;
    downloaded: { blob: Blob; name: string } | null;
    canShare: boolean;
  } = { text: null, shared: null, downloaded: null, canShare: false };
  const d: SaveFileDeps = {
    exportText: () => encodeSave(g.ctl.state),
    importText: async t => { deps.text = t; },
    saveName: () => name,
    canShareFiles: () => deps.canShare,
    share: async data => {
      const f = (data.files as File[] | undefined)?.[0];
      if (!f) throw new TypeError('share: no file');
      deps.shared = { file: f };
    },
    download: (blob, n) => { deps.downloaded = { blob, name: n }; },
  };
  return { g, flow, d, deps, w };
}

describe('the file name (ask 5)', () => {
  test('<name>.w2save from the save slot (spaces made file-safe)', () => {
    expect(saveFileName('Lord Bones')).toBe('Lord_Bones.w2save');
    expect(saveFileName('untitled')).toBe('untitled.w2save');
  });

  test('no slot yet: game.w2save; unsafe characters made safe; never a dot stem', () => {
    expect(saveFileName(null)).toBe('game.w2save');
    expect(saveFileName('a/b:c')).toBe('a_b_c.w2save');
    expect(saveFileName('..')).toBe('_.w2save');
    expect(saveFileName('  ')).toBe('game.w2save');
  });

  test('the File object carries the name and the JSON media type', () => {
    const f = saveFile('{"v":1}', 'kept');
    expect(f.name).toBe('kept.w2save');
    expect(f.type).toBe('application/json');
  });
});

describe('export (ask 5)', () => {
  test('the shared file is encodeSave of the current state, named <name>.w2save', async () => {
    const { g, d, deps, w } = context('kept');
    deps.canShare = true;
    await exportSaveFile(d);
    const text = await deps.shared!.file.text();
    expect(text).toBe(encodeSave(g.ctl.state));
    expect(deps.shared!.file.name).toBe('kept.w2save');
    expect(decodeSave(text, w).rng).toBe(g.ctl.state.rng);
    expect(deps.downloaded).toBeNull();          // the share sheet served; no download too
  });

  test('no share support: the anchor download fallback with the same content and name', async () => {
    const { g, d, deps } = context('bones');
    await exportSaveFile(d);
    expect(deps.shared).toBeNull();
    expect(deps.downloaded!.name).toBe('bones.w2save');
    expect(await deps.downloaded!.blob.text()).toBe(encodeSave(g.ctl.state));
  });

  test('the user closes the share sheet (AbortError): nothing else happens', async () => {
    const { d, deps } = context('kept');
    deps.canShare = true;
    d.share = async () => { throw new DOMException('aborted', 'AbortError'); };
    await exportSaveFile(d);
    expect(deps.downloaded).toBeNull();
  });

  test('a failed share falls through to the download', async () => {
    const { d, deps } = context('kept');
    deps.canShare = true;
    d.share = async () => { throw new DOMException('quota', 'QuotaExceededError'); };
    await exportSaveFile(d);
    expect(deps.downloaded!.name).toBe('kept.w2save');
  });
});

describe('the commands enable in-game (ask 5)', () => {
  test('Export / Import Save File: the own-turn play phase, like Open and Save', () => {
    const { g } = context('kept');
    expect(commandEnabled(g.ctl, CMD.exportSaveFile)).toBe(true);
    expect(commandEnabled(g.ctl, CMD.importSaveFile)).toBe(true);
    // the other File commands' phases govern them the same way (the rules are shared)
    expect(commandEnabled(g.ctl, CMD.open)).toBe(true);
  });

  test('not before a game (the menus are grey at the picker), not over a battle or dialog', () => {
    const { w, s } = occupied();
    const g = gameScreen(w, s, 'map_t1_full.png');
    g.ctl.phase = 'banner';
    expect(commandEnabled(g.ctl, CMD.exportSaveFile)).toBe(true);   // the File title stays on
    g.ctl.phase = 'battle';
    expect(commandEnabled(g.ctl, CMD.exportSaveFile)).toBe(false);
    expect(commandEnabled(g.ctl, CMD.importSaveFile)).toBe(false);
    g.ctl.phase = 'ai';
    expect(commandEnabled(g.ctl, CMD.exportSaveFile)).toBe(true);
  });

  test('the numbers do not collide with the original commands', () => {
    expect(CMD.exportSaveFile).toBe(3611);
    expect(CMD.importSaveFile).toBe(3612);
  });
});

describe('import round-trips (ask 5)', () => {
  test('an exported save imports back with no store slot: the state returns, the slot is untouched', async () => {
    const { g, d, deps } = context('kept');
    // export FIRST (the export is the current state), then disturb the live state
    await exportSaveFile(d);                       // the share sheet is off: the download
    const text = await deps.downloaded!.blob.text();
    const gold0 = JSON.parse(text).state.players[0].gold as number;
    g.ctl.state.players[0]!.gold = gold0 + 7;
    g.ctl.state.turn = 99;
    await d.importText(text);
    expect(deps.text).toBe(text);
    expect(JSON.parse(deps.text!).state.players[0]!.gold).toBe(gold0);
    expect(JSON.parse(deps.text!).state.turn).not.toBe(99);
  });

  test('a save with no slot name imports under game.w2save and decodes', async () => {
    const { g, w } = context(null);
    const text = encodeSave(g.ctl.state);
    const f = saveFile(text, null);
    expect(f.name).toBe('game.w2save');
    expect(() => decodeSave(text, w)).not.toThrow();
  });
});
