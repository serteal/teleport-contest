// ext/host.js - the host side of the JavaScript extension API (phase2/extensions/API.md):
// ExtensionHost, which js/phase2/session.js makes once per session from config.jsModules, and
// every ext_* entry point the patched C code calls.  The file list of the host is in
// loader.js.
//
// Sections:
//   1. EXTENSIONHOST  constructor, snapshots (save/restore), `mods` and the `?` selector,
//                     load(), level states, Livesnap (exportState/importState/selectSaved...)
//   2. ENTRY POINTS   makeEntryPoints(): loading, `mods`, version line; then play:
//      2a. commands, moves and levels   cmd_before, hero_step/bump/climb, level_leave/travel,
//                                       end_turn, transfer/teleport landing
//      2b. levels and text              build_level, level_name, dungeons_made, notices,
//                                       conducts, map description, drawing
//      2c. fights and objects           attack_monster, hero_attack_monster,
//                                       monster_attack_hero, monster_lifesave, monster_killed,
//                                       monster_action, hero_kick, chat, pickup, pick_lock,
//                                       object_used
//      2d. rules for module types       fixed, holds, invokable, killer, artifacts, bones,
//                                       water names, floating support, branch names, #overview
//      2e. door_message                 door sites and the door lines (DOOR_LINES)
//      2f. stash                        stashState at the end of the game
//
// Module loading (API.md "Module identity and loading"):
//   1. constructor: config.jsModules checked and listed from module.json alone
//      (loader.js listingsOf); every module's source is scanned for operations this host
//      lacks (checkApiUse); the selection starts at each module's defaultEnabled;
//   2. before character creation the rc file's `mods` option (ext_mods_option) and the `?`
//      selector (ext_selector) change the selection;
//   3. newgame() calls ext_load -> load(): the selection is final.  The enabled modules' code
//      is imported (loader.js treeUrl); import() is asynchronous and the game is not, so
//      load() throws NeedImport and the session runs the game again from its start once the
//      Promise settles (session.js run()).  Then, per module in config.jsModules order:
//      `content` checked, `definition` and `levels` checked (content.js), the host's state
//      key __host_enabled set, install(api) run (api.js makeApi; listeners register),
//      `notices` checked.  Last, buildTypes() writes the module types into NetHack's tables
//      and a replacing branch rewrites dat/dungeon.lua before init_dungeons() reads it.
//
// Facts at a glance.  Each hook event: entry point, C site (src file: function), what the
// number returned to C means.  Every hook is skipped with no module enabled (host.game null),
// and C then keeps NetHack's own behaviour.  Hooks about a monster (attack_monster,
// monster_action, monster_attack_hero) run only the listeners of the modules that own its
// type; payloads are built from the C arguments at the moment of the call.
// - cmd_before: ext_cmd_before, cmd.c can_do_extcmd(); 0 vetoes the command, 1 goes on.
//   "handled" makes rhack() / doextcmd() skip the command's function and spend one turn
//   (ext_cmd_handled).  Each command clears the door site.
// - hero_step: ext_hero_step, hack.c domove_core(); 0 cancels the step, 2 the hero was moved
//   by a listener, 3 the target is the level's floating support (floatState), 1 goes on.
// - hero_bump: ext_hero_bump, domove_core() on a refused move; 1 when a listener scheduled
//   a level change (the turn is spent).
// - hero_climb: ext_hero_climb, do.c doup(), `<` where there are no up stairs; 0 (a listener
//   answered false) spends the turn, 1 gives NetHack's "You can't go up here."
// - hero_kick: ext_hero_kick, dokick.c dokick(); 0 a listener took the kick (one turn).
// - level_leave / level_travel: ext_level_leave / ext_level_travel, do.c goto_level();
//   observe.  Leaving a level clears its reflection overlays.  level_travel's `from` is the
//   level left, `new_level` whether it was made now.
// - end_turn: ext_end_turn, allmain.c, the end of moveloop_core(); observe; the screen is
//   flushed after it when a module listens.
// - monster_action: ext_monster_before / ext_monster_after, monmove.c dochugw(); "before"
//   answered false skips the monster's turn (0), a monster a listener killed returns 1
//   (dochugw()'s "died"), else -1 runs dochug() and then "after" (only when the monster
//   lives on the map).
// - attack_monster then hero_attack_monster: ext_attack_monster (uhitm.c melee and hmon,
//   dothrow.c, mthrowu.c, muse.c, explode.c, read.c, spell.c: the `kind` named at the
//   site), ext_zap_monster (zap.c bhitm(): "magic:<beam>" by the wand or spell),
//   ext_ray_at (zap.c dobuzz(): "magic:<ray>"); 0 refuses the attack: the site skips its
//   hit (melee: do_attack() spends the turn with no blow).  attack_monster asks
//   only for module monsters; hero_attack_monster then for any target the hero hits (not a
//   ray redirected to the steed).
// - monster_attack_hero: ext_monster_attack_hero, mhitu.c mattacku(), per attack slot, module
//   monsters only; 0 skips the attack, 2 a listener killed the attacker.
// - monster_lifesave: ext_monster_lifesave, mon.c lifesaved_monster(); 1 a listener saved it.
// - monster_killed: ext_monster_killed, mon.c monkilled() / xkilled() (how "hero" / "other");
//   observe.
// - chat: ext_chat, sounds.c dochat(); 1 a listener handled the #chat.
// - pickup: ext_pickup, pickup.c pickup_object(); observe.
// - pick_lock: ext_pick_lock, lock.c pick_lock() (box or door); 0 refuses (no time).
// - object_used: ext_object_used: apply.c doapply, potion.c dodip, read.c doread,
//   artifact.c arti_invoke, pickup.c use_container / tipcontainer ("loot"), lock.c
//   breakchestlock ("broken").  invoke, dip, read, loot and broken are asked only for
//   module objects (invoke only for an invokable type); loot and broken only observe.
//   Returns -1 for NetHack's own handling, else the command's ECMD_* result: ECMD_TIME when
//   a listener answered true or "used_up" (then useup()); with no answer an invoke prints
//   "Nothing happens.", a read "You have a strange feeling for a moment, then it passes.",
//   an apply of a module box opens it (use_container), of another module object "Sorry, I
//   don't know how to use that." (ECMD_OK).
// - door_message: ext_message, pline.c vpline(), every message line.  A line is offered only
//   at a door site marked by ext_door_site / ext_door_rm (lock.c, dokick.c, dig.c, zap.c,
//   monmove.c) and only when it is one of NetHack's door lines word for word
//   (DOOR_LINES: its `action`); the first non-empty string answer replaces the line.  The
//   site lasts until the next site or command.
// Other entry points (no hook runs):
// - ext_build_level: nhlua.c load_lua(): a branch level or a `levels` builder named `name`
//   runs build(api) on the level's Lua state (1), else 0: the native .lua file loads.
// - ext_level_name (dungeon.c listings): a branch level's displayName, else the proto.
// - ext_dungeons_made (allmain.c, after init_dungeons()): Branch.name().
// - ext_help_notices / ext_show_notice (pager.c dohelp()): the notices as menu items -1,
//   -2, ... after the license; one is paged through display_file() from a temporary file.
// - ext_rules_name / ext_conduct (insight.c show_conduct()): the replaced branch's
//   rulesName and its conducts whose state is not true.
// - ext_map_description (pager.c farlook): a square's description text.
// - ext_map_glyphinfo / ext_flush_reflections (display.c): api.js section 8 (drawing).
// - ext_fixed (mon.c, pickup.c): a module object type's `fixed` line (it cannot be moved);
//   ext_holds_nothing (objnam.c, pickup.c): a box type with holds false;
//   ext_invokable (artifact.c); ext_killer (end.c: the death names the type's killer, "killed
//   by a/an"); ext_artifact_made (do_name.c oname(): an identified module artifact is fully
//   identified but its curse status); ext_artifact_known (objnam.c obj_is_pname());
//   ext_artifact_box (lock.c: #force never destroys a module artifact box).
// - ext_level_has_types (bones.c can_make_bones()): 1 leaves no bones when a module type is
//   on the level, in a monster's or the hero's inventory, or buried.
// - ext_water_name (pager.c waterbody_name()): the first waterNames entry whose area holds
//   the square.  ext_floats (hack.c, dothrow.c): the level's floatState square.
// - ext_branch_name / ext_branch_noun (insight.c, hack.c, trap.c): displayName with a
//   leading "The " lowered / dropped.  ext_level_solved (dungeon.c #overview): a branch
//   level is solved when its completionState is true.
// - ext_stash_* (end.c really_done(), disclosure, score): see section 2f.
//
// Undo, redo and replay: all host state that can change during play (the selection, `game`,
// every module's api.state map, the World: map descriptions, reflection overlays, a pending
// api.transfer) is saved and restored with the C heap at every command boundary (save() /
// restore(), the session's snapshot pair; host/snapshot.js `extra`).  A snapshot taken
// before newgame() has game null, so a game run again from there loads the modules again
// into C tables that were rolled back too.  Not in a snapshot: imported module code
// (`namespaces`, not game state), World fields that restore() clears (building, handled,
// door) or that last only inside one operation (painting, teleporting), and
// `fetchedStashes` (set only once the game is over).
//
// Failures: a configuration the constructor refuses makes createSession() throw; a refusal in
// load() (a declaration that breaks API.md) or an error thrown by install() unwinds out of the
// C code and ends the game (session.js runOnce(): phase 'terminal'; an import throws it).  In
// play a module's error does not end the game (guarded()): a listener that throws answers
// undefined, a builder that throws leaves its level as far as it got; host.errors keeps them.
//
// Livesnap: exportState() / importState() give the api.state maps and the added types as
// FIELDS.md 4.1.1 modules.v1; exportLevels() / importLevels() the map descriptions as
// map-descriptions.v1; selectSaved() enables a record's modules before its boot game starts
// (sequence in livesnap/index.js).

