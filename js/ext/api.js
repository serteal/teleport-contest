// ext/api.js - the `api` object a module's install(api) receives (API.md sections 1, 4, 5)
// and all 64 of its operations, by area; and what the host adds to the game world for them
// (map descriptions, reflection overlays, a pending api.transfer) and how that is drawn.
// Each operation is NetHack's own code doing the work; the host only checks the arguments,
// finds the object or monster and reports the result as a view.  The file list of the host
// is in loader.js.
//
// Sections:
//   1. MAKEAPI    makeApi(): the frozen api of one module; host.trace
//   2. FINDING    monsterById, floorObject, locate, extractNested, holds
//   3. CORE       rn2, displayRn2, moves, hero, monsters, monsterAt, objects_at, pline, yn, passage
//   4. OBJECTS    createObject, setLock, markPrize, consume, moveObject, sendObject
//   5. MONSTERS   api.monster.*: current, name, create, remove, inventory, stow, take, anger,
//                 flee, transfer
//   6. MOVEMENT   step, shove, hurtle, teleport, transfer; transferLanding(), teleportLanding()
//   7. WORLD      World (host.world): map descriptions per level, reflection overlays, the
//                 pending transfer, and per-command / per-operation scratch fields
//   8. DRAWING    reflectionGlyph(), flushReflections(), mapGlyphinfo()
//   9. DES        LevelLua (api.des.X calls Lua des.X), desApi(): api.des.*, api.selection.area
//  10. MAP OPS    mapOps(): api.map.getmap, canSee, isLit, reveal, setDescription,
//                 setStructure, setTerrain, reflect, unreflect, permuteRectangles
//  11. PERMUTE    permuteRectangles(): checks, splits, the slide animation, the move
//
// Facts at a glance.  Each operation -> the engine function that does the work:
// - state.get / state.set -> loader.js ModuleStates (JSON text per key; deep copies).
// - on -> loader.js Hooks.register (unknown event or a non-function refused).
// - rn2 -> rn2() on the core RNG; displayRn2 -> rn2_on_display_rng(): a module's draws are
//   the game's, logged, saved and rewound with it.  The host's own code draws from no RNG
//   but these two and the display RNG of drawing (section 8); any other draw is made by the
//   NetHack function an operation calls (makemon, des.*, ...).
// - moves -> svm.moves.  hero -> u, ACURR, gi.invent (each item an ObjectView with `lit`),
//   zone (endgame, sanctum, wizard_tower, sokoban outside a replaced branch, else null),
//   `carries` when an oid is given (at any depth of the pack).
// - monsters -> fmon, the live monsters canspotmon() shows; monsterAt -> m_at.
// - objects_at -> the square's pile, oldest first: the reverse of level.objects' order, or,
//   with a boulder there, of the floor chain's (place_object keeps a boulder on top).
// - pline -> pline("%s"); yn -> yn_function(q, "yn", 'n'); passage -> an NHW_MENU text
//   window, one trailing newline dropped, lines broken at the last space before 76 columns
//   (printable ASCII and newlines, at most 65536 bytes, else a TypeError).
// - createObject(spec, x, y) -> mksobj(otyp, FALSE, FALSE) (no random init), then quantity,
//   spe, BUC (bless/curse/uncurse) and weight; an artifact -> oname(ONAME_LEVEL_DEF |
//   ONAME_KNOW_ARTI) and discover_artifact, null when it exists (unless consumed by
//   api.consume); placed with place_object at (x, y), or given to the hero with
//   hold_another_object ("Oops!  <The obj> slips out of your grasp!" when it falls).
//   `id` is a module type id, or a native object's name or printed name.
// - setLock(oid, lock, known) -> olocked/obroken of one of the module's own box types (in
//   the pack, on the floor, buried or held by a monster); lock is locked, unlocked or broken.
// - markPrize(oid) -> svc.context.achieveo.soko_prize_oid/otyp, only by the replacing
//   branch's module, only once and not after the Sokoban prize achievement; nomerge set.
// - consume(oid) -> useup (pack), useupf (floor), or one taken out of its container (with
//   the containers' weights following); not a worn top-level pack item; a consumed module
//   artifact may be made again.
// - moveObject(oid, x, y) -> obj_extract_self + place_object of a floor object (not a
//   boulder, the ball or the chain) onto an ACCESSIBLE square.
// - sendObject(oid, level) -> add_to_migration with MIGR_RANDOM | MIGR_NOBREAK, as a trap
//   door ships an object; not carried; not to the current level.
// - monster.* act only on a live monster of the calling module's own types on the current
//   level (false / null / [] otherwise).  create -> goodpos (a zeroed probe of the type:
//   GP_AVOID_MONPOS) then makemon(NO_MINVENT | MM_NOMSG [| MM_ANGRY]); peaceful -> mpeaceful
//   + set_malign; tame -> tamedog (mongone when it fails); inventory -> mksobj + mpickobj.
//   name -> christen_monst; remove -> relobj (drop) + mongone; stow -> add_to_container (not
//   a worn item, a bag of tricks or a box that holds nothing); take -> freeinv /
//   obj_extract_self + mpickobj; anger -> mpeaceful 0 + set_malign; flee -> monflee(turns
//   1..127); transfer -> migrate_to_level(MIGR_EXACT_XY), or a migrating one's destination
//   rewritten.
// - step(mid, x, y) -> place_monster on the neighbouring goodpos square nearest (x, y) (no
//   diagonal through a doorway); shove -> rloc_to onto a goodpos square; both refuse a long
//   worm, a trapped monster, the steed and the monster holding the hero.
// - hurtle(dx, dy, distance) -> hurtle(dx, dy, distance, FALSE).
// - teleport(x, y) -> teleds(TELEDS_NO_FLAGS) onto an ACCESSIBLE (or floating-support)
//   square with no monster; teleport() -> place_lregion over the level's up-arrival region
//   (LR_UPTELE), landing through put_lregion_here's ext_teleport_landing.
// - transfer(place, message, at) -> schedule_goto(UTOTYPE_NONE, message); the landing square
//   `at` is taken by deferred_goto's ext_transfer_landing (enexto when it is taken); one
//   pending transfer at a time.
//
// Map facts (sections 7-11; squares are absolute: x 1..79, y 0..20, keyed "x,y"; levels by
// ledger number; a square off the map is a TypeError "<op>: (x, y) is off the map"):
// - World: descriptions, overlays and transfer are saved and restored with every snapshot
//   (host.js save() / restore()); building, handled and door are cleared on restore;
//   painting and teleporting last only inside one operation.
// - Drawing: map_glyphinfo() (display.c patch, ext_map_glyphinfo) asks the host last: a
//   reflection overlay shows its source's glyph; a description's glyph ("S_<sym>" or one
//   character) and color show on the square's own background (or dark room floor); a module
//   monster type's color is used when it has one.  flush_screen() calls
//   ext_flush_reflections: each overlay redrawn from its source.  The glyphs of
//   hallucination and of reflections use the display RNG (rn2_on_display_rng), never the
//   core RNG.
// - api.des.X(...) runs Lua's des.X(...) with the arguments made Lua values, on the level's
//   Lua state, only inside build(api) (else "api.des.<op>: this host runs it only inside
//   build(api)"), except api.des.trap, which outside a build makes a named trap at absolute
//   (x, y) (maketrap) with no random draw.  A module type id is given to des.object /
//   des.monster as its name; a `contents` / `inventory` function is a JS callback;
//   des.object returns an ObjectView, des.monster a MonsterView (or null).
//   api.des.map_description is the host's own (Lua has none): coordinates relative to the
//   map, a square described twice is refused.  A Lua error is "api.des.<op>: <message>".
// - api.selection.area(...) is Lua selection.area(...); its result is kept as a Lua global
//   "__ext_selection_<n>" and passed back by name.
// - api.map.getmap: typ, typ_name (levltyp_to_name), mapchr (nhlua.c's char2typ letters),
//   glyph, flags by terrain.  canSee recalculates vision first when it is due.  isLit: lit,
//   or TEMP_LIT in the vision array.
// - api.map.reveal: premap_detect() of the rectangle (not undiggable/unpasswall stone),
//   boulders and traps shown; squares in sight redrawn.
// - api.map.setDescription(x, y, text, color, glyph): text null clears; true when anything
//   changed.
// - api.map.setStructure: only on stone, walls, secret doors, doors, iron bars, room,
//   corridor, pool or moat; false on water with the hero, a monster, floating support or
//   objects there; false when nothing would change; any kind but "open door" refuses a square
//   with the hero, a monster (not hiding as furniture) or objects.  Vision recalculated.
// - api.map.setTerrain: floor, pool or moat over stone, room, corridor, pool, moat or walls;
//   water flows (liquid_flow); the hero or a monster there meets the new terrain
//   (pooleffects / minliquid).
// - api.map.reflect(sx, sy, tx, ty): a display-only overlay showing what (sx, sy) holds
//   (hero, monster, top object); true when it shows something now.  unreflect removes it.
// - api.map.permuteRectangles(rects, order, options): equal, non-overlapping rectangles
//   change places at once (0 turns, 0 RNG): { ok: false, reason } when the move would split
//   a room, a long worm, a trap and its destination or launch points, two joined pits, an
//   arrival region or a drawbridge and its span; else an animation (one nh_delay_output()
//   per frame, frames from animationStep or animationWeights, rounding half up), then the
//   terrain, objects, monsters, the hero, engravings, exclusion zones, ice-melt timers,
//   traps, stairs, rooms, doors and map descriptions move; walls, vision and the screen are
//   redone (fix_wall_spines, set_wall_state, vision_reset, docrt).


