// livesnap/index.js - Livesnap, the portable save (phase2/state/FIELDS.md; README "Livesnap"): the
// session record { format, config, settings, game } and the game bundle inside it, exported from
// and imported into a running game.  js/phase2/session.js loads this file once the engine is loaded
// (the tables read the engine's globals) and calls the exported functions; phase2-adapter.mjs
// hands over the kit (kit.js useKit()).  The records are the tables of tables.js, run both ways
// by codec.js exportRec() / importRec() with the context built here.
//
// Sections (in file order):
//   session record   exportLivesnap(), checkConfig() + checkRecord(), bootRc(), beforeBoot(), importRecord()
//   context          levelNames(), exportContext(), importContext(): what the tables' `ctx` holds
//   export           entity claims and records, levelDocument(), lights, inactive levels,
//                    exportBundle(), globalDocument(), suspension(), dungeonState(), staticOverlays()
//   import           fillLevel() (rooms, entities, chains, traps, engravings, stairs, regions, worms,
//                    water), timersAndLights(), fillDungeon(), importBundle(), derive(), drawScreen()
//
// Facts at a glance:
// - Record format "mazes-phase2-session-3"; bundle "nethack-livesnap-bundle-1" with a manifest, the
//   "global" part, one "level:<ledger>" part per saved level, and the "presentation" part.
// - Export runs at a command boundary (session.exportLivesnap()); after an undo or redo the session
//   first plays the game on to its prompt.
// - Export order: every entity is first claimed by the part that owns it (so a reference from
//   another part is "<part>#/entities/<kind>/<id>"), then the current level, the global document,
//   the presentation, and each inactive level in ascending ledger order.
// - The global part and the current level are read from memory; each inactive level is read from
//   its level file by the game's own getlev() (moves at its saved timestamp, REST_LEVELS: no
//   catch-up, no RNG), inside a copy of the heap that is put back afterwards.
// - Ids are the C numbers: "monster:<m_id>", "object:<o_id>", "timer:<tid>", "fruit:<fid>",
//   "worm:<wormno>", "level:<ledger>", "room:<n>", "branch:<id>", "special:<k>", "bubble:<k>",
//   "region:<k>", "trap:<x>:<y>", "stair:<x>:<y>", "engraving:<x>:<y>", "light:hero" / "light:<target id>".
// - Each chain's order is a separate id array (LevelOrdering, GlobalOrdering, inventories,
//   contents), which import links in that order.
// - Every timer is in the global part (scheduler.timerQueue order); a light source is in the part of
//   what it is attached to (the hero's: global), listed by GlobalOrdering.lightSources.
// - The extension host's state goes in two FIELDS.md 4.1.1 extensions: host.exportState() as the
//   global part's ai.mazesofmenace.phase2.modules.v1, host.exportLevels() as each level part's
//   ai.mazesofmenace.phase2.map-descriptions.v1; the manifest's requirements list the ones present.
// - Refused on import (throws "importLivesnap: ..."): another format, schema version, profile,
//   ruleset or checkpoint kind (the schema's const members); a requirement other than the two
//   module extensions; launch settings (seed, datetime, nethackrc, unix_username, configfile_path,
//   tzOffset) that differ from the configuration; modules not configured identically and in the same
//   relative order.  The record is not otherwise validated: what the tables cannot read throws.
//   What this game has no state for is not refused but left out (RngState.boundaryReseeding:
//   NetHack has no such mode; the core and display streams are installed as saved).
// - Import steps: checkConfig(); bootRc() makes the rc file of a "boot game" that creates the
//   record's character without a question; beforeBoot() enables exactly the record's modules; the
//   boot game starts (newgame() installs the modules); at its first move-loop boundary
//   importRecord() -> importBundle() replaces the whole game state; at the first key read resume()
//   draws the map and installs the RNG states again (the move loop's once-per-command code runs between).
// - importBundle() order: drop the boot game's level and global entities; dungeon, identity, player,
//   gameplay flags, knowledge, progress, overlays; inactive levels, each written as a level file by
//   savelev(); the current level, global entities, hero, suspension, command context, script state,
//   timers and lights, history; module state; derived state and the screen; the RNG states last
//   (earlier steps draw: a themed-room Lua state shuffles when loaded).
// - Every entity is allocated before any is filled; a field that points at another entity is set by
//   ctx.later() once every entity exists.  No native save file is written and dorecover() is not run.
// - Options on import: whatever the record does not hold is as the record's rc file sets it; the
//   saved GameplayFlags, the map window and display options, and the undo option are written over it.
// - The imported boundary is the first point of the undo history, so undo never goes back past the
//   load (phase2/UNDO.md); the extension host's state is in every later snapshot.

import { utf8Bytes } from "../host/utf8.js";
import { int, char, long } from "../rt/ctypes.js";
import { rngLogBytes } from "../phase2/rng.js";
import { COLNO, MAXNROFROOMS, ROWNO, coordxy } from "../src/global.h.js";
import * as M from "../src/monst.h.js";
import { LFILE_EXISTS, VISITED, struct_branch, struct_s_level, struct_exclusion_zone, struct_d_level } from "../src/dungeon.h.js";
import { FREEING, REST_LEVELS, SYM_OFF_X, WRITING, historical, struct_bubble, struct_ls_t, struct_mvitals } from "../src/hack.h.js";
import { struct_fe } from "../src/timeout.h.js";
import { NhRegion } from "../src/region.h.js";
import { TOPLINE_EMPTY, TOPLINE_NEED_MORE, TOPLINE_NON_EMPTY } from "../src/wintty.h.js";
import { actual_text, pristine_text, remembered_text, struct_engr } from "../src/engrave.h.js";
import { struct_damage } from "../src/rm.h.js";
import { struct_fruit } from "../src/objclass.h.js";
import { struct_nhcoord } from "../src/coord.h.js";
import { struct_you } from "../src/you.h.js";
import { NUM_OBJECTS } from "../src/objects.h.js";
import { mons } from "../src/monst.js";
import { MV_KNOWS_EGG } from "../src/monflag.h.js";
import { ledger_no, ledger_to_dnum, maxledgerno } from "../src/dungeon.js";
import { getlev } from "../src/restore.js";
import { savelev } from "../src/save.js";
import { close_nhfile, create_levelfile, get_freeing_nhfile, open_levelfile } from "../src/files.js";
import { sfiprocs } from "../src/sfbase.js";
import { historical_sfi_engr } from "../src/sfstruct.js";
import { Is_rogue_level, Is_waterlevel } from "../src/dungeon.h.macros.js";
import { newmonst } from "../src/monst.h.macros.js";
import { newobj } from "../src/obj.h.macros.js";
import { newtrap } from "../src/trap.h.macros.js";
import { newengr } from "../src/engrave.h.macros.js";
import { stairway_add } from "../src/stairs.js";
import { clear_level_structures } from "../src/mklev.js";
import { place_monster } from "../src/steed.js";
import { newseg, place_wsegs } from "../src/worm.js";
import { set_uasmon } from "../src/polyself.js";
import { vision_reset } from "../src/vision.js";
import { docrt, flush_screen, reset_glyphmap, show_glyph } from "../src/display.js";
import { gm_levelchange } from "../src/display.h.js";
import { assign_graphics } from "../src/symbols.js";
import { PRIMARYSET, ROGUESET, SYM_NOTHING } from "../src/sym.h.js";
import { S_darkroom, S_room } from "../src/defsym.h.js";
import { check_gold_symbol, timebot } from "../src/botl.js";
import { init_oclass_probs } from "../src/o_init.js";
import { allunworn } from "../src/worn.js";
import { nhl_done } from "../src/nhlua.js";
import { tty_curs, wins } from "../win/tty/wintty.js";
import { putsyms } from "../win/tty/topl.js";
import { chars, memset, rt_state_restore, rt_state_save, stack_frame, stack_pop, u32, uchars } from "../rt/heap.js";
import { stack_array, stack_struct } from "../rt/locals.js";
import { _, js_string, put_string } from "../rt/strings.js";
import { addr, cell, ptr_to, struct, view } from "../rt/struct.js";
import { G, KIT, addedCount, allocView, chain, enumOf, expandDefaults, exportRec, importRec, link, mem, monId, nth, num,
  objId, staticAddr, staticCell, useAddedTypes, glyphNumber } from "./codec.js";
