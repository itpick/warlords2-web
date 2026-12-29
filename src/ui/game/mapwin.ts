// The map document window (save name, or "untitled"): the map view, the turn strip (TTurnView), the scroll
// bars and the grow box. drawMapView transliterates main.c DrawMapInWindow in its draw order:
// terrain, roads, port anchors, sites then cities, army sprites, stack flags, the path preview,
// the selection halo with the selected sprite. Left out: the defend indicator, city labels,
// vectoring dots and signposts (remake-only), and the Hidden Map fog (milestone 5); without
// Hidden Map every tile is known, so nothing on the map is hidden either.
import type { Port } from '../../gfx/port';
import { rect, type Rect } from '../../gfx/bitmap';
import { docFrame, drawDocWindow, drawGrowBox, drawScrollBar } from '../../gfx/chrome';
import { PATH_RING, PATH_RING_CROSSED } from '../../gfx/art';
import { drawArmyGhost, drawArmySprite, drawKeyed, drawPortAnchor, drawSmallShield, armySheet } from '../../gfx/sprites';
import { MAP_H, MAP_W, TILE, T, roadTile } from '../../data/scenario';import { isRazed, terrainAt, tileAt } from '../../engine/terrain';
import { HERO } from '../../data/units';
import { EMPTY } from '../../engine/armies';
import { ARMY_EMBARKED_BIT, unitNaval } from '../../engine/move';
import { fogBit } from '../../engine/fog';
import { PLANTED } from '../../engine/heroact';
import { ITEM_ST_GROUND } from '../../engine/heroes';
import type { Army, City, GameState } from '../../engine/state';
import type { Win } from '../wm';
import type { KeyEv, MouseEv } from '../events';
import { MapInput } from './mapinput';
import type { GameController } from './controller';
import { drawEmbossedString } from '../../gfx/controls';
import { CREAM } from '../../gfx/controls';
import { SCROLLBAR } from './layout';
import { copyPixels } from './scaled';

const TERRAIN_TILES_PER_SHEET = 96, TERRAIN_COLS = 16;   // PICT 30022 / 30023: 16 x 6 tiles of 40x40
const ROADS_PER_ROW = 13, ROAD_STRIDE = 48;               // PICT 30021 (PPC_0001.c:2992)
const PENNANT_TOP = [29, 38, 47, 56];                     // main.c kPennantTop
const SHIELD_SLOT_W = 16, SHIELD_ICON_W = 11;             // main.c SHIELD_SLOT_W / SHIELD_ICON_W
const TURN_TEXT_X = 3;                                    // main.c TURN_TEXT_X
const POLE_DARK = 14, POLE_LIGHT = 13;                    // stack flag pole, pltt 1000 indices

/** The records on the map (main.c skips +0x16 == 0xFF and off-map coordinates). */
const onMap = (a: Army) => a.types[0] !== EMPTY && a.x >= 0 && a.y >= 0 && a.x < MAP_W && a.y < MAP_H;

/** PPC FUN_10039ec8 (PPC_0002.c:1324; main.c SiteTilesFor), the tile a site shows to player
 *  `viewer`: a temple (sType 2) 11; a site that is not hidden (+0x1C hard == 0) 12, the ruin; a
 *  hidden one the viewer has not found (+0x1E known mask) 9 (plain land: not drawn) with quests
 *  on (gs+0x11E), else 10. The scenario's own tile byte plays no part. */
export function siteTile(s: Pick<GameState, 'options'>, c: Pick<City, 'sType' | 'site'>, viewer: number): number {
  if (c.sType === 2) return 11;
  if (!c.site.hard) return 12;
  if (!((c.site.known ?? 0) & (1 << viewer)) && s.options.quests) return 9;
  return 10;
}

/** The map at TILE*sc px tiles, clipped to the view, in screen coordinates via the port origin.
 *  Everything inside is one of three transforms: a tile rect scaled by `sc` (terrain, roads,
 *  sites), a fixed-size sprite anchored inside a tile (armies, flags, the halo, the rings) or a
 *  fixed-size overlay centred on a tile (the WAR explosion). `viewer` (null without Hidden Map
 *  or on the hot-seat host where s.current already picks the fog) is the multiplayer claimed
 *  side whose fog bits mask the map (the spec's Phase C): an unexplored tile draws plain land
 *  and nothing on it (main.c DrawMapInWindow's FogGetBit checks, PPC FUN_10039230). */