import { _, js_string } from "../rt/strings.js";
import { chars, uchars, memcpy, stack_alloc, libc_function, u32 } from "../rt/heap.js";
import { stack_struct } from "../rt/locals.js";
import { struct_assign, addr_of, ptr_add, view, view_of } from "../rt/struct.js";
import { cg, gi, gm, gu, gv, svc, svd, svl, svm, svu, flags, u, gd, gf, gs, gt, gx, gy, sve, svn, svr, xdir, ydir } from "../src/decl.js";
import { rn2, rn2_on_display_rng } from "../src/rnd.js";
import { Blind, Hallucination } from "../src/youprop.h.macros.js";
import { ACURR } from "../src/attrib.h.macros.js";
import { A_DEX, A_CHA } from "../src/attrib.h.js";
import { In_endgame, Is_sanctum, In_sokoban, Is_rogue_level } from "../src/dungeon.h.macros.js";
import { In_W_tower, ledger_no, u_on_newpos } from "../src/dungeon.js";
import { canspotmon, cmap_to_glyph, glyph_is_monster, hero_glyph, mon_to_glyph, obj_to_glyph } from "../src/display.h.macros.js";
import { DEADMONSTER } from "../src/monst.h.macros.js";
import { ACCESSIBLE, IS_DOOR, fmon, fobj, levl, m_at, remove_monster, trap_to_defsym } from "../src/rm.h.macros.js";
import { NHW_MENU, struct_glyphinfo } from "../src/wintype.h.js";
import { create_nhwindow, destroy_nhwindow, display_nhwindow, putstr, nh_delay_output } from "../src/winprocs.h.macros.js";
import { BOULDER, BAG_OF_TRICKS, NUM_OBJECTS } from "../src/objects.h.js";
import { mksobj, place_object, obj_extract_self, weight, bless, curse, uncurse, add_to_migration, add_to_container } from "../src/mkobj.js";
import { freeinv, hold_another_object, update_inventory, useup, useupf, sobj_at } from "../src/invent.js";
import { obfree } from "../src/shk.js";
import { christen_monst, oname } from "../src/do_name.js";
import { discover_artifact, ext_artiexist } from "../src/artifact.js";
import {
  newsym, back_to_glyph, docrt, flush_screen, glyph_at, map_background, map_glyphinfo, map_invisible, map_object,
  map_trap, set_wall_state, show_glyph,
} from "../src/display.js";
import { The, aobjnam } from "../src/objnam.js";
import { OBJ_FLOOR, OBJ_INVENT, OBJ_CONTAINED, struct_obj } from "../src/obj.h.js";
import { Is_container } from "../src/obj.h.macros.js";
import {
  ONAME_LEVEL_DEF, ONAME_KNOW_ARTI, NO_MINVENT, MM_NOMSG, MM_ANGRY, GP_AVOID_MONPOS, TELEDS_NO_FLAGS, SYM_OFF_P,
} from "../src/hack.h.js";
import { ACH_SOKO_PRIZE, N_ACH, UTOTYPE_NONE } from "../src/you.h.js";
import { W_ARMOR, W_ACCESSORY } from "../src/prop.h.js";
import { LR_UPTELE, MIGR_RANDOM, MIGR_NOBREAK, MIGR_EXACT_XY, struct_d_level, struct_exclusion_zone } from "../src/dungeon.h.js";
import { makemon, set_malign } from "../src/makemon.js";
import { tamedog, migrate_to_level } from "../src/dog.js";
import { mongone, minliquid } from "../src/mon.js";
import { relobj, mpickobj } from "../src/steal.js";
import { monflee } from "../src/monmove.js";
import { goodpos, rloc_to, teleds, enexto } from "../src/teleport.js";
import { mons } from "../src/monst.js";
import { struct_monst, M_AP_FURNITURE, M_AP_OBJECT } from "../src/monst.h.js";
import { struct_nhcoord } from "../src/coord.h.js";
import { place_lregion, fix_wall_spines, set_levltyp } from "../src/mkmaze.js";
import { place_monster } from "../src/steed.js";
import { hurtle } from "../src/dothrow.js";
import { schedule_goto } from "../src/do.js";
import { vision_recalc, vision_reset, recalc_block_point } from "../src/vision.js";
import { impossible } from "../src/pline.js";
import { isok, levltyp_to_name } from "../src/cmd.js";
import { fn_index } from "../rt/fnptr.js";
import { free } from "../rt/libc.js";
import { alloc } from "../src/alloc.js";
import * as rm from "../src/rm.h.js";
import * as defsym from "../src/defsym.h.js";
import { AM_SHRINE } from "../src/align.h.js";
import { CLR_MAX } from "../src/color.h.js";
import { stairway_at } from "../src/stairs.js";
import { maketrap, t_at } from "../src/trap.js";
import { TRAPNUM, ROLLING_BOULDER_TRAP } from "../src/trap.h.js";
import { is_pit } from "../src/trap.h.macros.js";
import { cansee } from "../src/vision.h.macros.js";
import { TEMP_LIT } from "../src/vision.h.js";
import { liquid_flow } from "../src/dig.js";
import { pooleffects } from "../src/hack.js";
import { defsyms } from "../src/drawing.js";
import { engr_at } from "../src/engrave.js";
import { MELT_ICE_AWAY } from "../src/timeout.h.js";
import { COLNO, ROWNO } from "../src/global.h.js";
import { NUMMONS } from "../src/monsters.h.js";
import { onMap, square, DES_OPERATIONS, fields, int, isObject, listOf, matches, text } from "./loader.js";
import {
  askYn, branchLevelId, levelOf, message, monsterView, objectView, onStack, printedName, typeName, withCString,
  colorOf,
} from "./content.js";

// ---- 1. MAKEAPI -----------------------------------------------------------------------------

/** The api of `module` (one per enabled module, made when it is installed): loader.js SURFACE. */
export function makeApi(host, module) {
  const { des, selection } = desApi(host);
  // the views of this game's types
  const views = {
    object: (o, extra) => objectView(o, host.game.types, extra),
    monster: (m) => monsterView(m, host.game.types),
  };
  const api = {
    state: {
      get: (key) => host.states.get(module.id, key),
      set: (key, value) => host.states.set(module.id, key, value),
    },
    on: (event, fn) => host.game.hooks.register(module, event, fn),
    des,
    selection,
    ...coreOps(host, views),
    ...objectOps(host, module, views),
    ...movementOps(host),
    map: mapOps(host),
    monster: monsterOps(host, module, views),
  };
  return Object.freeze(traced(host, "", api));
}

// every operation reports its name ("map.reveal") and its arguments to host.trace first, when the
// embedder sets one
function traced(host, area, ops) {
  const out = {};
  for (const [name, op] of Object.entries(ops)) {
    const full = area ? `${area}.${name}` : name;
    out[name] = typeof op === "function"
      ? (...args) => (host.trace?.(full, args), op(...args))
      : Object.freeze(traced(host, full, op));
  }
  return out;
}

// ---- 2. FINDING -----------------------------------------------------------------------------
// A monster or an object by its semantic id (m_id, o_id) on the current level.

/** The live monster `mid` on the current level, or null. */
export function monsterById(mid) {
  for (let m = fmon(); m; m = m.nmon) if (m.m_id === mid && !DEADMONSTER(m)) return m;
  return null;
}

/** The floor object `oid` of the current level, or null. */
function floorObject(oid) {
  for (let o = fobj(); o; o = o.nobj) if (o.o_id === oid) return o;
  return null;
}

// object `oid` in the chain from `first` or inside its containers (depth first): { obj, top }
// (top: the object of `first`'s own chain that is obj or holds it)
function search(first, oid) {
  const deep = (o) => {
    for (; o; o = o.nobj) {
      if (o.o_id === oid) return o;
      const inner = deep(o.cobj);
      if (inner) return inner;
    }
    return null;
  };
  for (let top = first; top; top = top.nobj) {
    const obj = top.o_id === oid ? top : deep(top.cobj);
    if (obj) return { obj, top };
  }
  return null;
}

/**
 * Object `oid` in the hero's pack or on this level's floor, at any depth in their containers,
 * then (when asked) buried or held by a monster: { obj, top, carried, buried?, monster? } or null.
 */
export function locate(oid, { buried = false, monsters = false } = {}) {
  const inPack = search(gi.invent, oid);
  if (inPack) return { ...inPack, carried: true };
  const onFloor = search(fobj(), oid);
  if (onFloor) return { ...onFloor, carried: false };
  const under = buried ? search(svl.level.buriedobjlist, oid) : null;
  if (under) return { ...under, carried: false, buried: true };
  if (monsters) for (let m = fmon(); m; m = m.nmon) {
    const held = search(m.minvent, oid);
    if (held) return { ...held, carried: false, monster: m };
  }
  return null;
}

/** Take obj out of the container it is in, the weights of the containers around it following. */
function extractNested(obj, extract) {
  const around = [];
  for (let c = obj.v.v_ocontainer; obj.where === OBJ_CONTAINED && c; c = c.where === OBJ_CONTAINED ? c.v.v_ocontainer : null) around.push(c);
  extract(obj);
  for (const c of around) c.owt = weight(c);
}

/** Is obj the object `oid`, or does it hold it at any depth? */
function holds(obj, oid) {
  for (let o = obj; o; o = o.nobj) if (o.o_id === oid || holds(o.cobj, oid)) return true;
  return false;
}