import * as TB from "./tables.js";

const MODULES = "ai.mazesofmenace.phase2.modules.v1", DESCRIPTIONS = "ai.mazesofmenace.phase2.map-descriptions.v1";
const RULESET = { name: KIT.registry.ruleset.name, version: KIT.registry.ruleset.version, variant: KIT.registry.ruleset.variant };
const sortKeys = (o) => Object.fromEntries(Object.keys(o).sort().map((k) => [k, o[k]]));
const zeroed = (v) => { memset(v._a, 0, v.constructor.size); return v; };
const refuse = (why) => { throw new Error("importLivesnap: " + why); };
/** The schema definition of a bundle part. */
const partDef = (id) => (id === "global" ? "globalDocument" : id === "presentation" ? "presentationDocument" : "levelDocument");

// ---- session record ----------------------------------------------------------------------------------

/** session.exportLivesnap(): the mazes-phase2-session-3 record of the game at its boundary. */
export function exportLivesnap(session) {
  const host = session.extensionHost, c = session.config;
  useAddedTypes(host.game?.types);
  // the launch settings (FIELDS.md 0, `config`), with only the enabled modules' jsModules
  const config = { seed: c.seed, datetime: c.datetime, tzOffset: c.tzOffset ?? 0, nethackrc: c.nethackrc };
  for (const k of ["unix_username", "configfile_path"]) if (c[k] !== undefined) config[k] = c[k];
  const on = new Set(host.enabledListings().map((l) => l.id)), modules = (c.jsModules ?? []).filter((m) => on.has(m.id));
  if (modules.length) config.jsModules = modules;
  const state = host.exportState(), levels = host.exportLevels();
  return {
    format: "mazes-phase2-session-3", config, settings: { historyEnabled: !!G.iflags.undo },
    game: exportBundle(session, {
      global: state ? { [MODULES]: state } : {},
      level: (id) => { const d = levels[num(id)]; return d ? { [DESCRIPTIONS]: d } : {}; },
    }),
  };
}

/**
 * Refuse a bundle of another format, schema revision, profile, ruleset or checkpoint kind (the
 * kit schema's `const` members of the bundle, its manifest and parts), or one requiring a
 * capability other than the module extensions.
 */
function checkRecord(game) {
  const m = game.manifest, docs = [["bundle", game], ["manifest", m], ["ruleset", m?.ruleset], ["checkpoint", m?.checkpoint]];
  for (const [id, part] of Object.entries(game.parts ?? {})) {
    docs.push([partDef(id), part]);
    if (id !== "presentation") docs.push(["ruleset", part?.ruleset]);
  }
  for (const [def, x] of docs) {
    for (const [k, p] of Object.entries(KIT.schema.$defs[def].properties)) if ("const" in p && x?.[k] !== p.const) refuse(`${def}.${k} is not ${p.const}`);
  }
  const need = m.requirements?.find((r) => r !== MODULES && r !== DESCRIPTIONS);
  if (need) refuse(`the record requires ${need}`);
}

/**
 * Refuse (throw) a record whose launch settings differ from `config`, or whose modules are
 * not configured identically (the same entry and the same source of each file, in whatever
 * order `files` lists them) and in the same relative order (README, FIELDS.md 0).  Modules
 * that `config` adds stay installed but disabled.
 */
export function checkConfig(record, config) {
  checkRecord(record.game);
  const r = record.config ?? {};
  for (const k of ["seed", "datetime", "nethackrc", "unix_username", "configfile_path", "tzOffset"]) {
    if (k === "tzOffset" ? (r[k] ?? 0) !== (config[k] ?? 0) : r[k] !== config[k]) refuse(`the record's ${k} differs from the configuration`);
  }
  const mods = config.jsModules ?? [];
  let at = 0;
  for (const m of r.jsModules ?? []) {
    while (at < mods.length && mods[at].id !== m.id) at++;
    if (at === mods.length) refuse(`module ${m.id} is not configured`);
    const a = mods[at].files, b = m.files, names = Object.keys(b);
    if (mods[at].entry !== m.entry || Object.keys(a).length !== names.length || names.some((f) => a[f] !== b[f])) refuse(`module ${m.id} differs from the configured one`);
  }
}

/**
 * The rc file of the boot game of an import: the record's, with its character choices replaced
 * by the record's character and play mode, so the game starts without asking (the record then
 * replaces the whole game).  Those choices are one OPTIONS line appended at the end.
 */
const CHOICES = /^!?(name|role|race|gender|align|character|playmode|tutorial)\b/i;
export function bootRc(record) {
  const p = record.game.parts.global.player, f = record.game.parts.global.gameplayFlags ?? {};
  const lines = record.config.nethackrc.split("\n").map((line) => {
    const m = /^\s*OPTIONS\s*=/i.exec(line);
    if (!m) return line;
    const kept = line.slice(m[0].length).split(",").filter((o) => !CHOICES.test(o.trim()));
    return kept.length ? m[0] + kept.join(",") : "";
  });
  const mode = f.debugMode ? "debug" : f.exploreMode ? "explore" : "normal";
  return `${lines.join("\n")}\nOPTIONS=name:${p.name},role:${p.role},race:${p.race},gender:${p.gender},align:${p.alignment},playmode:${mode},!tutorial\n`;
}

/**
 * Import step 3: the module host enables the record's modules and imports their code.  The
 * record's modules are the selection: the boot game still reads the rc file's `mods` option
 * (which the player's `?` selector may have overruled in the saved game), but only for what
 * else it sets (options.c notes that the rc set `mods`, for #saveoptions), not for the selection.
 */
export async function beforeBoot(session, record) {
  const host = session.extensionHost, option = host.modsOption;
  await host.selectSaved(record.game.parts.global.extensions?.[MODULES]);
  const { enabled } = host;
  host.modsOption = (value) => { const error = option.call(host, value); host.enabled = enabled; return error; };
}

/** Import steps 5 and 6: replace the session's boot game by the record's, at its first move-loop boundary. */
export function importRecord(session, record) {
  const host = session.extensionHost;
  useAddedTypes(host.game?.types);
  const { gameId, resume } = importBundle(record, (extensions) => {
    if (!host.game) return; // no module enabled: the record has neither extension
    host.importState(extensions.global[MODULES] ?? {});
    host.importLevels(Object.fromEntries(Object.entries(extensions.levels).filter(([, x]) => x[DESCRIPTIONS]).map(([id, x]) => [num(id), x[DESCRIPTIONS]])));
  });
  session.gameId = gameId;
  G.iflags.undo = record.settings?.historyEnabled === false ? 0 : 1; // the saved undo option
  session.vfs.writeFile(session.rcPath, utf8Bytes(session.config.nethackrc)); // the record's own rc file, not bootRc()'s
  staticCell("nhjs_key_index", int)[0] = 0; // the record's first key is key 0 of this session
  // the boot game may have printed rc errors before its windows existed (termcap.c raw mode);
  // the resumed game's terminal is the tty's
  for (const k of ["nomux_raw_active", "nomux_raw_row", "nomux_raw_col"]) staticCell(k, int)[0] = 0;
  session.rngFrom = rngLogBytes(session.vfs).length; // the boot game's RNG calls are not reported
  // the move loop runs its once-per-command code again before the first key: the map and the
  // RNG streams get their saved state when that key is read
  session.atCommand = (i) => { if (i === 0) resume(); };
}

// ---- context: what the tables' ctx holds --------------------------------------------------------------
// Both ways (levelNames()): levelId(dnum, dlevel) "level:<ledger>" (null for dlevel 0),
// address(dnum, dlevel) a LevelAddress record, dlevel(id) [dnum, dlevel]; config.
// Export only: gameId, part (the part being written), inactive, ref(kind, id) a {$ref} scoped to
// the part, ids(kind, head, next), claim/owner (entity -> owning part), places / monPlacement(m),
// migrant(m), engravingText/engravingTime, screenRow(y); set while exporting: extensions,
// billShk (bill object -> shopkeeper id), levelHere, lights, lastActiveMove, roomIds, regionId, suspended/spellBook
// (the tutorial's saved hero), parent (a MonsterExtra's monster).
// Import only: views (id -> view), later(f) / runLater(), placements (monster -> placement); set
// while importing: bundle, part, levelHere, lastActiveMove, suspended/spellBook.