/** The Standard banner's cell in a side's army sheet. */
const STANDARD_SPRITE = 29;

export function drawMapView(p: Port, ctl: GameController): void {
  const s = ctl.drawState(), w = ctl.w, sc = ctl.tile(), L = ctl.layout, v = ctl.view;
  const viewW = L.mapViewW, viewH = L.mapViewH, tsc = TILE * sc;
  const savedOrigin = p.origin, savedClip = p.clip;
  p.origin = { x: L.mapContent.left, y: L.mapContent.top };
  p.clip = rect(0, 0, viewW, viewH);
  p.foreIndex(0xff); p.backIndex(0);   // the GWorld starts black on white (main.c:8470)
  const vx = Math.trunc(v.x / tsc), vy = Math.trunc(v.y / tsc);
  const tilesWide = Math.trunc(viewW / tsc) + 2, tilesHigh = Math.trunc(viewH / tsc) + 2;
  const at = (tx: number, ty: number) => ({ x: Math.trunc(tx * tsc - v.x), y: Math.trunc(ty * tsc - v.y) });
  const visible = (sx: number, sy: number) => sx >= -tsc && sx < viewW && sy >= -tsc && sy < viewH;
  const c2i = (c: [number, number, number]) => p.clut.color2Index(c);
  // the fog: only a device with a claimed side and Hidden Map on masks (the host's own turn
  // keeps s.current's fog through the engine; a spectator sees all)
  const fogOn = !!s.options.hiddenMap && ctl.viewer >= 0 && ctl.viewer < 8;
  const known = (tx: number, ty: number) => !fogOn || fogBit(s.fogExplored, ctl.viewer, tx, ty);

  // --- terrain (main.c:8512): PICT 30022 tiles 0-95, 30023 tiles 96-191, srcCopy
  for (let ty = vy; ty < vy + tilesHigh && ty < MAP_H; ty++)
    for (let tx = vx; tx < vx + tilesWide && tx < MAP_W; tx++) {
      const idx = tileAt(s, tx, ty), local = idx % TERRAIN_TILES_PER_SHEET;
      const sx = (local % TERRAIN_COLS) * TILE, sy = Math.trunc(local / TERRAIN_COLS) * TILE;
      const d = at(tx, ty);
      if (!known(tx, ty)) {
        // an unexplored tile is plain land with no features (the fog's black square is the
        // remake's; the original draws PLAINS, PPC FUN_10039230's fog branch)
        p.copyBits(p.pictures(30022), rect(0, 0, TILE, TILE), rect(d.x, d.y, d.x + tsc, d.y + tsc), 'copy', c2i);
        continue;
      }
      p.copyBits(p.pictures(idx < TERRAIN_TILES_PER_SHEET ? 30022 : 30023), rect(sx, sy, sx + TILE, sy + TILE),
        rect(d.x, d.y, d.x + tsc, d.y + tsc), 'copy', c2i);
    }

  // --- roads (main.c:8580): RD & 0x1F, 1..17, PICT 30021 13 per row on a 48-px stride, mode 36
  for (let ty = vy; ty < vy + tilesHigh && ty < MAP_H; ty++)
    for (let tx = vx; tx < vx + tilesWide && tx < MAP_W; tx++) {
      if (!known(tx, ty)) continue;
      const rd = roadTile(w.scenario, tx, ty);
      if (rd === 0 || rd > 17) continue;
      const t = rd - 1, sx = (t % ROADS_PER_ROW) * ROAD_STRIDE, sy = Math.trunc(t / ROADS_PER_ROW) * TILE;
      const d = at(tx, ty);
      drawKeyed(p, 30021, rect(sx, sy, sx + TILE, sy + TILE), rect(d.x, d.y, d.x + tsc, d.y + tsc));
    }

  // --- port anchors (main.c:8633, PPC FUN_1000419c): MAP byte 1 bit 0x80
  for (let ty = vy; ty < vy + tilesHigh && ty < MAP_H; ty++)
    for (let tx = vx; tx < vx + tilesWide && tx < MAP_W; tx++) {
      if (!known(tx, ty)) continue;
      if (!(s.tileFlags[ty * MAP_W + tx]! & 0x80)) continue;
      const d = at(tx, ty);
      drawPortAnchor(p, d.x, d.y, sc);
    }

  // --- sites (pass 0) then cities (pass 1) (main.c:8652)
  const n = Math.min(s.cities.length, 139);
  for (let pass = 0; pass < 2; pass++)
    for (let i = 0; i < n; i++) {
      const c = s.cities[i]!;
      if ((pass === 0) !== (c.sType >= 2)) continue;
      if (!known(c.x, c.y)) continue;
      const d = at(c.x, c.y);
      if (!visible(d.x, d.y)) continue;
      if (c.sType >= 2) {
        if (c.sType > 6) continue;
        const ti = siteTile(s, c, s.current);
        if (ti === 9) continue;
        const sx = (ti % 16) * TILE, sy = Math.trunc(ti / 16) * TILE;
        p.copyBits(p.pictures(30022), rect(sx, sy, sx + TILE, sy + TILE), rect(d.x, d.y, d.x + tsc, d.y + tsc), 'copy', c2i);
      } else {
        if (isRazed(s, w, c)) continue;          // the ruins are in the map's own tiles
        // 80x80 from PICT 30023, 7 per row: 0 neutral, 1-8 sides 0-7
        const k = c.owner >= 0 && c.owner < 8 ? c.owner + 1 : 0;
        const sx = (k % 7) * 80, sy = Math.trunc(k / 7) * 80, cs = 80 * sc;
        p.copyBits(p.pictures(30023), rect(sx, sy, sx + 80, sy + 80), rect(d.x, d.y, d.x + cs, d.y + cs), 'copy', c2i);
      }
    }

  // --- items on the ground (PPC FUN_100047d0 / FUN_10005f90): a sack, PICT 30010 (64,0); a
  // planted Standard is its side's army sprite 29 instead. Under the armies.
  s.items.forEach((it, i) => {
    if (it.status !== ITEM_ST_GROUND || !known(it.x, it.y)) return;
    const d = at(it.x, it.y);
    if (!visible(d.x, d.y)) return;
    if (i < 8 && s.roadFlags[it.y * MAP_W + it.x]! & PLANTED) drawArmySprite(p, ctl.a, i, STANDARD_SPRITE, d.x, d.y, false, sc);
    else drawKeyed(p, 30010, rect(64, 0, 96, 29), rect(d.x, d.y, d.x + Math.round(32 * sc), d.y + Math.round(29 * sc)));
  });

  // --- army sprites (main.c:8908): one per tile; the selection on its own tile, else a hero,
  // else the lowest record
  // During the kill steps the map is the pre-battle snapshot, and the selection saved with
  // it, not the live selection looked up in those armies.
  const shown = ctl.display?.map ? ctl.display.selection : ctl.selection;
  const armies = s.armies, lead = shown?.lead ?? -1;
  const sel = lead >= 0 ? armies[lead] : undefined;
  armies.forEach((a, i) => {
    if (!onMap(a)) return;
    if (fogOn && !fogBit(s.fogVisible, ctl.viewer, a.x, a.y)) return;   // a unit out of sight
    if (sel && sel.x === a.x && sel.y === a.y) {
      if (i !== lead) return;
    } else {
      const iHero = a.types[0] === HERO;
      const hidden = armies.some((b, j) => {
        if (j === i || b.types[0] === EMPTY || b.x !== a.x || b.y !== a.y) return false;
        const jHero = b.types[0] === HERO;
        return (jHero && !iHero) || (jHero === iHero && j < i);
      });
      if (hidden) return;
    }
    // a naval record off the water is not drawn (water, shore, sea)
    if (a.types.some(t => t !== EMPTY && unitNaval(w, t))) {
      const tt = terrainAt(s, w, a.x, a.y);
      if (tt !== T.WATER && tt !== T.SEA && tt !== T.SHORE) return;
    }
    const d = at(a.x, a.y);
    if (!visible(d.x, d.y)) return;
    // an embarked land stack is the boat (sprite 5) unless it stands on an anchor tile
    const spr = (a.status & ARMY_EMBARKED_BIT) && !(s.tileFlags[a.y * MAP_W + a.x]! & 0x80) ? 5 : a.sprite;
    // the sprite keeps its slot inside the tile: (+8,+7) scales with the tiles
    drawArmySprite(p, ctl.a, a.owner, spr, d.x + Math.round(8 * sc), d.y + Math.round(7 * sc), false, sc);
  });

  // --- stack flags (main.c:9059, PPC FUN_10005d2c): the first record of each tile; a 40-px pole
  // and the owner's pennant, its length the units there (1..4), 5..8 adding a full one 8 px lower
  armies.forEach((a, i) => {
    if (!onMap(a)) return;
    if (fogOn && !fogBit(s.fogVisible, ctl.viewer, a.x, a.y)) return;   // no flag out of sight
    if (armies.some((b, j) => j < i && b.types[0] !== EMPTY && b.x === a.x && b.y === a.y)) return;
    let units = 0;
    for (const b of armies) if (b.types[0] !== EMPTY && b.x === a.x && b.y === a.y) units += b.types.filter(t => t !== EMPTY).length;
    if (units < 1) return;
    const d = at(a.x, a.y);
    if (!visible(d.x, d.y)) return;
    // pltt 1000 entries 14 (dark brown) and 13 (light) as the original draws them (PPC FUN_10005d2c;
    // main.c's RGB 0x9090/0x5050 is entry 14 seen through the display gamma)
    p.foreIndex(POLE_DARK);
    p.moveTo(d.x + Math.round(2 * sc), d.y); p.lineTo(d.x + Math.round(2 * sc), d.y + tsc - 1);
    p.moveTo(d.x + Math.round(4 * sc), d.y); p.lineTo(d.x + Math.round(4 * sc), d.y + tsc - 1);
    p.foreIndex(POLE_LIGHT);
    p.moveTo(d.x + Math.round(3 * sc), d.y); p.lineTo(d.x + Math.round(3 * sc), d.y + tsc - 1);
    p.rgbForeColor(0, 0, 0);
    const sheet = armySheet(a.owner);
    const pw = Math.round(48 * sc);
    let k = units;
    if (k > 4) {
      drawKeyed(p, sheet, rect(464, PENNANT_TOP[0]!, 512, PENNANT_TOP[0]! + 8), rect(d.x, d.y + Math.round(8 * sc), d.x + pw, d.y + Math.round(16 * sc)));
      k -= 4;
    }
    if (k > 4) k = 4;
    const top = PENNANT_TOP[k - 1]!;
    drawKeyed(p, sheet, rect(464, top, 512, top + 8), rect(d.x, d.y, d.x + pw, d.y + Math.round(8 * sc)));
  });

  // --- path preview (main.c:9260): a ring per step at (+17,+13), crossed past the moves left;
  // the last step shows the army's ghost
  const pv = ctl.display?.map ? null : (ctl.preview ?? ctl.pendingPath());
  if (sel && pv && pv.steps.length > 0 && ctl.ai === null) {
    p.rgbForeColor(0, 0, 0);
    pv.steps.forEach((st, k) => {
      const d = at(st.x, st.y);
      if (k === pv.steps.length - 1) { drawArmyGhost(p, sel.sprite, d.x + Math.round(8 * sc), d.y + Math.round(7 * sc), sc); return; }
      const art = (pv.cum[k] ?? 0) <= sel.mp ? PATH_RING : PATH_RING_CROSSED;
      const ox = Math.round(17 * sc), oy = Math.round(13 * sc), rs = Math.max(1, Math.round(sc));
      art.forEach((row, j) => { for (let q = 0; q < 14; q++) if (row[q] === '#') p.paintRect(rect(d.x + ox + q * rs, d.y + oy + j * rs, d.x + ox + (q + 1) * rs, d.y + oy + (j + 1) * rs)); });
    });
  }

  // --- selection halo (main.c:9322, PPC FUN_10082430/FUN_10082260): PICT 1002 frame at (+8,+7)
  // and the selected sprite over it (the boat whenever the stack is embarked, PPC FUN_10004400)
  if (sel && onMap(sel)) {
    const d = at(sel.x, sel.y);
    if (visible(d.x, d.y)) {
      const f = ctl.haloFrame & 3;
      p.rgbForeColor(0, 0, 0);
      // the halo frame keeps its slot inside the tile: (+8,+7), 31x30 (from +8 to +39, +7 to +37)
      const hx = d.x + Math.round(8 * sc), hy = d.y + Math.round(7 * sc);
      drawKeyed(p, 1002, rect(f * 32, 0, f * 32 + 31, 30), rect(hx, hy, hx + Math.round(31 * sc), hy + Math.round(30 * sc)));
      drawArmySprite(p, ctl.a, sel.owner, sel.status & ARMY_EMBARKED_BIT ? 5 : sel.sprite, hx, hy, false, sc);
    }
    // a pending order's destination without a preview: the ghost alone (main.c:9380)
    if (sel.orders !== 0 && !(pv && pv.steps.length > 0) && (sel.dest.x !== sel.x || sel.dest.y !== sel.y)) {
      const g = at(sel.dest.x, sel.dest.y);
      if (visible(g.x, g.y)) drawArmyGhost(p, sel.sprite, g.x + Math.round(8 * sc), g.y + Math.round(7 * sc), sc);
    }
  }
  if (ctl.warAt) showWar(p, ctl.warAt, v, sc);
  p.foreIndex(0xff);
  p.origin = savedOrigin; p.clip = savedClip;
}