import { _ } from "../rt/strings.js";
import { ptr_to, view } from "../rt/struct.js";
import { char } from "../rt/ctypes.js";
import { stack_array, stack_var } from "../rt/locals.js";
import { stack_frame, stack_pop } from "../rt/heap.js";
import { LongJmp } from "../rt/setjmp.js";
import { isGameEnd } from "../host/endgame.js";
import { gi, gm, program_state, svc, svh, svl, u } from "../src/decl.js";
import { struct_monst } from "../src/monst.h.js";
import { struct_obj, OBJ_FLOOR, OBJ_BURIED, OBJ_MIGRATING } from "../src/obj.h.js";
import { DEADMONSTER } from "../src/monst.h.macros.js";
import { ECMD_OK, ECMD_TIME, NROFARTIFACTS, FREEING, REST_LEVELS, WRITING } from "../src/hack.h.js";
import { NUM_OBJECTS } from "../src/objects.h.js";
import { NUMMONS } from "../src/monsters.h.js";
import { ROWNO } from "../src/global.h.js";
import { LFILE_EXISTS } from "../src/dungeon.h.js";
import { Is_container } from "../src/obj.h.macros.js";
import { fmon, fobj, levl } from "../src/rm.h.macros.js";
import { sokoban_dnum } from "../src/hack.h.macros.js";
import { fully_identify_obj, set_cknown_lknown, useup } from "../src/invent.js";
import { not_fully_identified } from "../src/objnam.js";
import { use_container } from "../src/pickup.js";
import { flush_screen, newsym } from "../src/display.js";
import { clear_nhwindow, curs, display_file, display_nhwindow, putstr } from "../src/winprocs.h.macros.js";
import { copyright_banner_line } from "../src/version.js";
import { wins } from "../win/tty/wintty.js";
import { create_levelfile, open_levelfile, close_nhfile } from "../src/files.js";
import { savelev } from "../src/save.js";
import { getlev } from "../src/restore.js";
import { ledger_no } from "../src/dungeon.js";
import { obj_extract_self } from "../src/mkobj.js";
import { discover_object } from "../src/o_init.js";
import { container_contents } from "../src/end.js";
import {
  Hooks, ModuleStates, acceptSelection, checkApiUse, checkNotices, defaultSelection, listingsOf, onMap, parseMods, refuse,
  reportedMods, treeUrl,
} from "./loader.js";
import {
  Branch, branchLevelId, buildTypes, cText, checkContent, menuItem, message, monsterView, objectView, onStack, pickAny,
  typeName, withCString,
} from "./content.js";
import { LevelLua, World, flushReflections, makeApi, mapGlyphinfo, teleportLanding, transferLanding } from "./api.js";