// f(lev), lev a struct d_level on the C stack naming level `to` ({ dnum, dlevel })
function atLevel(to, f) {
  return onStack(() => {
    const lev = stack_struct(struct_d_level);
    lev.dnum = to.dnum;
    lev.dlevel = to.dlevel;
    return f(lev);
  });
}

const here = (to) => to.dnum === u.uz.dnum && to.dlevel === u.uz.dlevel;

// ---- 3. CORE --------------------------------------------------------------------------------

/** The lines api.passage shows: one trailing newline dropped, then each line broken at 76. */
function passageLines(text) {
  if (typeof text !== "string" || text.length > 65536 || !/^[ -~\n]*$/.test(text)) throw new TypeError("api.passage: text must be printable ASCII and newlines, at most 65536 bytes");
  const out = [];
  for (let line of text.replace(/\n$/, "").split("\n")) {
    while (line.length > 76) {
      const at = line.lastIndexOf(" ", 76);
      out.push(line.slice(0, at < 0 ? 76 : at));
      line = line.slice(at < 0 ? 76 : at + 1);
    }
    out.push(line);
  }
  return out;
}

function coreOps(host, views) {
  return {
    rn2: (n) => rn2(n),
    displayRn2: (n) => rn2_on_display_rng(n),
    moves: () => Number(svm.moves),
    hero(oid) {
      const inventory = [];
      for (let o = gi.invent; o; o = o.nobj) inventory.push(views.object(o, { lit: !!o.lamplit }));
      const zone = In_endgame(u.uz) ? "endgame" : Is_sanctum(u.uz) ? "sanctum" : In_W_tower(u.ux, u.uy, u.uz) ? "wizard_tower"
        : In_sokoban(u.uz) && !branchLevelId(host) ? "sokoban" : null;
      const view = {
        x: u.ux,
        y: u.uy,
        blind: !!Blind(),
        hallucinating: !!Hallucination(),
        dex: ACURR(A_DEX),
        cha: ACURR(A_CHA),
        female: !!flags.female,
        role: js_string(gu.urole.name.m),
        inventory,
        amulet: !!u.uhave.amulet,
        dungeon: js_string(svd.dungeons[u.uz.dnum].dname),
        level: branchLevelId(host),
        place: `dungeon:${u.uz.dnum}:${u.uz.dlevel}`,
        zone,
      };
      if (oid !== undefined && oid !== null) view.carries = Number.isSafeInteger(oid) && holds(gi.invent, oid);
      return view;
    },
    monsters() {
      const out = [];
      for (let m = fmon(); m; m = m.nmon) if (!DEADMONSTER(m) && canspotmon(m)) out.push(views.monster(m));
      return out;
    },
    monsterAt(x, y) {
      if (!onMap(x, y)) return null;
      const m = m_at(x, y);
      return m && !DEADMONSTER(m) ? views.monster(m) : null;
    },
    objects_at(x, y) {
      if (!onMap(x, y)) return [];
      let pile = [];
      for (let o = svl.level.objects[x][y]; o; o = o.v.v_nexthere) pile.push(o);
      // the square's pile is newest first but for a boulder, kept on top (place_object): with
      // one in it, the floor chain's order (fobj) is taken
      if (pile.some((o) => o.otyp === BOULDER)) {
        pile = [];
        for (let o = fobj(); o; o = o.nobj) if (o.ox === x && o.oy === y) pile.push(o);
      }
      return pile.reverse().map((o) => views.object(o));
    },
    pline: (text) => message(String(text)),
    yn: (question) => askYn(String(question)),
    passage(text) {
      const lines = passageLines(text);
      const win = create_nhwindow()(NHW_MENU);
      for (const line of lines) withCString(line, (s) => putstr()(win, 0, s));
      display_nhwindow()(win, 0);
      destroy_nhwindow()(win);
    },
  };
}

// ---- 4. OBJECTS -----------------------------------------------------------------------------

const ORIGINS = ["gift", "wish", "named", "viadip", "lvldef", "bones", "rndm"];
const WORN = W_ARMOR | W_ACCESSORY; // worn; a wielded or quivered object is unwielded by useup
const LOCKS = { locked: [1, 0], unlocked: [0, 0], broken: [0, 1] }; // [olocked, obroken]

/** The otyp `id` names: a module type id, or a native object's name. */
function otypOf(host, id) {
  const t = host.game.types.byId.get(id);
  if (t?.kind === "objects") return t.index;
  for (let i = 1; i < NUM_OBJECTS; i++) if (typeName(i) === id || printedName(i) === id) return i;
  throw new TypeError(`no object type ${JSON.stringify(id)}`);
}

/** quantity, spe and BUC of a spec put on a new object (0 RNG), its weight recomputed. */
function shape(obj, { quantity, spe, buc }) {
  if (quantity !== undefined) obj.quan = quantity;
  if (spe !== undefined) obj.spe = spe;
  if (buc === "blessed") bless(obj);
  else if (buc === "cursed") curse(obj);
  else if (buc === "uncursed") uncurse(obj);
  obj.owt = weight(obj);
  return obj;
}

// an artifact made, then used up by api.consume, is kept: it exists, with no origin
const kept = (info) => info.exists && ORIGINS.every((k) => !info[k]);

function objectOps(host, module, views) {
  const types = () => host.game.types;
  return {
    createObject(spec = {}, x, y) {
      const art = spec.artifact !== undefined ? types().byId.get(spec.artifact) : null;
      if (spec.artifact !== undefined && art?.kind !== "artifacts") throw new TypeError(`api.createObject: no artifact ${spec.artifact}`);
      let obj = shape(mksobj(art ? art.object.index : otypOf(host, spec.id), 0, 0), spec);
      if (art) {
        const info = ext_artiexist(art.index);
        if (info.exists && !kept(info)) {
          obfree(obj, null);
          return null;
        }
        info.exists = 0;
        obj = withCString(art.spec.name, (s) => oname(obj, s, ONAME_LEVEL_DEF | ONAME_KNOW_ARTI));
        obj.dknown = obj.known = obj.rknown = 1;
        discover_artifact(art.index);
        obj.owt = weight(obj);
      }
      if (x !== undefined) {
        place_object(obj, x, y);
        newsym(x, y);
        return views.object(obj);
      }
      const held = hold_another_object(obj, _("Oops!  %s out of your grasp!"), The(aobjnam(obj, _("slip"))), null);
      return held && held.where === OBJ_INVENT ? views.object(held) : null;
    },
    setLock(oid, lock, known) {
      if (!LOCKS[lock]) throw new TypeError("api.setLock: lock is locked, unlocked or broken");
      if (known !== undefined && known !== null && typeof known !== "boolean") throw new TypeError("api.setLock: known is true, false or null");
      const obj = locate(oid, { buried: true, monsters: true })?.obj;
      const t = obj && types().objectAt(obj.otyp);
      if (!t?.isBox || !t.owners.includes(module)) return false;
      [obj.olocked, obj.obroken] = LOCKS[lock];
      if (known !== undefined && known !== null) obj.lknown = +known;
      if (obj.where === OBJ_INVENT) update_inventory();
      else if (obj.where === OBJ_FLOOR) newsym(obj.ox, obj.oy);
      return true;
    },
    markPrize(oid) {
      const found = locate(oid, { buried: true, monsters: true });
      const ctx = svc.context.achieveo;
      const achieved = [...Array(N_ACH).keys()].some((i) => chars[u.uachieved + i] === ACH_SOKO_PRIZE); // (u.uachieved: the address of its char array)
      if (!found || host.game.branch?.module !== module || ctx.soko_prize_oid || achieved) return false;
      ctx.soko_prize_oid = oid;
      ctx.soko_prize_otyp = found.obj.otyp;
      found.obj.nomerge = 1;
      return true;
    },
    consume(oid) {
      const found = locate(oid);
      if (!found) return false;
      const { obj } = found;
      if (found.carried && obj === found.top && (obj.owornmask & WORN)) return false;
      const art = obj.oartifact && types().artifactAt(obj.oartifact);
      if (obj.where === OBJ_CONTAINED) {
        if (obj.quan > 1) {
          obj.quan -= 1;
          extractNested(obj, (o) => (o.owt = weight(o)));
        } else extractNested(obj, (o) => (obj_extract_self(o), obfree(o, null)));
      } else if (found.carried) useup(obj);
      else useupf(obj, 1);
      if (art) {
        const info = ext_artiexist(art.index);
        info.exists = 1;
        for (const k of ORIGINS) info[k] = 0;
      }
      return true;
    },
    moveObject(oid, x, y) {
      const obj = floorObject(oid);
      if (!obj || obj.otyp === BOULDER || obj === globalThis.uball || obj === globalThis.uchain) return false;
      if (!onMap(x, y) || !ACCESSIBLE(levl()[x][y].typ)) return false;
      const [ox, oy] = [obj.ox, obj.oy];
      obj_extract_self(obj);
      place_object(obj, x, y);
      newsym(ox, oy);
      newsym(x, y);
      return true;
    },
    // as a trap door sends what falls through it (ship_object): random arrival, unbroken
    sendObject(oid, levelId) {
      const to = levelOf(host, levelId, "api.sendObject");
      const found = locate(oid);
      if (!found || found.carried || here(to)) return false;
      const { obj } = found;
      const [ox, oy] = [found.top.ox, found.top.oy];
      extractNested(obj, (o) => obj_extract_self(o));
      add_to_migration(obj);
      obj.ox = to.dnum;
      obj.oy = to.dlevel;
      obj.owornmask = MIGR_RANDOM | MIGR_NOBREAK;
      newsym(ox, oy);
      return true;
    },
  };
}