/** Level ids and addresses from (dnum, dlevel), shared by export and import. */
function levelNames(ctx) {
  ctx.levelId = (dnum, dlevel) => (dlevel ? `level:${G.dungeons[dnum].ledger_start + dlevel}` : null);
  ctx.address = (dnum, dlevel) => ({
    levelId: ctx.levelId(dnum, dlevel), dungeon: TB.dungeonKey(dnum),
    depth: G.dungeons[dnum].depth_start + dlevel - 1, ledger: G.dungeons[dnum].ledger_start + dlevel,
  });
  ctx.dlevel = (id) => { const l = num(id), d = ledger_to_dnum(l); return [d, l - G.dungeons[d].ledger_start]; };
  return ctx;
}

function exportContext(session) {
  const owners = new Map(); // entity id -> owning part
  const ctx = levelNames({
    config: session.config, gameId: session.gameId ?? `game:${js_string(G.nhuuid) || session.config.seed}`, part: "global", inactive: false,
    ref(kind, id) {
      const owner = owners.get(id) ?? ctx.part;
      return { $ref: `${owner === ctx.part ? "" : owner}#/entities/${kind}/${id}` };
    },
    ids: (kind, head, next) => chain(head, next).map(kind === "objects" ? objId : monId),
    claim: (id, part) => owners.set(id, part),
    owner: (id) => owners.get(id),
    places: new Map(), // top-level monster address -> placement (from its chain)
    monPlacement: (m) => ctx.places.get(m._a) ?? ownPlacement(m),
    migrant: (m) => ["migrating", "limbo"].includes(ctx.monPlacement(m)),
    engravingText: (e, state) => e.engr_txt[state],
    engravingTime: (e) => e.engr_time,
    screenRow: (y) => session.screenRow(y),
  });
  return ctx;
}

function importContext(record) {
  const views = new Map(); // entity id -> view
  let pending = [];
  return levelNames({
    config: record.config, views, placements: new Map(), // monster address -> placement
    later: (f) => pending.push(f),
    runLater() { const p = pending; pending = []; for (const f of p) f((r) => views.get(idOf(r)) ?? null); },
  });
}
const idOf = (r) => (typeof r === "string" ? r : r.$ref.slice(r.$ref.lastIndexOf("/") + 1));
const partOf = (r) => { const s = r.$ref, h = s.indexOf("#"); return h > 0 ? s.slice(0, h) : null; };

// ---- export: entities ----------------------------------------------------------------------------------

// a monster's placement from its own state: a remnant inside an object, or a top-level monster
// whose chain did not say (FIELDS.md 6.1)
function ownPlacement(m) {
  if (m.mstate & M.MON_LIMBO) return "limbo";
  if (m.mstate & M.MON_MIGRATING) return "migrating";
  if (m.mstate & M.MON_DETACH) return "detached";
  return m.mhp <= 0 ? "deleted" : "floor";
}

function claimObjects(ctx, head, part) {
  for (const o of chain(head, "nobj")) {
    ctx.claim(objId(o), part);
    claimObjects(ctx, o.cobj, part);
  }
}
function claimMonsters(ctx, head, part, placement) {
  for (const m of chain(head, "nmon")) {
    ctx.claim(monId(m), part);
    ctx.places.set(m._a, placement?.(m) ?? ownPlacement(m));
    claimObjects(ctx, m.minvent, part);
  }
}
/** Records of an object chain and everything inside, into `out` (id -> record). */
function objectRecords(ctx, head, out) {
  for (const o of chain(head, "nobj")) {
    out[objId(o)] = TB.objectRecord(o, ctx);
    objectRecords(ctx, o.cobj, out);
  }
}
function monsterRecords(ctx, head, monsters, objects) {
  for (const m of chain(head, "nmon")) {
    monsters[monId(m)] = exportRec(m, TB.MONSTER, ctx);
    objectRecords(ctx, m.minvent, objects);
  }
}
/**
 * Add bill object id -> shopkeeper monster id from the bills of the shopkeepers on a monster
 * chain.  A shop level's bill objects stay with it when its shopkeeper follows the hero away
 * (dog.c keepdogs()), so the map is kept over the whole export: the current level, the
 * monsters in transit, then each inactive level as it is loaded.
 */
function addBills(bills, head) {
  for (const k of chain(head, "nmon")) {
    const e = k.isshk ? k.mextra?.eshk : null;
    for (let i = 0; e && i < e.billct; i++) bills.set(e.bill[i].bo_id, monId(k));
  }
}

// ---- export: level document ------------------------------------------------------------------------------

// worm.c: wtails[n] / wheads[n] are the tail / head segment of worm n (segments run tail to head
// via nseg), wgrowtime[n] its next growth (long, 8 bytes), for wormno 1..MAX_NUM_WORMS - 1
const WSEG = struct("struct_wseg", { nseg: ptr_to("struct_wseg"), wx: coordxy, wy: coordxy });
const wormSlot = (table, n) => (staticAddr(table) >> 2) + n;
const growTime = (n) => cell(long, staticAddr("wgrowtime") + 8 * n);

function waterLevel(ctx) {
  if (!G.bbubbles) return null;
  const kind = Is_waterlevel(G.u.uz) ? "water bubbles" : "air clouds", bubbles = {}, order = [];
  const hero = staticCell("hero_bubble", ptr_to("struct_bubble"))?.[0];
  let heroId = null;
  for (const b of chain(G.bbubbles, "next")) {
    const id = `bubble:${order.length + 1}`, w = uchars[b.bm], h = uchars[b.bm + 1];
    bubbles[id] = { id, origin: [b.x, b.y], velocity: { dx: b.dx, dy: b.dy }, width: w, height: h,
      rows: Array.from({ length: h }, (_, i) => uchars[b.bm + 2 + i]), extensions: {} };
    order.push(id);
    if (hero && hero._a === b._a) heroId = id;
  }
  return { kind, bounds: { lowX: G.xmin + 1, highX: G.xmax - 1, lowY: G.ymin + 1, highY: G.ymax - 1 }, bubbles, order,
    heroSteeringBubble: ctx.inactive || kind !== "water bubbles" ? null : heroId };
}