/**
 * f() for module code in play (a listener, a builder): an error it throws is noted in
 * host.errors and f's answer is undefined; the game's own unwinding (a longjmp to wait for a
 * key, the game's end) goes on through.
 */
function guarded(host, f) {
  const sp = stack_frame();
  try {
    return f();
  } catch (e) {
    if (e instanceof LongJmp || isGameEnd(e)) throw e;
    stack_pop(sp);
    host.errors.push(e);
    return undefined;
  }
}

/** Thrown out of the running game when module code must be imported first (session.js run()). */
export class NeedImport extends Error {
  constructor(promise) {
    super("extension modules are being imported");
    this.promise = promise;
  }
}

// ---- 1. EXTENSIONHOST -----------------------------------------------------------------------

const livesnapError = (id, rule) => new TypeError(`Livesnap: module '${id}' ${rule}`);

export class ExtensionHost {
  /** env: { vfs() } the game's file system. */
  constructor(jsModules = [], env = {}) {
    this.env = env;
    this.listings = listingsOf(jsModules);
    for (const l of this.listings) checkApiUse(l);
    this.enabled = defaultSelection(this.listings);
    this.modsErrors = [];
    this.errors = []; // what module code threw in play (guarded()); not game state
    this.states = new ModuleStates();
    this.world = new World();
    // the loaded modules, from load() on: { modules: [{ id, listing, ns, content, definition,
    // levels, api }] in config.jsModules order, hooks (Hooks), branch (Branch or null),
    // types (content.js Types), notices }
    this.game = null;
    this.namespaces = new Map(); // id -> imported entry module (kept across snapshots)
    this.entryPoints = makeEntryPoints(this);
  }

  enabledListings() {
    return this.listings.filter((_, i) => this.enabled[i]);
  }

  // `enabled` and `game` are shared, not copied: `enabled` is only ever replaced by a new
  // array, and `game` is not changed after load() (state that changes lives in states/world)
  save() {
    return { enabled: this.enabled, game: this.game, states: this.states.save(), world: this.world.save() };
  }

  restore(s) {
    this.enabled = s.enabled;
    this.game = s.game;
    this.states.restore(s.states);
    this.world.restore(s.world);
  }

  /**
   * The `mods` option's value ("" for `!mods`), or undefined: the next error to report about
   * the last value (each comes back once).
   */
  modsOption(value) {
    if (value !== undefined) {
      const { enabled, errors } = parseMods(this.listings, value || null);
      if (this.listings.length) this.enabled = enabled;
      this.modsErrors = this.listings.length ? errors : [];
    }
    return this.modsErrors.shift() ?? null;
  }

  /**
   * The `?` selector; false when no module is configured (then `?` keeps its meaning).  Its
   * page (API.md "The selector is a page of its own"): the screen is cleared before the menu,
   * and afterwards the startup screen is drawn again as tty's init_nhwindows() drew it (the
   * copyright banner at row 4); the prompt that was waiting is then asked again by its own
   * loop at the row it was asked at.
   */
  selector() {
    if (!this.listings.length) return false;
    const rows = [{ text: "Selected extensions are enabled for this game." }, { text: "" }];
    const at = [];
    this.listings.forEach((l, i) => {
      at.push(rows.length);
      rows.push({ text: l.name, letter: i < 26 ? String.fromCharCode(97 + i) : undefined, selected: this.enabled[i] });
      if (l.description) rows.push({ text: "    " + l.description });
    });
    const base = globalThis.BASE_WINDOW;
    const row = wins[base].cury;
    clear_nhwindow()(base);
    const picked = pickAny(rows, "Enable which game extensions?");
    if (picked) this.enabled = acceptSelection(this.listings, this.enabled, at.map((r) => picked.includes(r)));
    clear_nhwindow()(base);
    curs()(base, 1, 4);
    for (let i = 1; i <= 4; ++i) putstr()(base, 0, copyright_banner_line(i));
    putstr()(base, 0, _(""));
    display_nhwindow()(base, 0);
    curs()(base, 1, row);
    return true;
  }

  /** A Promise of the enabled modules' code imported, or null when it is. */
  importModules() {
    const missing = this.enabledListings().filter((l) => !this.namespaces.has(l.id));
    if (!missing.length) return null;
    return Promise.all(missing.map(async (l) => {
      this.namespaces.set(l.id, await import(treeUrl(l.id, l.record.files, l.entry)));
    }));
  }

  /**
   * ext_load, from newgame(): import, register and install the enabled modules, then build
   * their types.  Throws NeedImport while code is still to be imported (the session runs the
   * game again from its start once it is); does nothing with no module enabled or once loaded.
   */
  load() {
    const mods = this.enabledListings();
    if (!mods.length || this.game) return;
    const importing = this.importModules();
    if (importing) throw new NeedImport(importing);
    const hooks = new Hooks((fn, payload) => guarded(this, () => fn(payload)));
    const game = { modules: [], hooks, branch: null, types: null, notices: [] };
    this.game = game;
    for (const listing of mods) {
      const ns = this.namespaces.get(listing.id);
      const module = { id: listing.id, listing, ns, content: checkContent(listing, ns.content), definition: null, levels: {} };
      if (ns.definition !== undefined) {
        module.definition = Branch.check(listing, ns.definition);
        if (game.branch) refuse(listing.id, "a second branch replaces sokoban");
        game.branch = new Branch(module);
      }
      if (ns.levels !== undefined) module.levels = Branch.checkLevels(listing, ns.levels);
      if (typeof ns.install !== "function") refuse(listing.id, "the entry exports no install(api)");
      game.modules.push(module);
      this.states.set(listing.id, "__host_enabled", true);
      module.api = makeApi(this, module);
      ns.install(module.api);
      game.notices.push(...checkNotices(listing, ns.notices));
    }
    game.types = buildTypes(game.modules);
    if (game.branch) game.branch.install(this.env.vfs());
  }