// ---- 5. MONSTERS ----------------------------------------------------------------------------

// goodpos(x, y, probe, GP_AVOID_MONPOS) for a monster of type mndx, the probe a zeroed monst
// with only its data set, as makemon() makes one (its fakemon): so a flyer or a swimmer may be
// put over water, and a walker not
function goodposFor(mndx, x, y) {
  return onStack(() => {
    const probe = struct_assign(stack_struct(struct_monst), cg.zeromonst);
    probe.data = mons[mndx];
    return goodpos(x, y, probe, GP_AVOID_MONPOS);
  });
}

/** api.monster: every operation acts only on a monster of `module`'s own types. */
function monsterOps(host, module, views) {
  const types = () => host.game.types;
  const mine = (m) => (m && types().ownersOf(m.mnum)?.(module) ? m : null);
  // a live monster of one of the module's own types, on this level
  const own = (mid) => mine(monsterById(mid));
  const inPack = (m, oid) => {
    for (let o = m.minvent; o; o = o.nobj) if (o.o_id === oid) return o;
    return null;
  };
  return {
    current(mid) {
      const m = own(mid);
      return m ? { ...views.monster(m), hp: m.mhp, max_hp: m.mhpmax } : null;
    },
    name(mid, text) {
      const m = own(mid);
      if (!m || typeof text !== "string" || !text) return false;
      withCString(text, (s) => christen_monst(m, s));
      newsym(m.mx, m.my);
      return true;
    },
    create({ id, peaceful, tame, inventory = [] } = {}, x, y) {
      const t = types().byId.get(id);
      if (t?.kind !== "monsters" || !t.owners.includes(module)) throw new TypeError(`api.monster.create: ${id} is not one of the module's monster types`);
      square(x, y, "api.monster.create");
      const items = inventory.map((spec) => ({ spec, otyp: otypOf(host, spec.id) }));
      if (!goodposFor(t.index, x, y)) return null;
      const m = makemon(mons[t.index], x, y, NO_MINVENT | MM_NOMSG | (peaceful === false ? MM_ANGRY : 0));
      if (!m) return null;
      if (peaceful === true && tame !== true) {
        m.mpeaceful = 1;
        set_malign(m);
      }
      if (tame === true && !tamedog(m, null, 0)) {
        mongone(m);
        return null;
      }
      for (const { spec, otyp } of items) mpickobj(m, shape(mksobj(otyp, 0, 0), spec));
      return views.monster(m);
    },
    remove(mid, drop) {
      const m = own(mid);
      if (!m) return false;
      if (drop === true) relobj(m, 1, 0);
      mongone(m);
      return true;
    },
    inventory(mid) {
      const m = own(mid);
      const out = [];
      if (m) for (let o = m.minvent; o; o = o.nobj) out.push(views.object(o));
      return out;
    },
    stow(mid, oid, containerOid) {
      const m = own(mid);
      const item = m && inPack(m, oid), box = m && inPack(m, containerOid);
      if (!item || !box || item === box || item.owornmask || !Is_container(box) || box.otyp === BAG_OF_TRICKS) return false;
      if (types().objectAt(box.otyp)?.holds === false) return false;
      obj_extract_self(item);
      add_to_container(box, item);
      box.owt = weight(box);
      newsym(m.mx, m.my);
      return true;
    },
    take(mid, oid) {
      const m = own(mid);
      const found = m && locate(oid);
      if (!found || (found.carried && found.obj === found.top && found.obj.owornmask)) return false;
      const { obj } = found;
      extractNested(obj, (o) => (o === found.top && found.carried ? freeinv(o) : obj_extract_self(o)));
      if (!found.carried && obj === found.top) newsym(obj.ox, obj.oy);
      mpickobj(m, obj);
      return true;
    },
    anger(mid) {
      const m = own(mid);
      if (!m || m.mtame || !m.mpeaceful) return false;
      m.mpeaceful = 0;
      set_malign(m);
      return true;
    },
    flee(mid, turns) {
      const m = own(mid);
      if (!m || !Number.isInteger(turns) || turns < 1 || turns > 127) return false;
      monflee(m, turns, 1, 0);
      return true;
    },
    // onto native migration to (x, y) of a level (migrate_to_level, MIGR_EXACT_XY); one already
    // between levels has only its destination changed
    transfer(mid, levelId, x, y) {
      const to = levelOf(host, levelId);
      if (!onMap(x, y)) return false;
      let migrating = null;
      for (let mm = gm.migrating_mons; mm; mm = mm.nmon) if (mm.m_id === mid) migrating = mine(mm);
      if (migrating) {
        migrating.mux = to.dnum;
        migrating.muy = to.dlevel;
        migrating.mtrack[0].x = MIGR_EXACT_XY;
        migrating.mtrack[1].x = x;
        migrating.mtrack[1].y = y;
        return true;
      }
      const m = own(mid);
      if (!m) return false;
      atLevel(to, (lev) => {
        const cc = stack_struct(struct_nhcoord);
        [cc.x, cc.y] = [x, y];
        migrate_to_level(m, ledger_no(lev), MIGR_EXACT_XY, cc);
      });
      return true;
    },
  };
}

// ---- 6. MOVEMENT ----------------------------------------------------------------------------

const blocked = (m) => !m || m.wormno || m.mtrapped || m === u.usteed || m === u.ustuck;
// can the hero land on (x, y): an accessible square or the level's floating support, no monster
const landable = (host, x, y) => (ACCESSIBLE(levl()[x][y].typ) || host.floatsAt(x, y)) && !m_at(x, y);

function movementOps(host) {
  return {
    step(mid, x, y) {
      const m = monsterById(mid);
      if (blocked(m)) return false;
      let best = (m.mx - x) ** 2 + (m.my - y) ** 2, to = null;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = m.mx + dx, ny = m.my + dy;
        if (nx < 1 || nx > 79 || ny < 0 || ny > 20 || !goodpos(nx, ny, m, 0)) continue;
        if (dx && dy && (IS_DOOR(levl()[m.mx][m.my].typ) || IS_DOOR(levl()[nx][ny].typ))) continue;
        const d = (nx - x) ** 2 + (ny - y) ** 2;
        if (d < best) [best, to] = [d, [nx, ny]];
      }
      if (!to) return false;
      const [ox, oy] = [m.mx, m.my];
      remove_monster(ox, oy);
      place_monster(m, ...to);
      newsym(ox, oy);
      newsym(...to);
      return true;
    },
    shove(mid, x, y) {
      const m = monsterById(mid);
      if (blocked(m) || !Number.isInteger(x) || !Number.isInteger(y)) return false;
      if ((x === u.ux && y === u.uy) || (x === m.mx && y === m.my) || !goodpos(x, y, m, 0)) return false;
      rloc_to(m, x, y);
      return true;
    },
    hurtle: (dx, dy, distance) => hurtle(dx, dy, distance, 0),
    teleport(x, y) {
      if (x === undefined && y === undefined) {
        // as u_on_rndspot(1) places an arrival from below, landing by teleds (mkmaze.c patch)
        const d = svu.updest;
        host.world.teleporting = { landed: false };
        try {
          place_lregion(d.lx, d.ly, d.hx, d.hy, d.nlx, d.nly, d.nhx, d.nhy, LR_UPTELE, null);
          return host.world.teleporting.landed;
        } finally {
          host.world.teleporting = null;
        }
      }
      square(x, y, "api.teleport");
      if (!landable(host, x, y)) return false;
      teleds(x, y, TELEDS_NO_FLAGS);
      return true;
    },
    transfer(place, message, at) {
      if (typeof message !== "string") throw new TypeError("api.transfer: message must be a string");
      if (at !== undefined && !(Array.isArray(at) && at.length === 2 && at.every(Number.isInteger) && isok(...at))) throw new TypeError("api.transfer: at must be [x, y]");
      const to = levelOf(host, place);
      if (here(to)) throw new TypeError("api.transfer: the hero is on that level");
      // pending: recorded, and its schedule_goto() not yet taken by deferred_goto()
      if (host.world.transfer && u.utotype) return false;
      host.world.transfer = { ...to, at: at ?? null };
      atLevel(to, (lev) => {
        if (message) withCString(message, (s) => schedule_goto(lev, UTOTYPE_NONE, null, s));
        else schedule_goto(lev, UTOTYPE_NONE, null, null);
      });
      return true;
    },
  };
}

/**
 * deferred_goto(), after goto_level() (ext_transfer_landing): a pending api.transfer's landing
 * square, taken only when the hero arrived on its level (another schedule_goto() of the
 * command, a trap door say, replaces the transfer's).  The transfer is used up either way.
 */
export function transferLanding(host) {
  const t = host.world.transfer;
  host.world.transfer = null;
  if (!t?.at || !here(t)) return;
  let [x, y] = t.at;
  if (!landable(host, x, y)) {
    const cc = onStack(() => {
      const c = stack_struct(struct_nhcoord);
      return enexto(c, x, y, null) ? [c.x, c.y] : null;
    });
    if (!cc) return void impossible(_("extension hero transfer could not use its requested landing"));
    [x, y] = cc;
  }
  const [ox, oy] = [u.ux, u.uy];
  u_on_newpos(x, y);
  newsym(ox, oy); // both squares redrawn
  newsym(x, y);
  gv.vision_full_recalc = 1;
  vision_recalc(0);
}

/** put_lregion_here() (ext_teleport_landing): api.teleport() takes the square place_lregion() chose. */
export function teleportLanding(host, x, y) {
  if (!host.world.teleporting) return 0;
  teleds(x, y, TELEDS_NO_FLAGS);
  host.world.teleporting.landed = true;
  return 1;
}