/** main.c:9749 TTurnView: a white strip with a black top line, "Turn N" in Chicago 12 and the
 *  living sides' shields in turn order (gs+0x164), right-aligned in 8 slots of 16 px from x 67;
 *  the current side's slot in a black box 3 px wider each side. */
export function drawTurnStrip(p: Port, ctl: GameController): void {
  const s = ctl.state;
  const L = ctl.layout;
  const W = L.mapContent.right - L.mapContent.left, H = L.mapContent.bottom - L.mapContent.top;
  const savedOrigin = p.origin, savedClip = p.clip;
  p.origin = { x: L.mapContent.left, y: L.mapContent.top };
  p.clip = rect(0, 0, W, H);
  const top = H - SCROLLBAR;
  p.rgbForeColor(0xffff, 0xffff, 0xffff);
  p.paintRect(rect(0, top + 1, L.turnViewW, H));
  p.rgbForeColor(0, 0, 0);
  p.moveTo(0, top); p.lineTo(L.turnViewW - 1, top);
  p.textFont('Chicago'); p.textSize(12); p.textFace(0);
  p.moveTo(TURN_TEXT_X, top + 11);
  p.drawString(`Turn ${s.turn}`);   // GetCachedString(STR_MISC, 12, "Turn "): STR# 4300 has no 12th string
  let slot = 8 - s.players.filter(pl => pl.alive).length;
  for (let k = 0; k < 8; k++) {
    const f = s.order[k] ?? -1;
    if (f < 0 || f >= 8 || !s.players[f]!.alive) continue;
    if (slot > 7) break;
    const sx = 67 + slot * SHIELD_SLOT_W;
    // during a computer turn the strip tracks the moving side (gs+0x110), not the
    // human whose turn the engine already advanced to; a remote human's turn lights
    // its side the same way (the spec's Phase B strip highlight)
    const lit = ctl.ai ? ctl.ai.player : ctl.remote ? ctl.remote.player : s.current;
    if (f === lit) { p.rgbForeColor(0, 0, 0); p.paintRect(rect(sx - 3, top + 1, sx + SHIELD_ICON_W + 3, H)); }
    drawSmallShield(p, ctl.a, f, sx, top + 2);
    slot++;
  }
  p.rgbForeColor(0, 0, 0);
  p.origin = savedOrigin; p.clip = savedClip;
}