/** The LevelDocument of the level now in the level globals. */
function levelDocument(ctx, id, lastActiveMove) {
  Object.assign(ctx, { part: id, levelHere: id, lastActiveMove, roomIds: TB.roomIds() });
  const rooms = [...Array(G.nroom).keys()].map((i) => G.rooms[i]).concat([...Array(G.nsubroom).keys()].map(TB.subroom));
  const lvl = G.level, e = { monsters: {}, objects: {}, traps: {}, engravings: {}, stairs: {}, regions: {}, lightSources: {}, worms: {} };
  const o = { monsters: ctx.ids("monsters", lvl.monlist, "nmon"), floorObjects: ctx.ids("objects", lvl.objlist, "nobj"),
    buriedObjects: ctx.ids("objects", lvl.buriedobjlist, "nobj"), piles: [], traps: [], engravings: [], stairs: [],
    regions: [], lightSources: [], worms: [] };
  monsterRecords(ctx, lvl.monlist, e.monsters, e.objects);
  objectRecords(ctx, lvl.objlist, e.objects);
  objectRecords(ctx, lvl.buriedobjlist, e.objects);
  for (let y = 0; y < ROWNO; y++) {
    for (let x = 0; x < COLNO; x++) if (lvl.objects[x][y]) o.piles.push({ at: [x, y], objects: ctx.ids("objects", lvl.objects[x][y], (ob) => ob.v.v_nexthere) });
  }
  const add = (kind, r) => { e[kind][r.id] = r; o[kind].push(r.id); };
  for (const t of chain(G.ftrap, "ntrap")) add("traps", exportRec(t, TB.TRAP, ctx));
  for (const g of chain(G.head_engr, "nxt_engr")) add("engravings", exportRec(g, TB.ENGRAVING, ctx));
  for (const s of chain(G.stairs, "next")) add("stairs", exportRec(s, TB.STAIRWAY, ctx));
  for (let i = 0; i < G.n_regions; i++) {
    ctx.regionId = `region:${i + 1}`;
    add("regions", exportRec(G.regions[i], TB.REGION, ctx));
  }
  for (const ls of ctx.lights.filter((l) => l.part === id)) add("lightSources", ls.record);
  for (const m of chain(lvl.monlist, "nmon")) {
    if (!m.wormno || ctx.migrant(m)) continue;
    const n = m.wormno;
    add("worms", { id: `worm:${n}`, monster: ctx.ref("monsters", monId(m)), segments: chain(view(WSEG, u32[wormSlot("wtails", n)]), "nseg").map((s) => [s.wx, s.wy]),
      nextGrowthMove: String(growTime(n)[0]) });
  }
  o.worms.sort((a, b) => num(a) - num(b)); // by wormno
  // getlev() reads the shop damage (and the lights: lights()) by prepending, so a loaded level
  // holds them reversed (stairs, traps, engravings and exclusions it reverses back itself): an
  // inactive level is written in its saved (file) order, the order it was left in
  const damage = chain(lvl.damagelist, "next").map((s) => exportRec(s, TB.SHOP_DAMAGE, ctx));
  if (ctx.inactive) damage.reverse();
  const d = G.u.uz, doors = Array.from({ length: G.doorindex }, (_, i) => { const c = nth(G.doors.constructor, G.doors, i); return [c.x, c.y]; });
  return {
    format: "nethack-livesnap-level-1", schemaVersion: 1, ruleset: RULESET, partId: id, levelId: id,
    identity: ctx.address(d.dnum, d.dlevel), lastActiveMove: String(lastActiveMove),
    regionAllocationCapacity: ctx.inactive ? G.n_regions : G.max_regions,
    flags: exportRec(lvl.flags, TB.LEVEL_FLAGS, ctx), arrival: exportRec(G, TB.ARRIVAL, ctx), map: TB.MAP.get(null, [], ctx), doors,
    rooms: Object.fromEntries(rooms.map((r) => [ctx.roomIds.get(r._a), exportRec(r, TB.ROOM_TABLE, ctx)])),
    roomOrder: rooms.map((r) => ctx.roomIds.get(r._a)),
    entities: { ...e, monsters: sortKeys(e.monsters), objects: sortKeys(e.objects), cemetery: TB.CEMETERY_CHAIN.get(G, [["level", "bonesinfo"]], ctx), shopDamage: damage },
    ordering: o, exclusions: chain(G.exclusion_zones, "next").map((z) => exportRec(z, TB.EXCLUSION, ctx)), heroTrack: TB.HERO_TRACK.get(null, [], ctx),
    waterLevel: waterLevel(ctx), specialState: { kind: "none", data: {} }, extensions: ctx.extensions.level(id),
  };
}

// ---- export: lights, inactive levels, the bundle ------------------------------------------------------
// Every timer is the global part's (entities.timers, in scheduler.timerQueue order), its target
// a $ref into the part that owns the object, or a level and square.  A light source's record
// is in the part of what it is attached to (the global part for the hero's), and the global
// ordering.lightSources lists $refs to them: the active ones in light_base order, then each
// inactive level's batch.

/** The light sources on light_base, each with the part that owns it (its target's). */
function lights(ctx) {
  return chain(G.light_base, "next").map((ls) => {
    const [kind, target] = TB.lightTarget(ls), saved = ctx.part;
    ctx.part = kind === "hero" ? "global" : ctx.owner(target) ?? ctx.part;
    const record = exportRec(ls, TB.LIGHT, ctx), out = { id: record.id, part: ctx.part, record };
    ctx.part = saved;
    return out;
  });
}

let engrTimes = null; // engraving address -> its saved engr_time (rest_engravings() resets it)
function engrReader(nhfp, ep, name) {
  historical_sfi_engr(nhfp, ep, name);
  engrTimes?.set(ep._a, ep.engr_time);
}
function loadLevel(l) {
  const sp = stack_frame();
  try {
    const nhfp = open_levelfile(l, stack_array(char, 256));
    engrTimes = new Map();
    getlev(nhfp, G.hackpid, l);
    close_nhfile(nhfp);
  } finally { stack_pop(sp); }
}
/**
 * first(), then f(ledger, savedMoves) for each saved inactive level, loaded in the level
 * globals; the heap is put back.  The current level is first freed, as goto_level() does before
 * it loads another level; each saved level, in ascending ledger order, is loaded with u.uz set to
 * it, moves at its saved timestamp (so nothing is aged by the load) and program_state.restoring =
 * REST_LEVELS (no monster catch-up, no RNG), exported, and freed again.
 */
function withInactiveLevels(machine, first, f) {
  const clib = machine.clib, top = clib.sbrk(0) >>> 0, heap = clib.HEAPU8.slice(0, top), rt = rt_state_save();
  const here = ledger_no(G.u.uz), procs = sfiprocs[historical].fn, reader = procs.sf_engr;
  try {
    first();
    savelev(get_freeing_nhfile(), here);
    G.u.usteed = G.u.ustuck = null;
    procs.sf_engr = engrReader;
    G.program_state.restoring = REST_LEVELS;
    for (let l = 1; l <= maxledgerno(); l++) {
      if (l === here || !(G.level_info[l].flags & LFILE_EXISTS)) continue;
      const d = ledger_to_dnum(l);
      G.u.uz.dnum = d;
      G.u.uz.dlevel = l - G.dungeons[d].ledger_start;
      loadLevel(l); // to learn the level's timestamp (svo.omoves)
      savelev(get_freeing_nhfile(), l);
      const omoves = G.omoves;
      G.moves = omoves;
      loadLevel(l);
      f(l, omoves);
      savelev(get_freeing_nhfile(), l);
    }
  } finally {
    engrTimes = null;
    procs.sf_engr = reader;
    const now = clib.sbrk(0) >>> 0;
    clib.HEAPU8.set(heap);
    if (now > top) clib.HEAPU8.fill(0, top, now);
    rt_state_restore(rt);
  }
}