// ---- 7. WORLD -------------------------------------------------------------------------------
// What the extension host adds to the game world that NetHack's own structures do not hold:
// the map descriptions of each level (api.des.map_description, api.map.setDescription;
// saved per level as FIELDS.md 4.1.1 map-descriptions.v1), the transient reflection overlays
// of the current level (api.map.reflect; rebuilt from the level's reflectionState on import,
// host.js rebuildReflections()) and a pending api.transfer.

// a description's fields (API.md api.des.map_description)
const DESCRIPTION = {
  text: [text(1, 160, /^[^\0\r\n]*$/), "must be 1 to 160 characters on one line"],
  "glyph?": [(g) => text(1, 1, /^[!-~]$/)(g) || (matches(/^S_/)(g) && defsym[g] < defsym.MAXPCHARS), "must be one printable character or a map symbol name"],
  "color?": [(c) => matches(/^[a-z][a-z -]*$/)(c) && colorOf(c) < CLR_MAX, "must be a color name"],
};
// a description record without its absent (null or undefined) glyph and color
const described = (text, glyph, color) => ({ text, ...(glyph != null ? { glyph } : {}), ...(color != null ? { color } : {}) });
const copyLevels = (descriptions) => new Map([...descriptions].map(([k, m]) => [k, new Map(m)]));

/** host.world. */
export class World {
  constructor() {
    this.descriptions = new Map(); // ledger number -> Map("x,y" -> { text, glyph?, color? })
    this.overlays = new Map(); // "x,y" (target) -> [sourceX, sourceY]
    this.transfer = null; // { dnum, dlevel, at }: api.transfer's destination until deferred_goto() lands it (section 6)
    // not saved:
    this.building = null; // { lua, module } while a level's build(api) runs (host.js ext_build_level)
    this.handled = false; // a cmd_before listener answered "handled" for the command being run (host.js)
    this.painting = new Map(); // "x,y" -> landmark (a description or null) while permuteRectangles paints a frame
    this.door = null; // { x, y, command }: the door site at work (host.js door_message)
    // (and `teleporting`, { landed }, while api.teleport() runs place_lregion(): section 6)
  }

  save() {
    return { descriptions: copyLevels(this.descriptions), overlays: new Map(this.overlays), transfer: this.transfer };
  }

  restore(s) {
    this.descriptions = copyLevels(s.descriptions);
    this.overlays = new Map(s.overlays);
    this.transfer = s.transfer;
    this.building = null;
    this.handled = false;
    this.door = null;
  }

  /** The descriptions of the current level. */
  here() {
    const key = ledger_no(u.uz);
    if (!this.descriptions.has(key)) this.descriptions.set(key, new Map());
    return this.descriptions.get(key);
  }

  description(x, y) {
    return this.descriptions.get(ledger_no(u.uz))?.get(`${x},${y}`) ?? null;
  }

  /**
   * api.des.map_description({ x, y, text, glyph?, color? }) (map-relative while a level builds)
   * or, with text null, the clearing form of api.map.setDescription; returns whether anything
   * changed.
   */
  describe({ x, y, text, glyph, color }, building) {
    if (building) {
      x += gx.xstart;
      y += gy.ystart;
    }
    square(x, y, "map_description");
    const key = `${x},${y}`;
    const here = this.here();
    if (text === null) {
      if (glyph != null || color != null) throw new TypeError("setDescription: clearing takes no glyph or color");
      return here.delete(key);
    }
    fields({ text, glyph: glyph ?? undefined, color: color ?? undefined }, DESCRIPTION, (rule) => {
      throw new TypeError(rule);
    }, "map_description:");
    if (building && here.has(key)) throw new TypeError(`map_description: (${x}, ${y}) already has a description`);
    const d = described(text, glyph, color);
    const old = here.get(key);
    if (old && JSON.stringify(old) === JSON.stringify(d)) return false;
    here.set(key, d);
    return true;
  }

  /** { ledger number: map-descriptions.v1 ({ descriptions } sorted row-major) } of every level with descriptions. */
  exportLevels() {
    const out = {};
    for (const [ledger, m] of this.descriptions) {
      if (!m.size) continue;
      const list = [...m].map(([k, d]) => ({ position: k.split(",").map(Number), ...d }));
      list.sort((a, b) => a.position[1] - b.position[1] || a.position[0] - b.position[0]);
      out[ledger] = { descriptions: list };
    }
    return out;
  }

  importLevel(ledger, ext) {
    this.descriptions.set(ledger, new Map((ext?.descriptions ?? []).map((d) => [`${d.position[0]},${d.position[1]}`, described(d.text, d.glyph || null, d.color || null)])));
  }
}

// ---- 8. DRAWING -----------------------------------------------------------------------------
// How module content looks on the map (API.md api.des.map_description "Drawing", and a module
// monster type's `color`).

/**
 * What a reflection of (sx, sy) shows (api.map.reflect): the hero, else any monster there,
 * else the top object, else null (the target shows itself).
 */
function reflectionGlyph(sx, sy) {
  if (sx === u.ux && sy === u.uy) return Hallucination() ? mon_to_glyph(gy.youmonst, rn2_on_display_rng) : hero_glyph();
  const mon = m_at(sx, sy);
  if (mon) return mon_to_glyph(mon, rn2_on_display_rng);
  const obj = svl.level.objects[sx][sy];
  return obj ? obj_to_glyph(obj, rn2_on_display_rng) : null;
}

/**
 * flush_screen() (ext_flush_reflections): each reflection overlay shows what its source holds
 * now (API.md api.map.reflect, "recomputed ... on every screen flush"); one that shows
 * nothing more is drawn again without it.
 */
export function flushReflections(host) {
  for (const [key, [sx, sy]] of host.world.overlays) {
    const [tx, ty] = key.split(",").map(Number);
    const g = reflectionGlyph(sx, sy), shown = glyph_at(tx, ty);
    if (g !== null && g !== shown) show_glyph(tx, ty, g);
    else if (g === null && shown !== levl()[tx][ty].glyph) newsym(tx, ty);
  }
}

/**
 * map_glyphinfo()'s last step (ext_map_glyphinfo): a reflection overlay's image, a map
 * description's symbol and color, a module monster's color.
 */
export function mapGlyphinfo(host, x, y, glyph, info) {
  if (!host.game) return;
  const gi = view(struct_glyphinfo, info);
  const key = `${x},${y}`;
  const overlay = host.world.overlays.get(key);
  if (overlay) {
    const g = reflectionGlyph(...overlay);
    if (g !== null && g !== glyph) return map_glyphinfo(x, y, g, 0, gi);
  }
  const painting = host.world.painting.has(key);
  const d = painting ? host.world.painting.get(key) : host.world.description(x, y);
  if (d && (d.glyph || d.color)) {
    const back = back_to_glyph(x, y);
    if (painting || glyph === back || (back === cmap_to_glyph(defsym.S_room) && glyph === cmap_to_glyph(defsym.S_darkroom))) {
      if (d.glyph?.startsWith("S_")) {
        gi.gm.sym.symidx = defsym[d.glyph] + SYM_OFF_P;
        gi.ttychar = uchars[gs.showsyms + gi.gm.sym.symidx]; // uchar showsyms[]
      } else if (d.glyph) gi.ttychar = d.glyph.charCodeAt(0);
      if (d.color) gi.gm.sym.color = colorOf(d.color);
    }
    return;
  }
  const mon = glyph_is_monster(glyph) && !(x === u.ux && y === u.uy) && !Hallucination() && !Is_rogue_level(u.uz) ? m_at(x, y) : null;
  const color = mon && mon.mnum >= NUMMONS ? host.game.types.monsterAt(mon.mnum)?.color : null;
  if (color !== null && color !== undefined) gi.gm.sym.color = color;
}

// ---- 9. DES ---------------------------------------------------------------------------------
// api.des.* and api.selection.* (API.md section 4): the special-level builders of NetHack's
// own Lua binding.  A level's build(api) runs inside load_lua() on the level's Lua state,
// right after nhl_init() ran nhlib.lua, where "<id>.lua" would run (host.js ext_build_level
// sets host.world.building, which api.des needs).  The level is built by sp_lev.c's lspo_*
// functions with their own argument rules and random draws, in source order.

const lua = new Proxy({}, { get: (cache, name) => (cache[name] ??= libc_function(name)) });
const LUA_TUSERDATA = 7; // lua.h
// the struct obj * of the `obj` userdata at stack index i (struct _lua_obj { int state; struct obj *obj; })
const luaObject = (L, i) => u32[(lua.lua_touserdata(L, i) >> 2) + 1];

// A `contents` / `inventory` callback: Lua calls it while des.object / des.monster runs, so the
// one C function every such Lua value is calls the callback of the innermost call running.
const callbacks = [];
let trampoline = 0;
const callbackIndex = () => (trampoline ||= fn_index((L) => callbacks.at(-1)(L)));

/** A selection made by api.selection.*: a Lua value kept as a global of the level's state. */
class Selection {
  constructor(name) {
    this.name = name;
  }
}

/** The level being built (host.world.building.lua): JS values to Lua, calls into des.* / selection.*. */
export class LevelLua {
  constructor(L, host, module) {
    this.L = L;
    this.host = host;
    this.module = module;
    this.selections = 0;
  }