/** FUN_1002cfbc (main.c DrawBattleWarOnMap): the keyed 128×120 sub-rect of PICT 10003 — the
 *  explosion with "WAR" — centred on the tile at the current zoom, transparent mode 36 on the
 *  sheet's (0,0) key (the magenta). The sheet's other sprites (question mark, skull, gem) are
 *  separate overlays, not part of this blit. */
export function showWar(p: Port, tile: { x: number; y: number }, view: { x: number; y: number }, sc = 1): void {
  const t = TILE * sc, W = Math.round(128 * sc), H = Math.round(120 * sc);
  const h = tile.x * t - view.x + Math.trunc((t - W) / 2), v = tile.y * t - view.y + Math.trunc((t - H) / 2);
  drawKeyed(p, 10003, rect(0, 0, 128, 120), rect(h, v, h + W, v + H));
}

/** The touch view has no title bar: the map's name and the game's (save) name stand beside the
 *  minimap on the panels' marble, in their embossed cream Illuria. The game has no strike large
 *  enough for every screen, so each line is drawn at its own size and scaled to the space. */
export function drawMapTitle(p: Port, ctl: GameController): void {
  const to = ctl.layout.title!, W = to.right - to.left, H = to.bottom - to.top;
  const savedOrigin = p.origin, savedClip = p.clip;
  p.origin = { x: 0, y: 0 }; p.clip = to; p.textFace(0);
  const marble = p.pictures(1001);
  for (let y = to.top; y < to.bottom; y += marble.height)
    for (let x = to.left; x < to.right; x += marble.width) p.drawPicture(1001, x, y);
  p.clip = null;
  const key = p.clut.color2Index([255, 0, 255]), size = 24, h = size + 10;
  p.textFont('Illuria'); p.textSize(size);
  // the area is the touch view's Escape button: a raised edge, and Esc under the names
  const rows = [ctl.mapName, ctl.saveName ?? 'untitled', 'Esc'], n = rows.length;
  const light = p.clut.color2Index([230, 230, 230]), dark = p.clut.color2Index([50, 50, 50]);
  for (let k = 0; k < 4; k++) {
    for (let x = to.left + k; x < to.right - k; x++) { p.setCPixel(x, to.top + k, light); p.setCPixel(x, to.bottom - 1 - k, dark); }
    for (let y = to.top + k; y < to.bottom - k; y++) { p.setCPixel(to.left + k, y, light); p.setCPixel(to.right - 1 - k, y, dark); }
  }
  rows.forEach((text, line) => {
    const w = Math.min(p.width, p.stringWidth(text) + 4);
    const scale = Math.min((W - 16) / w, (H - 8) / n / h);
    // the line at its own size on a key colour, taken off the port and put back
    const under = copyPixels(p, rect(0, 0, w, h));
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) p.setCPixel(x, y, key);
    drawEmbossedString(p, text, 2, size, CREAM);
    const art = copyPixels(p, rect(0, 0, w, h));
    for (let y = 0; y < h; y++) p.pixels.set(under.subarray(y * w, (y + 1) * w), y * p.width);
    const left = to.left + Math.trunc((W - w * scale) / 2), top = to.top + 4 + Math.trunc((line * (H - 8)) / n + ((H - 8) / n - h * scale) / 2);
    for (let y = 0; y < Math.trunc(h * scale); y++) for (let x = 0; x < Math.trunc(w * scale); x++) {
      const ink = art[Math.trunc(y / scale) * w + Math.trunc(x / scale)]!;
      if (ink !== key) p.setCPixel(left + x, top + y, ink);
    }
  });
  p.origin = savedOrigin; p.clip = savedClip;
}