/** The `game` bundle of the game in memory (ext: the extension host's { global, level(id) } extensions). */
function exportBundle(session, ext) {
  const ctx = exportContext(session);
  ctx.extensions = ext;
  const here = G.u.uz, hereId = ctx.levelId(here.dnum, here.dlevel), moves = G.moves, lvl = G.level;
  for (const head of [G.invent, G.migrating_objs, G.billobjs, G.gmst_invent]) claimObjects(ctx, head, "global");
  claimMonsters(ctx, G.migrating_mons, "global", (m) => (m.mstate & M.MON_LIMBO ? "limbo" : "migrating"));
  claimMonsters(ctx, G.mydogs, "global", () => "following");
  claimMonsters(ctx, lvl.monlist, hereId);
  claimObjects(ctx, lvl.objlist, hereId);
  claimObjects(ctx, lvl.buriedobjlist, hereId);
  ctx.billShk = new Map();
  for (const head of [lvl.monlist, G.migrating_mons, G.mydogs]) addBills(ctx.billShk, head);
  ctx.levelHere = hereId;
  ctx.lights = lights(ctx);
  const levels = { [hereId]: levelDocument(ctx, hereId, moves) };

  ctx.part = "global";
  const objects = {}, monsters = {}, timers = {}, timerQueue = [];
  for (const head of [G.invent, G.migrating_objs, G.billobjs, G.gmst_invent]) objectRecords(ctx, head, objects);
  monsterRecords(ctx, G.migrating_mons, monsters, objects);
  monsterRecords(ctx, G.mydogs, monsters, objects);
  for (const t of chain(G.timer_base, "next")) { const r = exportRec(t, TB.TIMER, ctx); timers[r.id] = r; timerQueue.push(r.id); }
  const scoped = (ls) => ({ $ref: `${ls.part === "global" ? "" : ls.part}#/entities/lightSources/${ls.id}` });
  const ordering = {
    migratingMonsters: ctx.ids("monsters", G.migrating_mons, "nmon"), migratingObjects: ctx.ids("objects", G.migrating_objs, "nobj"),
    billObjects: ctx.ids("objects", G.billobjs, "nobj"), followersInTransit: ctx.ids("monsters", G.mydogs, "nmon"),
    lightSources: ctx.lights.map(scoped),
  };
  const lightSources = Object.fromEntries(ctx.lights.filter((l) => l.part === "global").map((l) => [l.id, l.record]));
  const global = globalDocument(ctx, { monsters: sortKeys(monsters), objects, timers, lightSources }, ordering, timerQueue);

  // the presentation (which allocates on the game's heap: the status highlight rules), then the
  // inactive levels, each adding its own batch of bill objects, lights and timers
  let shown = null;
  const show = () => { shown = TB.presentation(ctx); };
  if (!session.machine) show();
  else {
    const active = new Set(timerQueue);
    withInactiveLevels(session.machine, show, (l, omoves) => {
      const id = `level:${l}`;
      Object.assign(ctx, {
        inactive: true,
        engravingTime: (eg) => engrTimes.get(eg._a) ?? eg.engr_time,
        engravingText: (eg, state) => eg._a + eg.constructor.size + state * eg.engr_szeach,
      });
      addBills(ctx.billShk, G.level.monlist);
      claimMonsters(ctx, G.level.monlist, id);
      claimObjects(ctx, G.level.objlist, id);
      claimObjects(ctx, G.level.buriedobjlist, id);
      claimObjects(ctx, G.billobjs, "global");
      ctx.levelHere = id;
      ctx.lights = lights(ctx).filter((ls) => ls.part === id).reverse(); // (saved order, as above)
      levels[id] = levelDocument(ctx, id, omoves);
      ctx.part = "global";
      objectRecords(ctx, G.billobjs, global.entities.objects);
      global.ordering.billObjects.push(...ctx.ids("objects", G.billobjs, "nobj"));
      global.ordering.lightSources.push(...ctx.lights.map(scoped));
      // the level's batch in its saved order: restore_timers() inserts each timer before any
      // with an equal deadline, so a load reverses each run of equal deadlines
      const batch = chain(G.timer_base, "next").filter((t) => !active.has(`timer:${t.tid}`)).map((t) => exportRec(t, TB.TIMER, ctx));
      for (let i = 0; i < batch.length;) {
        let j = i;
        while (j < batch.length && batch[j].deadline === batch[i].deadline) j++;
        for (const t of batch.slice(i, j).reverse()) {
          global.entities.timers[t.id] = t;
          global.scheduler.timerQueue.push(t.id);
        }
        i = j;
      }
    });
  }
  global.entities.objects = sortKeys(global.entities.objects);
  global.entities.timers = sortKeys(global.entities.timers);
  for (const [id, g] of Object.entries(global.dungeon.generatedLevels)) g.partExists = !!levels[id];

  const ids = Object.keys(levels).sort();
  // generation and the checkpoint's sequences are fields FIELDS.md 0 calls process-local (the
  // comparison deletes them): constants here, and moves for turnSequence; requirements lists
  // the extensions this bundle carries, as FIELDS.md 0 asks (import does not read it)
  const manifest = {
    format: "nethack-livesnap-manifest-1", schemaVersion: 1, profile: "continuous", ruleset: RULESET,
    gameId: ctx.gameId, generation: "1",
    checkpoint: { kind: "top-level-command-boundary", moves: String(moves), inputSequence: "0", turnSequence: String(moves) },
    currentLevel: hereId, global: { partId: "global", format: "nethack-livesnap-global-1" },
    levels: ids.map((id) => ({ levelId: id, part: { partId: id, format: "nethack-livesnap-level-1" }, roomOrder: levels[id].roomOrder })),
    presentation: { partId: "presentation", format: "nethack-livesnap-presentation-1" },
    requirements: [
      ...(global.extensions[MODULES] ? [MODULES] : []),
      ...(ids.some((id) => levels[id].extensions[DESCRIPTIONS]) ? [DESCRIPTIONS] : []),
    ].sort(),
    extensions: {},
  };
  return { format: "nethack-livesnap-bundle-1", schemaVersion: 1, manifest, parts: { global, ...levels, presentation: shown } };
}

function globalDocument(ctx, entities, ordering, timerQueue) {
  const rec = (v, t) => exportRec(v, t, ctx);
  return {
    format: "nethack-livesnap-global-1", schemaVersion: 1, ruleset: RULESET, partId: "global",
    identity: rec(G, TB.IDENTITY), time: rec(G, TB.TIME), rng: rec(G, TB.RNG), player: rec(G, TB.PLAYER),
    gameplayFlags: rec(G, TB.GAMEPLAY_FLAGS), hero: rec(G.u, TB.HERO), dungeon: dungeonState(ctx), knowledge: rec(G, TB.KNOWLEDGE),
    progress: rec(G, TB.PROGRESS), entities, ordering, scheduler: { timerQueue, extensions: {} },
    commandContext: rec(G, TB.COMMAND_CONTEXT), history: TB.historyState(ctx), staticOverlays: staticOverlays(),
    scriptState: { kind: "upstream-5.0.0", data: rec(G, TB.SCRIPT_DATA) },
    tutorial: { hungerWarningCompleted: false, suspension: suspension(ctx) },
    extensions: ctx.extensions.global,
  };
}

// nh.gamestate() (nhlua.c) keeps the real game while the tutorial is played: a copy of struct
// you, of disco[] and of mvitals[], the spell book, the move count, and the inventory chain
function suspension(ctx) {
  if (!G.gmst_stored) return null;
  Object.assign(ctx, { suspended: { invent: G.gmst_invent }, spellBook: G.gmst_spl_book });
  const hero = exportRec(view(struct_you, addr(G.gmst_ubak)), TB.HERO, ctx);
  ctx.suspended = ctx.spellBook = null;
  const disco = new Int16Array(uchars.buffer, addr(G.gmst_disco), NUM_OBJECTS), monsterVitality = {}, eggKnowledge = {};
  for (const { key, cIndex } of enumOf("monster").rows) {
    const v = nth(struct_mvitals, addr(G.gmst_mvitals), cIndex);
    monsterVitality[key] = exportRec(v, TB.VITALITY, ctx);
    if (v.mvflags & MV_KNOWS_EGG) eggKnowledge[key] = true;
  }
  return { moves: String(G.gmst_moves), hero, objectDiscoveries: [...disco].filter(Boolean).map((o) => enumOf("object").key(o)), monsterVitality, eggKnowledge };
}

function dungeonState(ctx) {
  const dungeons = {}, branches = {}, specialLevels = {}, generatedLevels = {};
  for (let d = 0; d < G.n_dgns; d++) dungeons[TB.dungeonKey(d)] = { ...exportRec(G.dungeons[d], TB.DUNGEON, ctx), themedRoomsAlignmentOrder: TB.themeOrder(d) };
  const branchOrder = chain(G.branches, "next").map((b) => { const r = exportRec(b, TB.BRANCH, ctx); branches[r.id] = r; return r.id; });
  const specialLevelOrder = chain(G.sp_levchn, "next").map((s, k) => { specialLevels[`special:${k + 1}`] = exportRec(s, TB.SPECIAL_LEVEL, ctx); return `special:${k + 1}`; });
  const seen = new Map(chain(G.mapseenchn, "next").map((m) => [ctx.levelId(m.lev.dnum, m.lev.dlevel), m]));
  for (let l = 1; l <= maxledgerno(); l++) {
    const id = `level:${l}`, flags = G.level_info[l].flags, m = seen.get(id);
    if (!(flags & (VISITED | LFILE_EXISTS)) && !m && l !== ledger_no(G.u.uz)) continue;
    const d = ledger_to_dnum(l);
    generatedLevels[id] = { level: id, address: ctx.address(d, l - G.dungeons[d].ledger_start), visited: !!(flags & VISITED),
      partExists: false, annotation: m?.custom ? js_string(m.custom) : null };
  }
  return { dungeons, branches, branchOrder, specialLevels, specialLevelOrder, generatedLevels, ...exportRec(G, TB.DUNGEON_STATE_SCALARS, ctx) };
}