  // a JS value on the Lua stack
  push(v) {
    const { L } = this;
    if (v === undefined || v === null) lua.lua_pushnil(L);
    else if (typeof v === "boolean") lua.lua_pushboolean(L, +v);
    else if (typeof v === "number") Number.isInteger(v) ? lua.lua_pushinteger(L, v) : lua.lua_pushnumber(L, v);
    else if (typeof v === "string") lua.lua_pushstring(L, v);
    else if (v instanceof Selection) lua.lua_getglobal(L, v.name);
    else if (typeof v === "function") lua.lua_pushcclosure(L, callbackIndex(), 0);
    else if (Array.isArray(v)) {
      lua.lua_createtable(L, v.length, 0);
      v.forEach((e, i) => {
        this.push(e);
        lua.lua_rawseti(L, -2, i + 1);
      });
    } else {
      lua.lua_createtable(L, 0, 0);
      for (const [k, e] of Object.entries(v)) {
        if (e === undefined) continue;
        this.push(e);
        lua.lua_setfield(L, -2, k);
      }
    }
  }

  // call table.fn(...args) on the state; returns the address of an `obj` userdata result
  // (des.object) or a new Selection (selection.*), else undefined
  call(table, fn, args) {
    const { L } = this;
    const top = lua.lua_gettop(L);
    lua.lua_getglobal(L, table);
    lua.lua_getfield(L, -1, fn);
    lua.lua_rotate(L, -2, -1);
    lua.lua_settop(L, -2); // drop the table, keep the function
    for (const a of args) this.push(a);
    if (lua.lua_pcallk(L, args.length, 1, 0, 0, 0) !== 0) {
      const msg = js_string(lua.lua_tolstring(L, -1, 0));
      lua.lua_settop(L, top);
      throw new Error(`api.${table}.${fn}: ${msg}`);
    }
    let out;
    if (table === "selection") {
      out = new Selection(`__ext_selection_${++this.selections}`);
      lua.lua_setglobal(L, out.name);
    } else if (lua.lua_type(L, -1) === LUA_TUSERDATA) out = luaObject(L, -1);
    lua.lua_settop(L, top);
    return out;
  }

  // a spec's module ids by their names (find_objtype / find_montype search by name)
  spec(spec, kind) {
    const out = { ...spec };
    if (typeof out.id === "string" && out.id.includes(":")) {
      const t = this.host.game.types.byId.get(out.id);
      if (!t || t.kind !== kind) throw new TypeError(`api.des: no ${kind === "objects" ? "object" : "monster"} type ${out.id}`);
      out.id = kind === "objects" ? typeName(t.index) : js_string(mons[t.index].pmnames[2]);
    }
    return out;
  }

  des(name, args) {
    const types = this.host.game.types;
    if (name === "map_description") return this.host.world.describe(args[0], true);
    if (name === "object" && typeof args[0] === "object") {
      const spec = this.spec(args[0], "objects");
      const contents = spec.contents;
      const obj = withCallback(typeof contents === "function", (L) => {
        contents(objectView(view(struct_obj, luaObject(L, 1)), types));
        return 0;
      }, () => this.call("des", "object", [spec]));
      return obj ? objectView(view(struct_obj, obj), types) : null;
    }
    if (name === "monster" && typeof args[0] === "object") {
      const spec = this.spec(args[0], "monsters");
      const before = fmon();
      const inventory = spec.inventory;
      withCallback(typeof inventory === "function", () => {
        inventory(monsterView(fmon(), types));
        return 0;
      }, () => this.call("des", "monster", [spec]));
      const made = fmon();
      return made && made !== before ? monsterView(made, types) : null;
    }
    this.call("des", name, args);
    return undefined;
  }
}

function withCallback(has, callback, f) {
  if (!has) return f();
  callbacks.push(callback);
  try {
    return f();
  } finally {
    callbacks.pop();
  }
}

// api.des.trap outside build(api): a trap made at absolute (x, y), as des.trap makes one there,
// then the square drawn (no level coder, no level flags touched, no random draw)
function runtimeTrap({ type, x, y, coord, seen } = {}) {
  [x, y] = coord ?? [x, y];
  square(x, y, "api.des.trap");
  let ttyp = 0;
  for (let t = 1; t < TRAPNUM && !ttyp; t++) if (js_string(defsyms[trap_to_defsym(t)].explanation) === type) ttyp = t;
  if (!ttyp) throw new TypeError(`api.des.trap: no trap type ${JSON.stringify(type)} (outside build(api) a type must be named)`);
  const trap = maketrap(x, y, ttyp);
  if (trap && seen) trap.tseen = 1;
  newsym(x, y);
}

/** The api.des / api.selection objects of a module: they work while one of its levels builds. */
export function desApi(host) {
  const level = (name) => {
    const b = host.world.building;
    if (!b) throw new Error(`api.des.${name}: this host runs it only inside build(api)`);
    return b.lua;
  };
  const des = {};
  for (const name of DES_OPERATIONS) des[name] = (...args) => (name === "trap" && !host.world.building ? runtimeTrap(args[0]) : level(name).des(name, args));
  return { des, selection: { area: (...args) => level("selection").call("selection", "area", args) } };
}

// ---- 10. MAP OPS -----------------------------------------------------------------------------
// api.map.* (API.md "Map Operations"): absolute coordinates, no turn spent.

const CHARS = { [rm.VWALL]: "|", [rm.DOOR]: "+", [rm.SDOOR]: "S", [rm.SCORR]: "H", [rm.POOL]: "P", [rm.MOAT]: "}",
  [rm.ROOM]: ".", [rm.CORR]: "#", [rm.FOUNTAIN]: "{", [rm.TREE]: "T", [rm.IRONBARS]: "F", [rm.STONE]: " ", [rm.AIR]: "A",
  [rm.CLOUD]: "C", [rm.THRONE]: "\\", [rm.SINK]: "K", [rm.LAVAPOOL]: "L", [rm.LAVAWALL]: "Z", [rm.ICE]: "I", [rm.WATER]: "W" }; // nhlua.c char2typ
const STRUCTURES = {
  "vertical wall": [rm.VWALL, 0], "horizontal wall": [rm.HWALL, 0], "iron bars": [rm.IRONBARS, 0], "secret door": [rm.SDOOR, 0],
  "closed door": [rm.DOOR, rm.D_CLOSED], "locked door": [rm.DOOR, rm.D_LOCKED], "open door": [rm.DOOR, rm.D_ISOPEN],
};
const REBUILDABLE = [rm.STONE, rm.VWALL, rm.HWALL, rm.SDOOR, rm.DOOR, rm.IRONBARS, rm.ROOM, rm.CORR, rm.POOL, rm.MOAT];
const TERRAINS = { floor: rm.ROOM, pool: rm.POOL, moat: rm.MOAT };
const CONVERTIBLE = [rm.STONE, rm.ROOM, rm.CORR, rm.POOL, rm.MOAT, rm.VWALL, rm.HWALL];
// getmap's flags of a square, by terrain: flag name -> its bit of levl[][].flags
const DOOR_FLAGS = { broken: rm.D_BROKEN, isopen: rm.D_ISOPEN, closed: rm.D_CLOSED, locked: rm.D_LOCKED, trapped: rm.D_TRAPPED };
const FLAGS = {
  [rm.ALTAR]: { shrine: AM_SHRINE },
  [rm.THRONE]: { looted: rm.T_LOOTED },
  [rm.TREE]: { looted: rm.TREE_LOOTED, swarm: rm.TREE_SWARM },
  [rm.FOUNTAIN]: { looted: rm.F_LOOTED, warned: rm.F_WARNED },
  [rm.SINK]: { pudding: rm.S_LPUDDING, dishwasher: rm.S_LDWASHER, ring: rm.S_LRING },
};

const isPool = (typ) => typ === rm.POOL || typ === rm.MOAT;
const isWall = (x, y) => onMap(x, y) && levl()[x][y].typ !== rm.STONE && levl()[x][y].typ <= rm.DBWALL;

// lock.c obstructed(x, y, TRUE) without its message: a monster not hiding as furniture, or an object
function obstructed(x, y) {
  const mon = m_at(x, y);
  if (mon && mon.m_ap_type !== M_AP_FURNITURE) {
    if (mon.m_ap_type !== M_AP_OBJECT && !canspotmon(mon)) map_invisible(x, y);
    return true;
  }
  return !!svl.level.objects[x][y];
}

// a square's terrain changed in place (setStructure, setTerrain): typ, flags, horizontal set,
// vision's blocking recomputed and a full vision recalculation made due
function retype(x, y, typ, flags, horizontal) {
  const lv = levl()[x][y];
  set_levltyp(x, y, typ);
  lv.flags = flags;
  lv.horizontal = horizontal;
  recalc_block_point(x, y);
  gv.vision_full_recalc = 1;
}

// vision recalculated, then (x, y) redrawn
function redraw(x, y) {
  vision_recalc(0);
  newsym(x, y);
  return true;
}