  /** The builder of special level `name`: a branch level's, else a module's `levels` entry. */
  builderFor(name) {
    const level = this.game.branch?.level(name);
    if (level) return { module: this.game.branch.module, build: level.build };
    for (const module of this.game.modules) if (Object.hasOwn(module.levels, name)) return { module, build: module.levels[name] };
    return null;
  }

  /**
   * The api.state value a branch level's definition names by `field` (completionState,
   * floatState, stashState, reflectionState), of level `uz` (default: the hero's); undefined
   * outside the branch or when the level names none.
   */
  levelState(field, uz) {
    const id = branchLevelId(this, uz); // (null without a branch)
    const key = id && this.game.branch.level(id)[field];
    return key ? this.states.get(this.game.branch.module.id, key) : undefined;
  }

  /**
   * Does the current level's floatState hold (x, y) (API.md level.floatState): dry floating
   * support there for the hero.
   */
  floatsAt(x, y) {
    const v = this.levelState("floatState");
    return Array.isArray(v) && v.length === 2 && v[0] === x && v[1] === y && onMap(x, y);
  }

  /** The ai.mazesofmenace.phase2.modules.v1 extension, or null when no module is enabled. */
  exportState() {
    if (!this.game) return null;
    const types = this.game.types;
    const keys = (list) => list.map((t) => ({ key: `mod:${t.id}`, like: t.likeName }));
    return {
      modules: this.game.modules.map((m) => ({ id: m.id, version: m.listing.version, namespace: m.content?.namespace ?? null })),
      moduleState: Object.fromEntries(this.game.modules.map((m) => [m.id, this.states.exportEntry(m.id)])),
      objectTypes: keys(types.objects),
      monsterTypes: keys(types.monsters),
      artifactTypes: types.artifacts.map((t) => ({ key: `mod:${t.id}` })),
    };
  }

  /**
   * Restoring a save, step 1 (before the game is rebuilt): the save's modules (its modules.v1
   * extension, or null for a game with none) become the enabled ones, checked against the
   * configuration (same order, version and namespace), and their code is imported.  Then
   * load() registers and installs them, and importState() / importLevels() put the saved state
   * back.
   */
  async selectSaved(ext) {
    const saved = ext?.modules ?? [];
    const ids = saved.map((m) => m.id);
    this.enabled = this.listings.map((l) => ids.includes(l.id));
    let at = -1;
    for (const m of saved) {
      const i = this.listings.findIndex((l) => l.id === m.id);
      if (i < 0) throw livesnapError(m.id, "is not configured");
      if (i <= at) throw livesnapError(m.id, "is not configured in the same order");
      if (this.listings[i].version !== m.version) throw livesnapError(m.id, `is version ${this.listings[i].version}, the save's ${m.version}`);
      at = i;
    }
    await this.importModules();
  }

  /**
   * Restoring a save, step 2 (the modules loaded): each module's api.state map is replaced by
   * its saved moduleState entry, after the checks of API.md "On import"; then the current
   * level's reflection overlays are made again from its reflectionState.
   */
  importState(ext) {
    const keys = (list) => (list ?? []).map((t) => t.key).join();
    const own = this.exportState();
    if (["objectTypes", "monsterTypes", "artifactTypes"].some((k) => keys(ext[k]) !== keys(own[k]))) {
      throw new TypeError("Livesnap: the save's module types are not the configured modules' types");
    }
    for (const m of this.game.modules) {
      const saved = ext.modules?.find((s) => s.id === m.id);
      if (!saved || saved.namespace !== (m.content?.namespace ?? null)) throw livesnapError(m.id, "has another namespace in the save");
      const entry = ext.moduleState?.[m.id];
      if (!entry || entry.__host_enabled !== true) throw livesnapError(m.id, "has no saved state");
      if (entry.schema_version !== undefined && entry.schema_version !== m.listing.version) {
        refuse(m.id, `saved state schema_version ${entry.schema_version} differs from version ${m.listing.version}`);
      }
      this.states.importEntry(m.id, entry);
    }
    this.rebuildReflections();
  }

  /** The map-descriptions.v1 extension of every level that has one: { ledger number: ext }. */
  exportLevels() {
    return this.world.exportLevels();
  }

  /** Put back the map descriptions of the levels of a save ({ ledger number: ext }). */
  importLevels(levels) {
    for (const [ledger, ext] of Object.entries(levels)) this.world.importLevel(Number(ledger), ext);
  }

  /**
   * The current level's transient reflections, from its reflectionState ([[sx, sy, tx, ty]]):
   * no module code runs and nothing random is drawn.
   */
  rebuildReflections() {
    this.world.overlays.clear();
    const tuples = this.levelState("reflectionState");
    if (!Array.isArray(tuples)) return;
    for (const t of tuples) {
      if (Array.isArray(t) && t.length === 4 && t.every(Number.isInteger)) {
        this.world.overlays.set(`${t[2]},${t[3]}`, [t[0], t[1]]);
        newsym(t[2], t[3]);
      }
    }
  }
}

// ---- 2. ENTRY POINTS ------------------------------------------------------------------------
// Each hook's entry point turns the C arguments into the hook's payload, runs the listeners
// through run() (loader.js Hooks decides which answer ends the loop) and gives C back a
// number; an entry point that returns nothing gives C 0 (host/boot.js).