function staticOverlays() {
  const objectDefinitions = {}, appearanceDefinitions = {};
  for (let i = 0; i < NUM_OBJECTS + addedCount("object"); i++) {
    const k = TB.slotKey(i);
    (k.includes(" appearance: ") ? appearanceDefinitions : objectDefinitions)[k] = TB.definitionRecord(i);
  }
  return { fruits: chain(G.ffruit, "nextf").map((f) => ({ id: `fruit:${f.fid}`, name: js_string(f.fname) })), objectDefinitions, appearanceDefinitions, extensions: {} };
}

// ---- import ---------------------------------------------------------------------------------------------
// The session boots a fresh game with the record's configuration (session.js openImportedSession)
// and, at its first moveloop_core() boundary, importBundle() replaces the whole game state from
// the record before the snapshot of that boundary is taken.  Memory is filled directly through the
// same tables as export, using the game's own allocators; no native save file is written (that
// would be a second implementation of the whole save format) and dorecover() is not run (its
// C-load side effects - welcome message, timers run, region and engraving rewrites - would have
// to be undone).
//
// derivations.json -> code (none draws gameplay RNG):
//   ruleset-static-tables        the boot game's tables (module types: ext/content.js), the
//                                record's objects[] overlays (importBundle() step 2), set_uasmon()
//   semantic-projections,        the tables' codecs as each record is filled; oclass from otyp
//   object-class-from-type,      and data from mnum (tables.js setObject(), MONSTER species)
//   monster-template-from-species
//   identity-registries,         ctx.views (id -> struct) and ctx.later() (importContext());
//   ownership-links              tables.js OBJ_PLACEMENT sets containers and carriers
//   ordered-chains               link() over each ordering array (fillLevel(), step 4)
//   level-occupancy-indexes      piles in fillLevel(), place_monster() / place_wsegs() in derive()
//   room-links                   fillLevel()'s rooms and subrooms (tables.js ROOM_TABLE)
//   timer-and-light-target-links timersAndLights()
//   dungeon-level-anchors        fillDungeon() (tables.js DUNGEON_STATE_SCALARS)
//   vision-and-lighting          vision_reset() in derive(); docrt() in drawScreen()
//   presentation                 drawScreen(), drawMap(); tables.js setHistoryState()

/** Views made by make(), each filled from its record by `table`, in list order, linked through `next`. */
const rebuild = (list, make, table, next, ctx) => link(list.map((r) => { const v = make(); importRec(v, table, r, ctx); return v; }), next);
/** Allocate a view for every record of a registry (filled by fill() once all exist). */
const allocate = (records, make, ctx) => { for (const id in records) ctx.views.set(id, zeroed(make())); };
const fill = (records, f, ctx) => { for (const [id, r] of Object.entries(records)) f(ctx.views.get(id), r, ctx); };
const fillMonster = (m, r, ctx) => importRec(m, TB.MONSTER, r, ctx);
const views = (ids, ctx) => ids.map((id) => ctx.views.get(id));

/** Fill the level globals from level document `doc` (and the global records it owns). */
function fillLevel(doc, g, ctx) {
  [G.u.uz.dnum, G.u.uz.dlevel] = ctx.dlevel(doc.levelId);
  clear_level_structures();
  Object.assign(ctx, { part: doc.levelId, levelHere: doc.levelId, lastActiveMove: +doc.lastActiveMove });
  const lvl = G.level, e = doc.entities, order = doc.ordering;
  TB.MAP.set(null, [], doc.map, ctx);
  importRec(lvl.flags, TB.LEVEL_FLAGS, doc.flags, ctx);
  importRec(G, TB.ARRIVAL, doc.arrival, ctx);
  G.doors_alloc = Math.max(doc.doors.length, 1);
  G.doors = allocView(struct_nhcoord, G.doors_alloc);
  doc.doors.forEach(([x, y], i) => { const c = nth(struct_nhcoord, G.doors, i); c.x = x; c.y = y; });
  G.doorindex = doc.doors.length;
  // rooms: main rooms first, then subrooms, each in roomOrder; the C arrays end with hx = -1
  const main = doc.roomOrder.filter((id) => num(id) <= MAXNROFROOMS), subs = doc.roomOrder.filter((id) => num(id) > MAXNROFROOMS);
  G.nroom = main.length;
  G.nsubroom = subs.length;
  main.forEach((id, i) => importRec(zeroed(G.rooms[i]), TB.ROOM_TABLE, doc.rooms[id], ctx));
  subs.forEach((id, i) => importRec(zeroed(TB.subroom(i)), TB.ROOM_TABLE, doc.rooms[id], ctx));
  G.rooms[main.length].hx = -1;
  TB.subroom(subs.length).hx = -1;
  G.exclusion_zones = rebuild(doc.exclusions, () => allocView(struct_exclusion_zone), TB.EXCLUSION, "next", ctx);
  TB.HERO_TRACK.set(null, [], doc.heroTrack, ctx);

  // monsters and objects (with the global bill objects of this level's shopkeepers)
  const bills = billObjectsOf(doc.levelId, g);
  allocate(e.monsters, newmonst, ctx);
  allocate(e.objects, newobj, ctx);
  allocate(bills, newobj, ctx);
  fill(e.monsters, fillMonster, ctx);
  fill(e.objects, TB.setObject, ctx);
  fill(bills, TB.setObject, ctx);
  lvl.monlist = link(views(order.monsters, ctx), "nmon");
  lvl.objlist = link(views(order.floorObjects, ctx), "nobj");
  lvl.buriedobjlist = link(views(order.buriedObjects, ctx), "nobj");
  G.billobjs = link(views(g.ordering.billObjects.filter((id) => bills[id] && bills[id].placement.kind !== "contained"), ctx), "nobj");
  for (const p of order.piles) {
    const objs = views(p.objects, ctx);
    objs.forEach((o, i) => { o.v.v_nexthere = objs[i + 1] ?? null; });
    lvl.objects[p.at[0]][p.at[1]] = objs[0];
  }
  // traps, engravings (with their text storage), stairs, shop damage, cemetery, regions, worms
  G.ftrap = rebuild(order.traps.map((id) => e.traps[id]), () => zeroed(newtrap()), TB.TRAP, "ntrap", ctx);
  G.head_engr = link(order.engravings.map((id) => engraving(e.engravings[id])), "nxt_engr");
  const sp = stack_frame(), dest = stack_struct(struct_d_level);
  for (const id of [...order.stairs].reverse()) { // stairway_add() prepends
    const s = e.stairs[id];
    [dest.dnum, dest.dlevel] = ctx.dlevel(s.destinationLevel);
    stairway_add(s.position[0], s.position[1], s.up ? 1 : 0, s.ladder ? 1 : 0, dest);
    G.stairs.u_traversed = s.traversedByHero ? 1 : 0; // (the stairway just added)
  }
  stack_pop(sp);
  lvl.damagelist = rebuild(e.shopDamage, () => allocView(struct_damage), TB.SHOP_DAMAGE, "next", ctx);
  TB.CEMETERY_CHAIN.set(G, [["level", "bonesinfo"]], e.cemetery, ctx);
  // regions: NhRegion *regions[] (4-byte pointers), at least regionAllocationCapacity long
  const regions = order.regions.map((id) => e.regions[id]), capacity = Math.max(doc.regionAllocationCapacity ?? regions.length, regions.length);
  const at = capacity ? mem(4 * capacity) : 0;
  G.n_regions = regions.length;
  G.max_regions = capacity;
  G.regions = at;
  regions.forEach((r, i) => { const v = allocView(NhRegion); importRec(v, TB.REGION, r, ctx); u32[at / 4 + i] = v._a; });
  // worms: wheads[] / wtails[] / wgrowtime[] by wormno
  const heads = wormSlot("wheads", 0), tails = wormSlot("wtails", 0);
  for (let n = 1; n < M.MAX_NUM_WORMS; n++) u32[heads + n] = u32[tails + n] = 0;
  for (const id of order.worms) {
    const w = e.worms[id], n = num(id), segs = w.segments.map(([x, y]) => { const s = newseg(); s.nseg = null; s.wx = x; s.wy = y; return s; });
    link(segs, "nseg");
    u32[tails + n] = segs[0]._a;
    u32[heads + n] = segs[segs.length - 1]._a;
    growTime(n)[0] = +w.nextGrowthMove;
  }
  fillWater(doc.waterLevel);
  if (doc.levelId !== g.hero.level) timersAndLights([doc.levelId], g, ctx);
  ctx.runLater();
}