/** api.map. */
export function mapOps(host) {
  return {
    getmap(x, y) {
      square(x, y);
      const lv = levl()[x][y];
      const { typ, flags: f } = lv;
      const flags = {};
      const bits = IS_DOOR(typ) ? DOOR_FLAGS : FLAGS[typ];
      if (IS_DOOR(typ)) flags.nodoor = f === rm.D_NODOOR;
      for (const [name, bit] of Object.entries(bits ?? {})) flags[name] = !!(f & bit);
      if (typ === rm.STAIRS || typ === rm.LADDER) {
        const st = stairway_at(x, y);
        if (st) flags.up = !!st.up;
      }
      return {
        glyph: lv.glyph, typ, typ_name: js_string(levltyp_to_name(typ)),
        mapchr: CHARS[typ] ?? (typ >= rm.HWALL && typ <= rm.DBWALL ? "-" : "x"),
        seenv: lv.seenv, horizontal: !!lv.horizontal, lit: !!lv.lit, waslit: !!lv.waslit, roomno: lv.roomno,
        edge: !!lv.edge, candig: !!lv.candig, has_trap: !!t_at(x, y), flags,
      };
    },
    canSee(x, y) {
      square(x, y);
      if (gv.vision_full_recalc) vision_recalc(0);
      return !!cansee(x, y);
    },
    // lit by itself, or by a light source (vision's TEMP_LIT)
    isLit(x, y) {
      square(x, y);
      return !!levl()[x][y].lit || !!(uchars[gv.viz_array[y] + x] & TEMP_LIT);
    },
    // premap_detect() restricted to the rectangle, then the squares in sight redrawn
    reveal(x1, y1, x2, y2) {
      square(x1, y1);
      square(x2, y2);
      if (x1 > x2 || y1 > y2) throw new TypeError("api.map.reveal: x1 <= x2 and y1 <= y2");
      for (let x = x1; x <= x2; x++) {
        for (let y = y1; y <= y2; y++) {
          const lv = levl()[x][y];
          if (lv.typ === rm.STONE && (lv.flags & (rm.W_NONDIGGABLE | rm.W_NONPASSWALL))) continue;
          lv.seenv = rm.SVALL;
          if (!cansee(x, y)) lv.waslit = 1;
          if (lv.typ === rm.SDOOR) lv.flags = 0;
          map_background(x, y, 1);
          const boulder = sobj_at(BOULDER, x, y);
          if (boulder) map_object(boulder, 1);
        }
      }
      for (let t = gf.ftrap; t; t = t.ntrap) {
        if (t.tx >= x1 && t.tx <= x2 && t.ty >= y1 && t.ty <= y2) {
          t.tseen = 1;
          map_trap(t, 1);
        }
      }
      for (let x = x1; x <= x2; x++) for (let y = y1; y <= y2; y++) if (cansee(x, y) || (x === u.ux && y === u.uy)) newsym(x, y);
    },
    setDescription(x, y, text, color = null, glyph = null) {
      square(x, y);
      const changed = host.world.describe({ x, y, text, glyph, color }, false);
      newsym(x, y);
      return changed;
    },
    setStructure(x, y, kind) {
      square(x, y);
      const want = STRUCTURES[kind];
      if (!want) throw new TypeError(`api.map.setStructure: no kind ${JSON.stringify(kind)}`);
      const [typ, flags] = want;
      const lv = levl()[x][y];
      const hero = x === u.ux && y === u.uy;
      if (!REBUILDABLE.includes(lv.typ)) return false;
      if (isPool(lv.typ) && (hero || m_at(x, y) || host.floatsAt(x, y) || svl.level.objects[x][y])) return false;
      if (lv.typ === typ && lv.flags === flags) return false;
      if (kind !== "open door" && (hero || obstructed(x, y))) return false;
      retype(x, y, typ, flags, typ === rm.DOOR || typ === rm.SDOOR
        ? +((isWall(x - 1, y) || isWall(x + 1, y)) && !(isWall(x, y - 1) && isWall(x, y + 1)))
        : +(typ === rm.HWALL));
      return redraw(x, y);
    },
    setTerrain(x, y, kind) {
      square(x, y);
      const typ = TERRAINS[kind];
      if (typ === undefined) throw new TypeError(`api.map.setTerrain: no kind ${JSON.stringify(kind)}`);
      const lv = levl()[x][y];
      if (!CONVERTIBLE.includes(lv.typ) || lv.typ === typ) return false;
      retype(x, y, typ, 0, 0);
      if (isPool(typ)) liquid_flow(x, y, typ, null, null);
      else if (x === u.ux && y === u.uy) pooleffects(0);
      else if (m_at(x, y)) minliquid(m_at(x, y));
      return redraw(x, y);
    },
    // a display-only overlay, painted at once (show_glyph) and recomputed whenever the target is drawn
    reflect(sx, sy, tx, ty) {
      square(sx, sy);
      square(tx, ty);
      host.world.overlays.set(`${tx},${ty}`, [sx, sy]);
      const g = reflectionGlyph(sx, sy);
      if (g === null) newsym(tx, ty);
      else show_glyph(tx, ty, g);
      return g !== null;
    },
    unreflect(tx, ty) {
      square(tx, ty);
      host.world.overlays.delete(`${tx},${ty}`);
      newsym(tx, ty);
      return true;
    },
    permuteRectangles: (rects, order, options) => permuteRectangles(host, rects, order, options),
  };
}

// ---- 11. PERMUTE -----------------------------------------------------------------------------
// api.map.permuteRectangles (API.md): equal rectangles of the map change places at once,
// with everything on them, after an animation of their slide.  The animation (0 turns, 0
// RNG) paints images of what the moving rectangles showed, frame by frame, each frame one
// nh_delay_output() (one animation frame); then the content moves, and the walls, vision
// and the whole screen are made again as sp_lev.c does after a level is changed in place.

const OPEN = new Set([defsym.S_stone, defsym.S_room, defsym.S_darkroom, defsym.S_corr, defsym.S_litcorr].map((s) => cmap_to_glyph(s)));
// a rectangle, and the options (API.md: exactly one of animationStep and animationWeights)
const RECTANGLE = { x: [int(1, 79), "must be a column of the map"], y: [int(0, 20), "must be a row of the map"],
  width: [int(1, 79), "must be 1..79"], height: [int(1, 21), "must be 1..21"] };
const OPTIONS = {
  "animationStep?": [int(1, 79), "is 1..79"],
  "animationWeights?": [listOf(int(1, 79), 1, 80), "are 1 to 80 integers 1..79"],
};

function check(rects, order, options) {
  const no = (rule) => {
    throw new TypeError(`permuteRectangles: ${rule}`);
  };
  if (!listOf(isObject, 1, Infinity)(rects)) no("rectangles must be a nonempty array");
  for (const r of rects) {
    fields(r, RECTANGLE, no, "a rectangle");
    square(r.x + r.width - 1, r.y + r.height - 1, "permuteRectangles");
    if (r.width !== rects[0].width || r.height !== rects[0].height) no("rectangles must have one size");
  }
  rects.forEach((a, i) => rects.forEach((b, j) => {
    if (i < j && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height) no("rectangles overlap");
  }));
  if (!listOf(int(1, rects.length), rects.length, rects.length)(order) || new Set(order).size !== order.length) no("order must be a 1-based permutation");
  fields(options, OPTIONS, no, "options");
  if (Object.keys(options).length > 1) no("options hold one of animationStep or animationWeights");
}

const cells = (r) => {
  const out = [];
  for (let y = r.y; y < r.y + r.height; y++) for (let x = r.x; x < r.x + r.width; x++) out.push([x, y]);
  return out;
};
// a trap's other squares: a teleportation trap's fixed destination (`teledest`), a rolling
// boulder trap's two launch points (`launch`, `launch2`), each when set (trap.h); [x, y, coord]
const endpoints = (t) => [t.launch, t.ttyp === ROLLING_BOULDER_TRAP ? t.vl.v_launch2 : null]
  .filter((c) => c && isok(c.x, c.y)).map((c) => [c.x, c.y, c]);
const inside = (r, x, y) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height;

// the reason a move would split something (a room, a worm, a trap and its destination or
// launch points, two joined pits, an arrival region, a drawbridge and its span), or null
function splits(moves) {
  const moving = moves.filter((m) => m.dx || m.dy);
  const within = (x, y) => moving.find((m) => inside(m.src, x, y));
  // two corners of a box (room, arrival region) in one move's rectangle, or both staying
  const apart = (lx, ly, hx, hy) => within(lx, ly) !== within(hx, hy) || (within(lx, ly) && !inside(within(lx, ly).src, hx, hy));
  for (let i = 0; i < svn.nroom; i++) {
    const room = svr.rooms[i];
    if (apart(room.lx, room.ly, room.hx, room.hy)) return "split_room";
  }
  for (const m of moving) for (const [x, y] of cells(m.src)) if (m_at(x, y)?.wormno) return "split_worm";
  for (let t = gf.ftrap; t; t = t.ntrap) {
    const home = within(t.tx, t.ty);
    if (endpoints(t).some(([x, y]) => within(x, y) !== home)) return "split_trap";
  }
  // a pit joined to a neighbouring pit (dug from one into the other) moves with it
  for (let t = gf.ftrap; t; t = t.ntrap) {
    if (!is_pit(t.ttyp)) continue;
    for (let dir = 0; dir < 8; dir++) {
      if (t.vl.v_conjoined & (1 << dir) && within(t.tx + chars[xdir + dir], t.ty + chars[ydir + dir]) !== within(t.tx, t.ty)) return "split_pit";
    }
  }
  // an arrival region must move whole or stay
  for (const r of [svu.updest, svd.dndest]) if (r.lx && apart(r.lx, r.ly, r.hx, r.hy)) return "split_arrival";
  // a drawbridge moves with its span square
  for (const m of moving) for (const [x, y] of cells(m.src)) {
    const typ = levl()[x][y].typ;
    if (typ === rm.DRAWBRIDGE_UP || typ === rm.DRAWBRIDGE_DOWN) {
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (levl()[x + dx]?.[y + dy]?.typ === rm.DBWALL && within(x + dx, y + dy) !== m) return "split_drawbridge";
      }
    }
  }
  return null;
}