const at = (x, y) => ({ x, y });
const NOTICE_PATH = "/extension-notice";
// the `kind` of ext_ray_at's ray type (zap.c: abs(type) % 10) and of ext_zap_monster's beam
// (bhitm()'s wands and spells, the potion of polymorph, by object name)
const RAYS = ["magic-missile", "fire", "cold", "sleep", "death", "lightning", "poison-gas", "acid"];
const BEAMS = { striking: "striking", "force bolt": "striking", "slow monster": "slow", "speed monster": "speed",
  "undead turning": "turn-undead", "turn undead": "turn-undead", polymorph: "polymorph", cancellation: "cancellation",
  teleportation: "teleportation", "make invisible": "invisibility", invisibility: "invisibility", "wizard lock": "locking",
  locking: "locking", probing: "probing", opening: "opening", knock: "opening", healing: "healing", "extra healing": "healing",
  light: "light", sleep: "sleep", "stone to flesh": "stone-to-flesh", "drain life": "drain-life" };
const OWN_ONLY = ["invoke", "dip", "read", "loot", "broken"]; // object_used of module objects only

function makeEntryPoints(host) {
  const types = () => host.game.types;
  // dispatch `event` to the listeners `filter` accepts (all when absent); host.trace, when
  // the embedder sets one, observes each event that has a listener, with its payload
  const run = (event, payload, filter) => {
    if (!host.game) return undefined;
    if (host.game.hooks.has(event, filter)) host.trace?.(`on:${event}`, payload);
    return host.game.hooks.dispatch(event, payload, filter);
  };
  const monster = (a) => view(struct_monst, a);
  const object = (a) => view(struct_obj, a);
  // the views of a C monster / object address
  const monsterViewAt = (a) => monsterView(monster(a), types());
  const objectViewAt = (a) => objectView(object(a), types());
  // a filter of the modules that own a monster's type (null: a native type)
  const owners = (m) => host.game?.types.ownersOf(m.mnum);
  const move = (fx, fy, tx, ty) => ({ from: at(fx, fy), to: at(tx, ty), level: branchLevelId(host) });
  let travelFrom = null; // the level goto_level() leaves (level_leave), for level_travel's `from`
  // attack_monster for a module monster, then hero_attack_monster for any target the hero hits
  const attack = (m, kind, hero) => {
    if (!host.game) return 1;
    const owned = owners(m);
    const payload = { ...monsterView(m, types()), kind };
    if (owned && run("attack_monster", payload, owned) === false) return 0;
    return +!(hero && run("hero_attack_monster", payload) === false);
  };
  const objType = (otyp) => host.game?.types.objectAt(otyp) ?? null;
  // the module artifact an object is, when declared identified
  const identified = (obj) => {
    const art = host.game && obj.oartifact > NROFARTIFACTS ? host.game.types.artifactAt(obj.oartifact) : null;
    return art?.identified ? art : null;
  };
  // a C string of a text, or 0 for none
  const textOr0 = (text) => (text ? _(text) : 0);
  // the replaced branch's displayName with a leading "The " replaced by `the`, or 0
  const branchName = (the) => {
    const name = host.game?.branch?.def.displayName;
    return name ? _(name.replace(/^The /, the)) : 0;
  };
  let replying = false; // a door_message listener is running (its own lines are not offered)

  return {
    // ---- loading and the `mods` option
    ext_mods_option: (value) => {
      const err = host.modsOption(value ? cText(value) : undefined);
      return err === null ? 0 : _(err);
    },
    ext_mods_value: () => (host.listings.length ? _(reportedMods(host.listings, host.enabled)) : 0),
    ext_selector: () => +host.selector(),
    ext_load: () => host.load(),
    ext_version_line: () => {
      const on = host.enabledListings();
      return on.length ? _("Extensions: " + on.map((l) => `${l.name} ${l.version}`).join(", ")) : 0;
    },

    // ---- 2a. commands, moves and levels
    // can_do_extcmd(): false vetoes the command, "handled" skips its function (one turn)
    ext_cmd_before: (name) => {
      host.world.door = null; // a door site lasts until the next command
      const answer = run("cmd_before", cText(name));
      host.world.handled = answer === "handled"; // not left over from a refused command
      return +(answer !== false);
    },
    ext_cmd_handled: () => {
      const handled = host.world.handled;
      host.world.handled = false;
      return +handled;
    },
    // the tail of moveloop_core(); the screen is flushed when a module listens
    ext_end_turn: () => {
      if (!host.game?.hooks.has("end_turn")) return;
      run("end_turn", { timeSpent: !!svc.context.move });
      flush_screen(1);
    },
    // domove_core(): 0 cancels the step, 2 the hero was moved, 3 floating support, 1 goes on
    ext_hero_step: (fx, fy, tx, ty) => {
      if (run("hero_step", move(fx, fy, tx, ty)) === false) return 0;
      if (u.ux !== fx || u.uy !== fy) return 2;
      return host.floatsAt(tx, ty) ? 3 : 1;
    },
    // 1 when a listener scheduled a level change (the bump then spends the turn)
    ext_hero_bump: (fx, fy, tx, ty) => {
      run("hero_bump", move(fx, fy, tx, ty));
      return +!!u.utotype;
    },
    ext_hero_climb: (x, y) => +(run("hero_climb", { at: at(x, y), level: branchLevelId(host) }) !== false),
    ext_hero_kick: (fx, fy, tx, ty) => +(run("hero_kick", move(fx, fy, tx, ty)) !== false),
    ext_level_leave: () => {
      travelFrom = { dnum: u.uz.dnum, dlevel: u.uz.dlevel }; // goto_level() resets u.uz0 before its end
      run("level_leave", undefined);
      host.world.overlays.clear(); // reflections end with the level
    },
    ext_level_travel: (made) => run("level_travel", {
      from: travelFrom,
      to: { dnum: u.uz.dnum, dlevel: u.uz.dlevel, x: u.ux, y: u.uy },
      new_level: !!made,
    }),
    ext_transfer_landing: () => transferLanding(host),
    ext_teleport_landing: (x, y) => teleportLanding(host, x, y),

    // ---- 2b. levels and text
    // load_lua(): the level `name` is a module's (a branch level, or a `levels` builder):
    // run its build(api) on the level's Lua state L; 0 lets the native .lua file load
    ext_build_level: (L, name) => {
      const found = host.game && host.builderFor(cText(name).replace(/\.lua$/, ""));
      if (!found) return 0;
      const { module, build } = found;
      host.world.building = { lua: new LevelLua(L, host, module), module };
      try {
        guarded(host, () => build(module.api));
      } finally {
        host.world.building = null;
      }
      return 1;
    },
    // a special level's name as the wizard's listings show it
    ext_level_name: (proto) => {
      const level = host.game?.branch?.level(cText(proto));
      return level?.displayName ? _(level.displayName) : proto;
    },
    // after init_dungeons(): the replaced branch's dungeon is shown by its displayName
    ext_dungeons_made: () => host.game?.branch?.name(),
    // dohelp(): the notices, after "The NetHack license.", as items -1, -2, ...
    ext_help_notices: (win) => (host.game?.notices ?? []).forEach((n, k) => menuItem(win, -(k + 1), n.title)),
    // one paged as display_file() pages the license: from a file of its text, then gone
    ext_show_notice: (k) => {
      const vfs = host.env.vfs();
      vfs.writeFile(NOTICE_PATH, Uint8Array.from(host.game.notices[k].lines.join("\n") + "\n", (c) => c.charCodeAt(0)));
      try {
        withCString(NOTICE_PATH, (p) => display_file()(p, 1));
      } finally {
        vfs.unlink(NOTICE_PATH);
      }
    },
    // show_conduct(): the replaced branch's rules and its conducts still kept
    ext_rules_name: () => textOr0(host.game?.branch?.def.rulesName),
    ext_conduct: (i) => {
      const branch = host.game?.branch;
      const kept = (branch?.def.conducts ?? []).filter((c) => host.states.get(branch.module.id, c.state) !== true);
      return textOr0(kept[i]?.text);
    },
    // farlook: the text a module gave the square, or 0
    ext_map_description: (x, y) => textOr0(host.game && host.world.description(x, y)?.text),
    ext_map_glyphinfo: (x, y, glyph, info) => mapGlyphinfo(host, x, y, glyph, info),
    ext_flush_reflections: () => flushReflections(host),

    // ---- 2c. fights and objects (1 lets NetHack go on, 0 refuses, unless stated)
    ext_attack_monster: (a, kind, hero) => attack(monster(a), cText(kind), hero),
    ext_zap_monster: (a, o) => attack(monster(a), `magic:${BEAMS[typeName(object(o).otyp)] ?? "striking"}`, true),
    // the hero's rays (type >= 0) ask hero_attack_monster, but not one redirected to the steed
    // (dobuzz()'s `goto buzzmonst` when the ray reaches a riding hero)
    ext_ray_at: (a, type) => attack(monster(a), `magic:${RAYS[Math.abs(type) % 10]}`, type >= 0 && monster(a) !== u.usteed),
    // mattacku(), per attack slot: 2 when a listener killed the attacker
    ext_monster_attack_hero: (a, slot) => {
      const m = monster(a);
      const owned = host.game && owners(m);
      if (!owned) return 1;
      const answer = run("monster_attack_hero", { ...monsterView(m, types()), slot }, owned);
      return DEADMONSTER(m) ? 2 : +(answer !== false);
    },
    // dochugw(): a module monster's turn is asked first ("before": false replaces it, and it
    // returns 0) and reported after ("after", if it lives on the map); -1 runs dochug()
    ext_monster_before: (a) => {
      const m = monster(a);
      const owned = owners(m);
      if (!owned) return -1;
      if (run("monster_action", { ...monsterView(m, types()), phase: "before" }, owned) === false) return 0;
      return DEADMONSTER(m) ? 1 : -1;
    },
    ext_monster_after: (a) => {
      const m = monster(a);
      const owned = owners(m);
      if (owned && !DEADMONSTER(m) && m.mx) run("monster_action", { ...monsterView(m, types()), phase: "after" }, owned);
    },
    // lifesaved_monster(): 1 when a listener saved the monster
    ext_monster_lifesave: (a) => +(!!host.game && run("monster_lifesave", monsterViewAt(a)) === true),
    ext_monster_killed: (a, byHero) => {
      if (host.game) run("monster_killed", { ...monsterViewAt(a), how: byHero ? "hero" : "other" });
    },
    // dochat(): 1 when a listener handled the #chat
    ext_chat: (a) => +(!!host.game && run("chat", monsterViewAt(a)) === true),
    ext_pickup: (o, count) => {
      if (host.game) run("pickup", { ...objectViewAt(o), quantity: Number(count) });
    },
    ext_pick_lock: (tool, box, x, y) => {
      if (!host.game) return 1;
      const payload = { tool: tool ? objectViewAt(tool) : null, target: box ? "box" : "door", x, y };
      if (box) payload.object = objectViewAt(box);
      return +(run("pick_lock", payload) !== false);
    },
    // -1: NetHack's own handling; else the command's result
    ext_object_used: (o, howPtr) => {
      if (!host.game) return -1;
      const obj = object(o);
      const how = cText(howPtr);
      const t = types().objectAt(obj.otyp);
      if (OWN_ONLY.includes(how) && !t) return -1;
      if (how === "invoke" && !t.invokable) return -1;
      const owned = t ? (mod) => t.owners.includes(mod) : undefined;
      const answer = run("object_used", { ...objectView(obj, types()), how }, owned);
      if (how === "loot" || how === "broken") return -1;
      if (answer === "used_up") useup(obj);
      if (answer === true || answer === "used_up") return ECMD_TIME;
      if (how === "invoke") return message("Nothing happens."), ECMD_TIME;
      if (how === "read") return message("You have a strange feeling for a moment, then it passes."), ECMD_TIME;
      if (how !== "apply" || !t) return -1;
      if (!t.isBox) return message("Sorry, I don't know how to use that."), ECMD_OK;
      // use_container(&obj, held = TRUE, FALSE) for an unhandled module box
      return onStack(() => use_container(stack_var(ptr_to(struct_obj), obj), 1, 0));
    },

    // ---- 2d. rules for module types (API.md "export const content"; no hook runs)
    ext_fixed: (otyp) => textOr0(objType(otyp)?.fixed),
    ext_holds_nothing: (otyp) => +(objType(otyp)?.holds === false),
    ext_invokable: (otyp) => +!!objType(otyp)?.invokable,
    ext_killer: (a) => textOr0(host.game?.types.monsterAt(monster(a).mnum)?.killer),
    ext_floats: (x, y) => +host.floatsAt(x, y),
    // #overview: a module level is solved when its completionState is true
    ext_level_solved: (dnum, dlevel, native) => {
      if (!branchLevelId(host, { dnum, dlevel })) return native;
      return +(host.levelState("completionState", { dnum, dlevel }) === true);
    },
    ext_artifact_box: (a) => +(host.game && object(a).oartifact > NROFARTIFACTS),
    // the replaced branch in game text: displayName with a leading "The " lowered, or dropped
    // before a noun ("The Foo walls")
    ext_branch_name: () => branchName("the "),
    ext_branch_noun: () => branchName(""),
    // oname(): the object became an artifact; one declared identified is, but its curse status
    ext_artifact_made: (a) => {
      const obj = object(a);
      if (!identified(obj)) return;
      const bknown = obj.bknown;
      fully_identify_obj(obj);
      obj.bknown = bknown;
    },
    // obj_is_pname(): an identified module artifact reads by its name when all but its curse
    // status (and a box's lock) is known
    ext_artifact_known: (a) => {
      const obj = object(a);
      if (!identified(obj)) return 0;
      const { bknown, lknown } = obj;
      obj.bknown = obj.lknown = 1;
      const unknown = not_fully_identified(obj);
      [obj.bknown, obj.lknown] = [bknown, lknown];
      return +!unknown;
    },
    // can_make_bones(): a level holding a module type leaves none
    ext_level_has_types: () => {
      if (!host.game) return 0;
      for (let m = fmon(); m; m = m.nmon) if (m.mnum >= NUMMONS || moduleObjects(m.minvent)) return 1;
      return +(moduleObjects(fobj()) || moduleObjects(svl.level.buriedobjlist) || moduleObjects(gi.invent));
    },
    // waterbody_name(): the first waterNames entry whose area holds (x, y)
    ext_water_name: (x, y) => {
      const id = branchLevelId(host);
      const names = id && host.game.branch.level(id).waterNames;
      return textOr0(names?.find(({ area: a }) => !a || (x >= a[0] && x <= a[2] && y >= a[1] && y <= a[3]))?.name);
    },

    // ---- 2e. door_message: the C sites mark where a door command is at work (the square
    // and what does it: open, close, lock, kick, dig, magic or monster); vpline() then passes
    // every message line to ext_message()
    ext_door_site: (x, y, command) => {
      host.world.door = { x, y, command: cText(command) };
    },
    // the square of a struct rm of levl[][] (NULL: a box, no door site)
    ext_door_rm: (rm, command) => {
      if (!rm) return void (host.world.door = null);
      const i = (rm - levl()[0][0]._a) / levl()[0][0].constructor.size;
      host.world.door = { x: Math.floor(i / ROWNO), y: i % ROWNO, command: cText(command) };
    },
    // the line itself (unchanged), or a listener's rewording of a door line at the marked site
    ext_message: (line) => {
      const site = host.world.door;
      if (!site || replying || !host.game?.hooks.has("door_message")) return line;
      const message = cText(line);
      const action = DOOR_LINES.find(([, re]) => re.test(message))?.[0];
      if (!action) return line;
      replying = true;
      try {
        return textOr0(run("door_message", { x: site.x, y: site.y, level: branchLevelId(host), action, command: site.command, message })) || line;
      } finally {
        replying = false;
      }
    },

    // ---- 2f. stash (end.c): see stashes() below
    ext_stash_fetch: () => fetchStashes(host),
    // the i-th stash, none after the last (end.c loops while there is one)
    ext_stash: (i) => stashes(host)[i],
    ext_stash_identify: () => stashes(host).forEach((box) => alone(box, () => identify(box))),
    // container_contents() of each stash on its own (not its siblings)
    ext_stash_contents: () => stashes(host).forEach((box) => alone(box, () => container_contents(box, 1, 1, 0))),
  };
}