export class MapWindow implements Win {
  readonly name = 'map';
  readonly layer = 'document' as const;
  readonly input: MapInput;
  constructor(readonly ctl: GameController) { this.input = new MapInput(ctl); }
  mouseDown(e: MouseEv): void { this.input.mouseDown(e); }
  mouseMove(e: MouseEv, down: boolean): void { this.input.mouseMove(e, down); }
  mouseUp(e: MouseEv): void { this.input.mouseUp(e); }
  key(e: KeyEv): boolean { return this.input.key(e); }
  frame(): Rect { return docFrame(this.ctl.layout.mapContent); }
  draw(p: Port, active: boolean): void {
    const L = this.ctl.layout, v = this.ctl.view;
    const bare = !!L.dock;   // the touch view: the name is in the menu bar (app.render)
    if (!bare) drawDocWindow(p, L.mapContent, this.ctl.saveName ?? 'untitled', active);
    drawMapView(p, this.ctl);
    drawTurnStrip(p, this.ctl);
    if (bare) { drawMapTitle(p, this.ctl); return; }
    // scroll units are view pixels at the current zoom (TScroller): the view origin against the
    // scaled map less the view
    const span = (n: number) => Math.trunc(n * this.ctl.tile());
    drawScrollBar(p, L.vbar, true, active ? { value: v.y, max: span(MAP_H * TILE) - L.mapViewH, page: L.mapViewH } : null);
    drawScrollBar(p, L.hbar, false, active ? { value: v.x, max: span(MAP_W * TILE) - L.mapViewW, page: L.mapViewW } : null);
    // drawGrowBox paints 17x17 from the bars' lines over the frame's inner line and bevel
    drawGrowBox(p, L.grow, active);
  }
}