// the displacement after frame k of n, per axis (API.md: round half up of |d| * P_k / T)
function framePositions(moves, options) {
  const longest = Math.max(...moves.map((m) => Math.max(Math.abs(m.dx), Math.abs(m.dy))));
  if (!longest) return [];
  if (options?.animationWeights) {
    const w = options.animationWeights;
    const T = w.reduce((a, b) => a + b, 0);
    let P = 0;
    return w.map((wk) => {
      P += wk;
      const at = (d) => Math.sign(d) * Math.floor((Math.abs(d) * P * 2 + T) / (2 * T));
      return moves.map((m) => [at(m.dx), at(m.dy)]);
    });
  }
  const step = options?.animationStep ?? 1;
  const frames = [];
  for (let k = 1; k * step < longest + step; k++) {
    const at = (d) => Math.sign(d) * Math.min(Math.abs(d), k * step);
    frames.push(moves.map((m) => [at(m.dx), at(m.dy)]));
  }
  return frames;
}

/** api.map.permuteRectangles(rectangles, order, options): { ok } or { ok: false, reason }. */
function permuteRectangles(host, rects, order, options = {}) {
  options ??= {};
  check(rects, order, options);
  const moves = rects.map((src, i) => ({ src, dx: rects[order[i] - 1].x - src.x, dy: rects[order[i] - 1].y - src.y }));
  const reason = splits(moves);
  if (reason) return { ok: false, reason };
  animate(host, moves, options);
  commit(host, moves);
  fix_wall_spines(1, 0, COLNO - 1, ROWNO - 1);
  set_wall_state();
  vision_reset();
  docrt();
  return { ok: true };
}

// the slide
function animate(host, moves, options) {
  // images: the glyphs shown (and landmarks) of each moving rectangle that holds more than stone
  const images = [];
  moves.forEach((m, index) => {
    if (!m.dx && !m.dy) return;
    const shown = cells(m.src).map(([x, y]) => {
      const glyph = glyph_at(x, y);
      const d = host.world.description(x, y);
      // a landmark shows where the displayed glyph is the square's own open terrain
      const landmark = d && glyph === levl()[x][y].glyph && OPEN.has(glyph) ? d : null;
      return { x, y, glyph, landmark, hero: x === u.ux && y === u.uy };
    });
    if (cells(m.src).some(([x, y]) => levl()[x][y].typ !== rm.STONE)) images.push({ m, index, shown });
  });
  const frames = framePositions(moves, options);
  if (!images.length) return;
  // tty's display_nhwindow(WIN_MESSAGE, FALSE): a message not yet seen gets its --More--
  display_nhwindow()(globalThis.WIN_MESSAGE, 0);
  vision_recalc(2);
  const footprint = new Map();
  for (const img of images) for (const c of img.shown) footprint.set(`${c.x},${c.y}`, c);
  // what lands on each square of the footprints when the slide ends
  const landing = new Map();
  for (const img of images) for (const c of img.shown) landing.set(`${c.x + img.m.dx},${c.y + img.m.dy}`, c);
  const open = (img) => img.shown.every((c) => OPEN.has(c.glyph) && !c.hero);
  let previous = images.map(() => [0, 0]);
  const paint = (x, y, c) => {
    host.world.painting.set(`${x},${y}`, c.landmark);
    show_glyph(x, y, c.glyph);
  };
  for (const positions of frames) {
    host.world.painting = new Map();
    images.forEach((img, k) => {
      const [px, py] = previous[k];
      for (const c of img.shown) {
        const x = c.x + px, y = c.y + py;
        const key = `${x},${y}`;
        if (footprint.has(key)) {
          const land = landing.get(key);
          paint(x, y, land && OPEN.has(land.glyph) ? land : { glyph: cmap_to_glyph(defsym.S_stone), landmark: null });
        } else show_glyph(x, y, levl()[x][y].glyph);
      }
    });
    for (const img of images) if (open(img)) for (const c of img.shown) {
      paint(c.x, c.y, c);
      paint(c.x + img.m.dx, c.y + img.m.dy, c);
    }
    const moving = images.map((img, k) => ({ img, at: positions[img.index] })).filter(({ img }) => !open(img));
    moving.sort((a, b) => a.img.shown.some((c) => c.hero) - b.img.shown.some((c) => c.hero));
    for (const pass of [true, false]) for (const { img, at } of moving) for (const c of img.shown) {
      if (OPEN.has(c.glyph) === pass) paint(c.x + at[0], c.y + at[1], c);
    }
    flush_screen(1); // the cursor on the hero, where he is until the commit
    nh_delay_output()();
    previous = images.map((img) => positions[img.index]);
  }
  host.world.painting = new Map();
}

// the move
function commit(host, moves) {
  const moving = moves.filter((m) => m.dx || m.dy);
  if (!moving.length) return;
  const size = levl()[1][0].constructor.size;
  onStack(() => {
    // every moving square's content, taken first, then put down at its destination
    const taken = [];
    for (const m of moving) for (const [x, y] of cells(m.src)) {
      const buf = stack_alloc(size, 8);
      memcpy(buf, levl()[x][y]._a, size);
      taken.push({ m, x, y, buf, objs: svl.level.objects[x][y], mon: svl.level.monsters[x][y] });
      svl.level.objects[x][y] = null;
      svl.level.monsters[x][y] = null;
    }
    const descriptions = host.world.here();
    const described = taken.map((t) => descriptions.get(`${t.x},${t.y}`));
    taken.forEach((t) => descriptions.delete(`${t.x},${t.y}`));
    taken.forEach((t, i) => {
      const nx = t.x + t.m.dx, ny = t.y + t.m.dy;
      memcpy(levl()[nx][ny]._a, t.buf, size);
      svl.level.objects[nx][ny] = t.objs;
      for (let o = t.objs; o; o = o.v.v_nexthere) {
        o.ox = nx;
        o.oy = ny;
      }
      svl.level.monsters[nx][ny] = t.mon;
      if (t.mon) {
        t.mon.mx = nx;
        t.mon.my = ny;
      }
      if (described[i]) descriptions.set(`${nx},${ny}`, described[i]);
    });
  });
  const shift = (x, y) => {
    const m = moving.find((mm) => inside(mm.src, x, y));
    return m ? [x + m.dx, y + m.dy] : null;
  };
  // engravings, exclusion zones and ice-melt timers go with their squares
  const engravings = [];
  for (const m of moving) for (const [x, y] of cells(m.src)) {
    const e = engr_at(x, y);
    if (e) engravings.push([e, x + m.dx, y + m.dy]);
  }
  for (const [e, x, y] of engravings) [e.engr_x, e.engr_y] = [x, y];
  sve.exclusion_zones = movedZones(sve.exclusion_zones, shift);
  for (let t = gt.timer_base; t; t = t.next) {
    if (t.func_index !== MELT_ICE_AWAY) continue;
    const where = Number(t.arg.a_long); // melt_ice_away()'s square: x << 16 | y
    const to = shift(Math.floor(where / 65536), where % 65536);
    if (to) t.arg.a_long = to[0] * 65536 + to[1];
  }
  const hero = shift(u.ux, u.uy);
  if (hero) [u.ux, u.uy, u.ux0, u.uy0] = [...hero, ...hero]; // moved with no previous square
  for (let t = gf.ftrap; t; t = t.ntrap) {
    const to = shift(t.tx, t.ty);
    if (to) [t.tx, t.ty] = to;
    for (const [x, y, end] of endpoints(t)) {
      const to = shift(x, y);
      if (to) [end.x, end.y] = to;
    }
  }
  for (let st = gs.stairs; st; st = st.next) {
    const to = shift(st.sx, st.sy);
    if (to) [st.sx, st.sy] = to;
  }
  for (let i = 0; i < svn.nroom; i++) {
    const room = svr.rooms[i];
    const m = moving.find((mm) => inside(mm.src, room.lx, room.ly));
    if (m) {
      room.lx += m.dx;
      room.hx += m.dx;
      room.ly += m.dy;
      room.hy += m.dy;
    }
  }
  for (let i = 0; i < gd.doorindex; i++) {
    const door = ptr_add(svd.doors, i);
    const to = shift(door.x, door.y);
    if (to) [door.x, door.y] = to;
  }
}

// The exclusion zones go square by square: each becomes one zone per run of its squares in a
// row after the move (rows top to bottom, runs left to right).  Returns the new list (in the
// same order).
function movedZones(first, shift) {
  const out = [];
  for (let z = first, next; z; z = next) {
    next = z.next;
    const rows = new Map();
    for (let y = z.ly; y <= z.hy; y++) {
      for (let x = z.lx; x <= z.hx; x++) {
        const [nx, ny] = shift(x, y) ?? [x, y];
        if (!rows.has(ny)) rows.set(ny, []);
        rows.get(ny).push(nx);
      }
    }
    for (const y of [...rows.keys()].sort((a, b) => a - b)) {
      const xs = rows.get(y).sort((a, b) => a - b);
      for (let i = 0; i < xs.length; ) {
        let j = i;
        while (j + 1 < xs.length && xs[j + 1] === xs[j] + 1) j++;
        const run = view_of(struct_exclusion_zone, addr_of(alloc(struct_exclusion_zone.size)));
        [run.zonetype, run.lx, run.ly, run.hx, run.hy] = [z.zonetype, xs[i], y, xs[j], y];
        out.push(run);
        i = j + 1;
      }
    }
    free(addr_of(z));
  }
  out.forEach((z, i) => (z.next = out[i + 1] ?? null));
  return out[0] ?? null;
}