// does the chain from o (or any container in it) hold a module object type?
function moduleObjects(o) {
  for (; o; o = o.nobj) if (o.otyp >= NUM_OBJECTS || moduleObjects(o.cobj)) return true;
  return false;
}

// ---- 2e. DOOR_LINES -------------------------------------------------------------------------
// NetHack's door lines (lock.c, dokick.c, dig.c, zap.c, monmove.c, trap.c's b_trapped), whole:
// each door_message action and the lines that report it.  A line printed at a marked door
// site that matches one, word for word, is dispatched with that action.
const HEAR = "You (?:barely |dream that you )?hear", SEE = "You (?:dream that you )?(?:see|sense)";
const FEEL = "You (?:dream that you )?feel", LOCK = "(?:(?:un)?locking the door|picking the lock)";
export const DOOR_LINES = Object.entries({
  trapped: "KABOOM!!  The door was booby-trapped!",
  exploded: `KABOOM!!  You see a door explode\\.|${HEAR} a (?:distant|nearby) explosion\\.`,
  is_doorway: "This doorway has no door\\.",
  no_door: "You (?:see|feel) no door there\\.",
  is_open: "You cannot lock an open door\\.|This door is already open\\.",
  is_closed: "This door is already closed\\.",
  is_locked: "This door is locked\\.",
  is_broken: "This door is broken\\.",
  too_small: "You're too small to (?:pull the door open|push the door closed)\\.",
  card_refused: "You can't lock a door with a credit card\\.",
  disarmed: "You succeed in disarming the trap\\.  The door is still (?:un)?locked\\.",
  gave_up: `You give up your attempt at ${LOCK}\\.`,
  stopped: `You stop ${LOCK}\\.`,
  picked: "You succeed in picking the lock\\.",
  unlocked: `You succeed in unlocking the door\\.|The door unlocks!|.+ unlocks and opens a door\\.|(?:${SEE}|${HEAR}) a door unlock and open\\.`,
  locked: "You succeed in locking the door\\.|The door (?:swings shut, and )?locks!|The broken door reassembles and locks!|A cloud of dust springs up and assembles itself into a door!",
  dissipated: "A cloud of dust springs up in the doorway, but quickly dissipates\\.",
  revealed: "A door appears in the wall!|Crash!  (?:You kick open|Your kick uncovers) a secret door!|(?:Your|The|Probing) .*reveals a secret door\\.",
  opened: `The door opens\\.|.+ opens a door\\.|(?:${SEE}|${HEAR}) a door open\\.`,
  closed: "The door closes\\.",
  resisted: "The door resists!|(?:Thwack|Whammm)!!",
  kicked: "You kick the door\\.",
  shattered: `As you kick the door, it shatters to pieces!|The door freezes and shatters!|${HEAR} a deep cracking sound\\.`,
  crashed_open: `As you kick the door, it crashes open!|The door crashes open!|.+ smashes down a door\\.|(?:${SEE}|${HEAR}) a door crash open\\.|${HEAR} a crashing sound\\.|${FEEL} a burst of cool air\\.`,
  broken: "You break through (?:a secret door!|the door with your .+\\.)",
  razed: "The door is razed!",
  burned: `The door is consumed in flames!|You (?:dream that you )?smell smoke\\.`,
  disintegrated: `The door disintegrates!|${HEAR} crashing wood\\.`,
  splintered: `The door splinters!|${HEAR} crackling\\.`,
  absorbed: `The door absorbs (?:your|the) .+!|The door remains intact\\.|${FEEL} vibrations\\.`,
  oozed: ".+ (?:oozes|flows) under the door\\.",
}).map(([action, lines]) => [action, new RegExp(`^(?:${lines})$`)]);