/** The global objects on the bills of this level's shopkeepers, with their contents. */
function billObjectsOf(levelId, g) {
  const out = {}, all = Object.entries(g.entities.objects);
  for (const [id, r] of all) if (r.placement.kind === "shop-bill" && partOf(r.placement.shopkeeper) === levelId) out[id] = r;
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, r] of all) if (!out[id] && r.placement.kind === "contained" && out[idOf(r.placement.container)]) { out[id] = r; grew = true; }
  }
  return out;
}

/** A struct engr with its three texts in one block after it (each text a suffix of its storage when recoverable text is longer). */
function engraving(r) {
  const texts = [r.recoverableText ?? r.actualText, r.recoverableRememberedText ?? r.rememberedText, r.pristineText];
  const each = Math.max(...texts.map((t) => t.length)) + 1, ep = newengr(each * 3), base = ep._a + struct_engr.size;
  memset(ep._a, 0, struct_engr.size + each * 3);
  [ep.engr_x, ep.engr_y] = r.position;
  ep.engr_szeach = each;
  ep.engr_alloc = each * 3;
  texts.forEach((t, i) => put_string(base + i * each, t));
  ep.engr_txt[actual_text] = base + (texts[0].length - r.actualText.length);
  ep.engr_txt[remembered_text] = base + each + (texts[1].length - r.rememberedText.length);
  ep.engr_txt[pristine_text] = base + 2 * each;
  ep.engr_time = +r.completionMove;
  ep.engr_type = TB.ENGRAVING_TYPES().indexOf(r.type);
  ep.guardobjects = r.guardsObjects ? 1 : 0; ep.nowipeout = r.wipeproof ? 1 : 0;
  ep.eread = r.read ? 1 : 0; ep.erevealed = r.revealed ? 1 : 0;
  return ep;
}

function fillWater(w) {
  G.bbubbles = G.ebubbles = null;
  const hero = staticCell("hero_bubble", ptr_to("struct_bubble"));
  if (hero) hero[0] = null;
  if (!w) return;
  [G.xmin, G.xmax, G.ymin, G.ymax] = [w.bounds.lowX - 1, w.bounds.highX + 1, w.bounds.lowY - 1, w.bounds.highY + 1];
  const list = w.order.map((id) => {
    const r = w.bubbles[id], b = allocView(struct_bubble);
    [b.x, b.y, b.dx, b.dy] = [r.origin[0], r.origin[1], r.velocity.dx, r.velocity.dy];
    uchars[b.bm] = r.width; uchars[b.bm + 1] = r.height;
    r.rows.forEach((x, i) => { uchars[b.bm + 2 + i] = x; });
    if (id === w.heroSteeringBubble && hero) hero[0] = b;
    return b;
  });
  list.forEach((b, i) => { b.prev = list[i - 1] ?? null; b.next = list[i + 1] ?? null; });
  G.bbubbles = list[0] ?? null;
  G.ebubbles = list.at(-1) ?? null;
}

/**
 * Install the timers and lights of the parts in `owners` (an inactive level: its own batch; the
 * current level and "global": the active batch), in their recorded order.
 */
function timersAndLights(owners, g, ctx) {
  const mine = (t) => owners.includes(t.kind === "level" ? t.target.level : partOf(t.target) ?? "global");
  G.timer_base = rebuild(g.scheduler.timerQueue.map((id) => g.entities.timers[id]).filter(mine), () => allocView(struct_fe), TB.TIMER, "next", ctx);
  const lights = g.ordering.lightSources.filter((r) => owners.includes(partOf(r) ?? "global"));
  G.light_base = rebuild(lights.map((r) => (partOf(r) ? ctx.bundle.parts[partOf(r)] : g).entities.lightSources[idOf(r)]), () => allocView(struct_ls_t), TB.LIGHT, "next", ctx);
}

function fillDungeon(d, ctx) {
  // dungeon numbers in ledger order (dungeon.c init_dungeons(): each dungeon's ledgers follow the
  // previous one's); the map's member order means nothing (a writer may sort it)
  const keys = Object.keys(d.dungeons).sort((a, b) => d.dungeons[a].ledgerStart - d.dungeons[b].ledgerStart);
  G.n_dgns = keys.length;
  keys.forEach((k, i) => importRec(G.dungeons[i], TB.DUNGEON, d.dungeons[k], ctx));
  importRec(G, TB.DUNGEON_STATE_SCALARS, d, ctx);
  G.branches = rebuild(d.branchOrder.map((id) => d.branches[id]), () => allocView(struct_branch), TB.BRANCH, "next", ctx);
  G.sp_levchn = rebuild(d.specialLevelOrder.map((id) => d.specialLevels[id]), () => allocView(struct_s_level), TB.SPECIAL_LEVEL, "next", ctx);
  for (let l = 0; l < G.level_info.length; l++) G.level_info[l].flags = 0;
  for (const g of Object.values(d.generatedLevels)) if (g.visited) G.level_info[num(g.level)].flags |= VISITED;
  // the themed-room Lua states: loaded where the record has an order (which they then get)
  keys.forEach((k, i) => {
    const order = d.dungeons[k].themedRoomsAlignmentOrder;
    if (G.luathemes[i] && !order) { nhl_done(G.luathemes[i]); G.luathemes[i] = 0; }
    if (!G.luathemes[i] && order) G.luathemes[i] = TB.loadLua(G.dungeons[i].themerms); // (draws the shuffle; the RNG is installed last)
    if (order) TB.setThemeOrder(G.luathemes[i], order);
  });
}

/**
 * Replace the running (boot) game by the record's.  modules(extensions) puts the extension
 * modules' state back before the screen is drawn (their map descriptions show on it).
 */
function importBundle(record, modules) {
  const game = record.game, parts = Object.fromEntries(Object.entries(game.parts).map(([id, p]) => [id, expandDefaults(p, partDef(id))]));
  const g = parts.global, ctx = importContext(record), here = g.hero.level;
  ctx.bundle = { parts };

  // 1. drop the boot game's level and global entities
  savelev(get_freeing_nhfile(), ledger_no(G.u.uz));
  allunworn();
  G.invent = G.migrating_objs = G.billobjs = G.migrating_mons = G.mydogs = G.timer_base = G.light_base = G.u.usteed = G.u.ustuck = null;

  // 2. global scalars, then the objects[] overlays (fruits and slot definitions)
  fillDungeon(g.dungeon, ctx);
  for (const [t, r] of [[TB.IDENTITY, g.identity], [TB.PLAYER, g.player], [TB.GAMEPLAY_FLAGS, g.gameplayFlags]]) importRec(G, t, r, ctx);
  G.moves = +g.time.moves;
  importRec(G, TB.KNOWLEDGE, g.knowledge, ctx);
  importRec(G, TB.PROGRESS, g.progress, ctx);
  const s = g.staticOverlays;
  G.ffruit = link(s.fruits.map((f) => { const v = allocView(struct_fruit); v.fid = num(f.id); put_string(v.fname, f.name); return v; }), "nextf");
  for (const [k, r] of Object.entries({ ...s.objectDefinitions, ...s.appearanceDefinitions })) TB.setDefinition(TB.slotIndex(k), r);
  init_oclass_probs();

  // 3. inactive levels, written as level files
  for (const id of game.manifest.levels.map((l) => l.levelId).filter((id) => id !== here).sort((a, b) => num(a) - num(b))) {
    G.moves = +parts[id].lastActiveMove;
    fillLevel(parts[id], g, ctx);
    const nhfp = create_levelfile(num(id), mem(256)); // (its error-message buffer, BUFSZ)
    nhfp.mode = WRITING | FREEING;
    savelev(nhfp, num(id));
    close_nhfile(nhfp);
    G.level_info[num(id)].flags |= LFILE_EXISTS;
  }
  G.moves = +g.time.moves;

  // 4. the current level, then the global entities and the hero
  fillLevel(parts[here], g, ctx);
  const globals = Object.fromEntries(Object.entries(g.entities.objects).filter(([, r]) => !(r.placement.kind === "shop-bill" || ctx.views.has(r.id))));
  allocate(g.entities.monsters, newmonst, ctx);
  allocate(globals, newobj, ctx);
  fill(g.entities.monsters, fillMonster, ctx);
  fill(globals, TB.setObject, ctx);
  G.migrating_mons = link(views(g.ordering.migratingMonsters, ctx), "nmon");
  G.mydogs = link(views(g.ordering.followersInTransit, ctx), "nmon");
  G.migrating_objs = link(views(g.ordering.migratingObjects, ctx), "nobj");
  ctx.part = "global";
  importRec(G.u, TB.HERO, g.hero, ctx);
  fillSuspension(g.tutorial.suspension, ctx);
  importRec(G, TB.COMMAND_CONTEXT, g.commandContext, ctx);
  importRec(G, TB.SCRIPT_DATA, g.scriptState.data, ctx);
  timersAndLights(["global", here], g, ctx);
  ctx.runLater();
  TB.setHistoryState(g.history, ctx);

  modules({ global: g.extensions, levels: Object.fromEntries(game.manifest.levels.map((l) => [l.levelId, parts[l.levelId].extensions])) });

  // 5. derived state (derivations.json order) and the screen, then the RNG states: last, as
  // the steps before may draw (fillDungeon() loading a themed-room Lua state shuffles)
  derive(g, ctx);
  drawScreen(parts.presentation);
  G.context.move = 0; // a resumed game's first moveloop_core() goes straight to the command
  // (its once-per-command code may draw on the map, e.g. hallucinated monsters: the map is
  // drawn again, and the RNG states installed, when the first key is read)
  const resume = () => { drawMap(parts.presentation); importRec(G, TB.RNG, g.rng, ctx); };
  resume();
  return { gameId: g.identity.gameId, resume };
}