// ---- 2f. STASH ------------------------------------------------------------------------------
// A level's stashState (API.md): one uncarried container the end of the game counts as the
// hero's own: identified with the pack, its contents disclosed after the possessions, its
// gold, gems and artifacts scored (end.c patch: ext_stash(i) is the i-th stash, NULL after
// the last).  A stash on a level the hero is not on is taken out of that level's file before
// the files are cleared (fetchStashes()).

// each stash level of the replaced branch: its d_level and the oid its state names
function stashLevels(host) {
  const branch = host.game?.branch;
  return (branch?.levels ?? []).map((level, i) => ({ dnum: sokoban_dnum(), dlevel: branch.levels.length - i,
    oid: level.stashState && host.states.get(branch.module.id, level.stashState) }))
    .filter(({ oid }) => Number.isSafeInteger(oid) && oid >= 1);
}
const isStash = (o, oid) => o.o_id === oid && Is_container(o) && [OBJ_FLOOR, OBJ_BURIED, OBJ_MIGRATING].includes(o.where);
const onLevel = (l) => u.uz.dnum === l.dnum && u.uz.dlevel === l.dlevel;

/** The stash containers of the replaced branch's levels that can be found. */
function stashes(host) {
  const out = [...(host.fetchedStashes ?? [])];
  for (const level of stashLevels(host)) {
    for (const first of onLevel(level) ? [fobj(), svl.level.buriedobjlist, gm.migrating_objs] : [gm.migrating_objs]) {
      for (let o = first; o; o = o.nobj) if (isStash(o, level.oid)) out.push(o);
    }
  }
  return out;
}

// really_done(), before clearlocks(): each stash on a saved level is taken out of it, the level
// loaded and written back as goto_level() does (restoring REST_LEVELS: no catch-up, no draw);
// not for a hero held or riding, whose monster the current level's reload would replace
function fetchStashes(host) {
  const away = stashLevels(host).filter((l) => !onLevel(l) && svl.level_info[ledger_no(l)].flags & LFILE_EXISTS);
  if (!away.length || u.ustuck || u.usteed) return;
  const [dnum, dlevel] = [u.uz.dnum, u.uz.dlevel];
  const restoring = program_state.restoring;
  program_state.restoring = REST_LEVELS;
  host.fetchedStashes = [];
  onStack(() => {
    const why = stack_array(char, 256);
    const write = (l) => { const f = create_levelfile(l, why); f.mode = WRITING | FREEING; savelev(f, l); close_nhfile(f); };
    const read = (l) => { const f = open_levelfile(l, why); getlev(f, svh.hackpid, l); close_nhfile(f); };
    try {
      write(ledger_no(u.uz));
      for (const d of away) {
        [u.uz.dnum, u.uz.dlevel] = [d.dnum, d.dlevel];
        read(ledger_no(u.uz));
        const box = stashes(host).find((o) => o.o_id === d.oid && o.where !== OBJ_MIGRATING);
        if (box) obj_extract_self(box), host.fetchedStashes.push(box);
        write(ledger_no(u.uz));
      }
      [u.uz.dnum, u.uz.dlevel] = [dnum, dlevel];
      read(ledger_no(u.uz));
    } finally {
      program_state.restoring = restoring;
    }
  });
}

// f() with box cut from its chain (box.nobj null), so it sees the box alone
function alone(box, f) {
  const next = box.nobj;
  box.nobj = null;
  try {
    f();
  } finally {
    box.nobj = next;
  }
}

// the chain from o and every container in it identified, as the end of the game does the pack
function identify(o) {
  for (; o; o = o.nobj) {
    discover_object(o.otyp, 1, 1, 0);
    o.known = o.bknown = o.dknown = o.rknown = 1;
    set_cknown_lknown(o);
    identify(o.cobj);
  }
}