/** The real game a tutorial keeps (nhlua.c nh.gamestate(); export: suspension()). */
function fillSuspension(t, ctx) {
  G.gmst_stored = t ? 1 : 0;
  if (!t) return;
  G.gmst_moves = +t.moves;
  const ubak = allocView(struct_you);
  Object.assign(ctx, { suspended: {}, spellBook: G.gmst_spl_book });
  importRec(ubak, TB.HERO, t.hero, ctx);
  ctx.suspended = ctx.spellBook = null;
  G.gmst_ubak = ubak._a;
  const disco = mem(2 * NUM_OBJECTS);
  new Int16Array(uchars.buffer, disco, NUM_OBJECTS).set(t.objectDiscoveries.map((k) => enumOf("object").code(k)).concat(Array(NUM_OBJECTS - t.objectDiscoveries.length).fill(0)));
  G.gmst_disco = disco;
  const vitals = mem(struct_mvitals.size * enumOf("monster").rows.length);
  for (const { key, cIndex } of enumOf("monster").rows) {
    const v = zeroed(nth(struct_mvitals, vitals, cIndex));
    v.mvflags = TB.noCorpse(cIndex);
    importRec(v, TB.VITALITY, t.monsterVitality[key], ctx);
    if (t.eggKnowledge[key]) v.mvflags |= MV_KNOWS_EGG;
  }
  G.gmst_mvitals = vitals;
}

function derive(g, ctx) {
  // mon.c pending_terrain_effects: the union of the fallout bits of the level's monsters, as
  // getlev() makes it (engines with the bits only)
  if (M.TERRAIN_FALLOUT_MASK) G.pending_terrain_effects = chain(G.level.monlist, "nmon").reduce((bits, m) => bits | (m.mstate & M.TERRAIN_FALLOUT_MASK), 0);
  // ruleset-static tables and semantic projections (set_uasmon() would prorate the saved
  // movement points to the boot game's form)
  const movement = G.u.umovement;
  set_uasmon();
  G.u.umovement = movement;
  G.youmonst.cham = G.u.mcham;
  importRec(G.u, TB.HERO.filter(([w]) => w === "properties"), g.hero, ctx);
  // (and polysense() the warning target; restore.c relinks its species)
  importRec(G, TB.COMMAND_CONTEXT.filter(([w]) => w === "warningTarget"), g.commandContext, ctx);
  const warn = G.context.warntype;
  warn.species = warn.speciesidx >= 0 ? mons[warn.speciesidx] : null;
  // level occupancy: floor monsters (not the steed) and worm tails
  for (const m of chain(G.level.monlist, "nmon")) {
    if (ctx.placements.get(m._a) !== "floor" || m === G.u.usteed) continue;
    place_monster(m, m.mx, m.my);
    if (m.wormno) place_wsegs(m, null);
  }
  // vision and display
  vision_reset();
  G.vision_full_recalc = 1;
}

/** Each map square drawn as the record's drawnGlyphs say, or else as remembered (FIELDS.md 14). */
function drawMap(p) {
  const drawn = new Map(p?.drawnGlyphs?.map((e) => [e.y * COLNO + e.x, e.glyph]));
  for (let y = 0; p?.drawnGlyphs && y < ROWNO; y++) {
    for (let x = 1; x < COLNO; x++) {
      const g = drawn.get(y * COLNO + x);
      show_glyph(x, y, g ? glyphNumber(g) : G.level.locations[x][y].glyph);
    }
  }
  flush_screen(1);
}

/** The message window and map of the presentation document (FIELDS.md 14, import). */
function drawScreen(p) {
  if (p) {
    importRec(G.iflags, TB.MAP_WINDOW, p.mapWindow, {});
    importRec(G.iflags, TB.DISPLAY_OPTIONS, p.displayOptions, {});
  }
  // restore.c: the Rogue level's symbols, reglyph_darkroom()'s symbol (the record's memory stays
  // as it is), the glyph map of a new level
  assign_graphics(Is_rogue_level(G.u.uz) ? ROGUESET : PRIMARYSET);
  check_gold_symbol(); // (as goto_level(): the status shows "$" when the set's gold symbol is blank)
  const sym = G.showsyms;
  uchars[sym + S_darkroom] = uchars[sym + (G.flags.dark_room && G.iflags.wc_color ? S_room : SYM_NOTHING + SYM_OFF_X)];
  reset_glyphmap(gm_levelchange);
  const w = p?.messageWindow ?? {}, cw = wins[G.WIN_MESSAGE], d = globalThis.ttyDisplay;
  d.toplin = TOPLINE_EMPTY; // (the boot game's message must not ask for --More-- on the redraw)
  // docrt()'s vision pass maps every square in view again (and feels the hero's: the ball and
  // chain); the record's memory of them is the saved state (FIELDS.md 8.2, 5.1), which the
  // original game may not have refreshed (an engraving wiped under the hero is still remembered
  // there), so it is put back
  const levl = G.level.locations, seen = G.lastseentyp, memory = [], felt = G.u.bc_felt;
  for (let x = 0; x < COLNO; x++) for (let y = 0; y < ROWNO; y++) memory.push(levl[x][y].glyph, chars[seen[x] + y]);
  docrt();
  for (let x = 0, i = 0; x < COLNO; x++) for (let y = 0; y < ROWNO; y++) { levl[x][y].glyph = memory[i++]; chars[seen[x] + y] = memory[i++]; }
  G.u.bc_felt = felt;
  cw.curx = cw.cury = 0;
  const text = (w.currentMessages ?? []).join("\n");
  if (text) {
    text.split("\n").forEach((row, y) => { tty_curs(globalThis.BASE_WINDOW, 1, y); putsyms(_(row)); cw.cury = y; });
    d.toplin = w.requiresAcknowledgement ? TOPLINE_NEED_MORE : TOPLINE_NON_EMPTY;
  } else d.toplin = TOPLINE_EMPTY;
  drawMap(p);
  // the time the status line shows, when behind (timebot() with moves equal to it, drawn anyway)
  if (p?.statusTimeShown != null) {
    const [moves, all] = [G.moves, G.update_all];
    [G.moves, G.update_all] = [+p.statusTimeShown, 1];
    timebot();
    [G.moves, G.update_all] = [moves, all];
  }
}
