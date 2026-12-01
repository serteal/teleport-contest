// ext/content.js - what a module declares that becomes part of NetHack's own tables and
// dungeon: its `content` (object, monster and artifact types made `like` a native one), its
// `definition` (the branch that replaces Sokoban) and its `levels`; and the helpers every
// other file of the host uses to talk to the C side (C strings, messages, menus) and to
// report objects and monsters (the views).  Of js/ext it imports only loader.js, so every
// other engine-side file can import it without a cycle.  The file list of the host is in
// loader.js.
//
// Sections:
//   1. C TEXT AND WINDOWS  onStack, withCString, cText, message, askYn, menuItem, pickAny, colorOf
//   2. VIEWS               typeName, printedName, objectView, monsterView
//   3. CONTENT             checkContent(), buildTypes(), Types
//   4. BRANCH              Branch (definition, levels export, dungeon.lua rewrite),
//                          branchLevelId(), levelOf()
//
// Facts at a glance:
// - A module type is a row of NetHack's own table after NetHack's types: objects[] and
//   obj_descr[] from NUM_OBJECTS, mons[] (and mvitals[]) from NUMMONS, artilist[] after
//   NROFARTIFACTS, up to EXT_MAX_OBJECTS / EXT_MAX_MONSTERS / EXT_MAX_ARTIFACTS (global.h).
//   The row starts as a memcpy of its `like` type's row and takes the module's fields, so
//   every rule that reads the table sees the module type as NetHack sees its own.
// - No module type is ever random: oc_prob 0 for objects, G_NOGEN (and no G_GENO) for
//   monsters, SPFX_NOGEN | SPFX_RESTR for artifacts; NetHack's loops over types stop at
//   NUM_OBJECTS / NUMMONS.
// - A module type is drawn with its `like` type's glyph (ext_like_otyp[] / ext_like_pm[],
//   read by ext_otyp_like / ext_pm_like in the C); ext_num_objects / ext_num_monsters count
//   the rows used.  All of these are C globals: undo and replay roll them back with the heap.
// - Types are built in config.jsModules order, then objects, monsters, artifacts in
//   declaration order; one id declared with identical text by several modules is one type
//   owned by each; with other text it is refused.
// - Object `like`: the name as the game prints it identified ("potion of water"); not a
//   spellbook other than the novel, coins, an iron ball or chain, or venom.  Monster `like`:
//   any of the type's three names; not a unique.  A module type's name may not be a native
//   type's name.  A wand-like object becomes NODIR.  A monster type's pmnames is one
//   neutral name; its difficulty is recomputed (mstrength()).
// - An artifact's object must be one of the declaring module's object types; its name must
//   be new (case-insensitive); its cost defaults to the object's.
// - Views: a module type is reported by its content id, a native type by its name;
//   objectView.id is always objects[].oc_name.
// - The replacing branch: dat/dungeon.lua's Sokoban entry is rewritten to n levels, entered
//   at the bottom (entry = -1), each named by its level id, before init_dungeons() reads it;
//   definition.levels[i] is dungeon level n - i of that dungeon (levels[0] the entry).  The
//   dungeon's dname becomes displayName (cut to 23 characters); the top level becomes
//   sokoend_level.  A level id may not name a native special level (/<id>.lua).
// - levelOf(): a branch level id, or (api.transfer only) "dungeon:<dnum>:<dlevel>" of an
//   existing dungeon level.

import { _, js_string, put_string } from "../rt/strings.js";
import { memcpy, stack_alloc, stack_frame, stack_pop } from "../rt/heap.js";
import { stack_var, stack_struct } from "../rt/locals.js";
import { addr_of, ptr_add, ptr_to, struct_assign } from "../rt/struct.js";
import { free } from "../rt/libc.js";
import {
  ATR_NONE, MENU_BEHAVE_STANDARD, MENU_ITEMFLAGS_NONE, MENU_ITEMFLAGS_SELECTED, NHW_MENU, PICK_ANY, struct_any, struct_mi,
} from "../src/wintype.h.js";
import { NO_COLOR, CLR_MAX } from "../src/color.h.js";
import { cg, materialnm, svd, svm, svn, u } from "../src/decl.js";
import { nul_glyphinfo } from "../src/display.js";
import { add_menu, select_menu } from "../src/windows.js";
import { create_nhwindow, destroy_nhwindow, end_menu, start_menu } from "../src/winprocs.h.macros.js";
import { pline } from "../src/pline.js";
import { yn_function } from "../src/cmd.js";
import { match_str2clr } from "../src/coloratt.js";
import { objects, obj_descr, ext_like_otyp } from "../src/objects.js";
import { mons, ext_like_pm } from "../src/monst.js";
import { def_oc_syms } from "../src/drawing.js";
import { has_oname, ONAME } from "../src/obj.h.macros.js";
import { has_mgivenname, MGIVENNAME } from "../src/mextra.h.macros.js";
import { mstrength } from "../src/mondata.js";
import { ext_artilist } from "../src/artifact.js";
import { NUM_OBJECTS, SPE_NOVEL, LARGE_BOX, CHEST } from "../src/objects.h.js";
import { NON_PM, NUMMONS } from "../src/monsters.h.js";
import { NROFARTIFACTS } from "../src/hack.h.js";
import { EXT_MAX_OBJECTS, EXT_MAX_MONSTERS, EXT_MAX_ARTIFACTS } from "../src/global.h.js";
import { POTION_CLASS, SCROLL_CLASS, WAND_CLASS, RING_CLASS, SPBOOK_CLASS, COIN_CLASS, BALL_CLASS, CHAIN_CLASS, VENOM_CLASS } from "../src/defsym.h.js";
import { NODIR } from "../src/objclass.h.js";
import { NATTK } from "../src/permonst.h.js";
import { G_GENO, G_NOGEN, G_NOCORPSE, G_UNIQ, M1_FLY, M1_BREATHLESS, M1_CARNIVORE, M1_HERBIVORE, M1_OMNIVORE, M1_METALLIVORE } from "../src/monflag.h.js";
import { SPFX_NOGEN, SPFX_RESTR } from "../src/artifact.h.js";
import { A_NONE } from "../src/align.h.js";
import { assign_level, find_level } from "../src/dungeon.js";
import { In_sokoban } from "../src/dungeon.h.macros.js";
import { sokoban_dnum } from "../src/hack.h.macros.js";
import { FLAG, KEY, OTHERS, fields, text, int, matches, oneOf, listOf, isObject, refuse } from "./loader.js";

// ---- 1. C TEXT AND WINDOWS ------------------------------------------------------------------

/** f(), whatever it allocates on the C stack (stack_alloc, stack_struct) freed after it. */
export function onStack(f) {
  const sp = stack_frame();
  try {
    return f();
  } finally {
    stack_pop(sp);
  }
}

/** f(address of a NUL-terminated copy of text on the C stack). */
export function withCString(text, f) {
  return onStack(() => {
    const a = stack_alloc(text.length + 1, 1);
    put_string(a, text);
    return f(a);
  });
}

/** The JS text of a C string (null for NULL). */
export const cText = (a) => (a ? js_string(a) : null);

/** pline("%s", text). */
export function message(text) {
  withCString(text, (s) => pline(_("%s"), s));
}

/** yn_function(question, "yn", 'n', FALSE): "y" or "n". */
export function askYn(question) {
  return withCString(question, (q) => String.fromCharCode(yn_function(q, _("yn"), "n".charCodeAt(0), 0)));
}

// add_menu() of one row: `any` (a struct any on the C stack) zeroed and given a_int `id`
// (0: the row is not selectable), the selector letter (none: 0), the row's text and flags
function addItem(win, any, id, letter, text, flags) {
  struct_assign(any, cg.zeroany);
  any.a_int = id;
  withCString(text, (s) => add_menu(win, nul_glyphinfo, any, letter ? letter.charCodeAt(0) : 0, 0, ATR_NONE, NO_COLOR, s, flags));
}

/** One item of an open menu: identifier a_int, its text. */
export function menuItem(win, id, text) {
  onStack(() => addItem(win, stack_struct(struct_any), id, null, text, MENU_ITEMFLAGS_NONE));
}

/**
 * A PICK_ANY menu: rows are { text } (not selectable) or { text, letter, selected };
 * returns the indexes (into rows) chosen, or null when cancelled.
 */
export function pickAny(rows, prompt) {
  return onStack(() => {
    const win = create_nhwindow()(NHW_MENU);
    start_menu()(win, MENU_BEHAVE_STANDARD);
    const any = stack_struct(struct_any);
    rows.forEach((row, i) => addItem(win, any, row.letter ? i + 1 : 0, row.letter, row.text,
      row.letter && row.selected ? MENU_ITEMFLAGS_SELECTED : MENU_ITEMFLAGS_NONE));
    withCString(prompt, (s) => end_menu()(win, s));
    const picks = stack_var(ptr_to(struct_mi), null);
    const n = select_menu(win, PICK_ANY, picks);
    const chosen = [];
    for (let k = 0; k < n; k++) chosen.push(ptr_add(picks[0], k).item.a_int - 1);
    if (n > 0) free(addr_of(picks[0]));
    destroy_nhwindow()(win);
    return n < 0 ? null : chosen;
  });
}

const colors = new Map();
/** The color a color name of NetHack's color options is (match_str2clr), CLR_MAX for none. */
export const colorOf = (name) => {
  if (!colors.has(name)) colors.set(name, withCString(name, (s) => match_str2clr(s, 1)));
  return colors.get(name);
};

// ---- 2. VIEWS -------------------------------------------------------------------------------
// The plain records objects and monsters cross the API as (API.md "Semantic Entity Views"):
// copied fields, never engine structs.  `types` is host.game.types (section 3).

/** objects[otyp].oc_name. */
export const typeName = (otyp) => js_string(obj_descr[objects[otyp].oc_name_idx].oc_name);

const CLASS_WORD = { [POTION_CLASS]: "potion of ", [SCROLL_CLASS]: "scroll of ", [WAND_CLASS]: "wand of ", [RING_CLASS]: "ring of ", [SPBOOK_CLASS]: "spellbook of " };

/** An object type's name as the game prints it identified ("potion of water", "novel"). */
export function printedName(otyp) {
  const name = typeName(otyp);
  return otyp === SPE_NOVEL ? name : (CLASS_WORD[objects[otyp].oc_class] ?? "") + name;
}

/** The ObjectView of obj; `types` maps module type indexes to their ids. */
export function objectView(obj, types, extra = {}) {
  const otyp = obj.otyp;
  const art = obj.oartifact ? types?.artifactAt(obj.oartifact) : null;
  return {
    oid: obj.o_id,
    id: typeName(otyp),
    type: types?.objectAt(otyp)?.id ?? typeName(otyp),
    quantity: Number(obj.quan),
    class: String.fromCharCode(def_oc_syms[obj.oclass].sym),
    material: js_string(materialnm[objects[otyp].oc_material]),
    called: has_oname(obj) ? js_string(ONAME(obj)) : null,
    eroded: obj.oeroded,
    artifact: art ? art.id : null,
    locked: !!obj.olocked,
    broken: !!obj.obroken,
    ...extra,
  };
}

/** The MonsterView of mon. */
export function monsterView(mon, types) {
  const name = js_string(mon.data.pmnames[0] || mon.data.pmnames[2]);
  return {
    mid: mon.m_id,
    name,
    type: types?.monsterAt(mon.data ? mon.mnum : 0)?.id ?? name,
    called: has_mgivenname(mon) ? js_string(MGIVENNAME(mon)) : null,
    x: mon.mx,
    y: mon.my,
    peaceful: !!mon.mpeaceful,
    tame: !!mon.mtame,
  };
}

// ---- 3. CONTENT -----------------------------------------------------------------------------
// A module's `content` (API.md "export const content", "Types made like a native one").
// host.load() calls checkContent() per module, then buildTypes() once for all of them; the
// resulting Types is host.game.types, which maps a C index back to its type (objectAt,
// monsterAt, artifactAt) and a content id to it (byId: the api operations), and is what
// Livesnap writes as added types (host.exportState()).

// the API's names of NetHack's numbers: attack types AT_* and damage types AD_* (monattk.h),
// resistances MR_* and sounds MS_* (monflag.h); diets as their M1_* flags
const ATTACKS = { claw: 1, bite: 2, kick: 3, butt: 4, touch: 5, sting: 6, hug: 7, spit: 10, breath: 12, gaze: 15, tentacle: 16, weapon: 254 };
const DAMAGE = { physical: 0, magic_missile: 1, fire: 2, cold: 3, sleep: 4, disintegration: 5, shock: 6, poison: 7, acid: 8,
  blind: 11, stun: 12, slow: 13, paralyze: 14, drain_life: 15, drain_energy: 16, wound_legs: 17, stick: 22, rust: 25,
  confuse: 26, drain_dexterity: 29, drain_constitution: 30, disease: 33, decay: 34, hallucinate: 36, corrode: 42 };
const RESISTANCES = { fire: 0x01, cold: 0x02, sleep: 0x04, disintegration: 0x08, shock: 0x10, poison: 0x20, acid: 0x40, stone: 0x80 };
const SOUNDS = { silent: 0, bark: 1, mew: 2, roar: 3, growl: 5, squeak: 6, squawk: 7, chirp: 8, hiss: 9, buzz: 10, grunt: 11, neigh: 12, moo: 13, wail: 14 };
const DIETS = { none: 0, carnivore: M1_CARNIVORE, herbivore: M1_HERBIVORE, omnivore: M1_OMNIVORE, metal: M1_METALLIVORE };
const DIET_BITS = M1_CARNIVORE | M1_HERBIVORE | M1_METALLIVORE;
// spec fields copied into the type's row as they are: objclass and permonst members, mflags1 bits
const OBJCLASS = { weight: "oc_weight", cost: "oc_cost" };
const PERMONST = { level: "mlevel", speed: "mmove", ac: "ac", magic_resistance: "mr", alignment: "maligntyp", weight: "cwt", nutrition: "cnutrit" };
const M1_FLAGS = { flying: M1_FLY, breathless: M1_BREATHLESS };

// the rows of each kind of spec (API.md "export const content", "content.artifacts")
const NAME = [(v) => text(1, 40)(v) && !v.includes(":"), "must be 1 to 40 plain characters without ':'"];
const ID = [text(1, 80), "must be a string"];
const NATIVE = [text(1, 80), "must name a native type"];
const LIST = [Array.isArray, "must be an array"];
const range = (lo, hi) => [int(lo, hi), `must be ${lo}..${hi}`];
const among = (table) => [oneOf(Object.keys(table)), `must be one of ${Object.keys(table).join(", ")}`];
const attack = (a) => isObject(a) && a.type in ATTACKS && (a.damage === undefined || a.damage in DAMAGE) && int(0, 100)(a.dice) && int(0, 100)(a.sides);
const CONTENT = { namespace: [matches(KEY), "must match /^[a-z][a-z0-9_]{1,31}$/"], "objects?": LIST, "monsters?": LIST, "artifacts?": LIST, "...": OTHERS };
const SPECS = {
  objects: {
    id: ID, like: NATIVE, "name?": NAME,
    "weight?": range(0, 30000), "cost?": range(0, 30000), "material?": [text(1, 20), "must be a material name"],
    "invokable?": FLAG, "fixed?": [text(1, 80), "must be 1 to 80 plain characters"], "holds?": FLAG,
  },
  monsters: {
    id: ID, like: NATIVE, "name?": NAME,
    "level?": range(0, 49), "speed?": range(0, 60), "ac?": range(-40, 10), "magic_resistance?": range(0, 100),
    "alignment?": range(-20, 20), "weight?": range(0, 30000), "nutrition?": range(0, 30000),
    "flying?": FLAG, "breathless?": FLAG, "no_corpse?": FLAG,
    "diet?": among(DIETS),
    "resistances?": [(v) => listOf(oneOf(Object.keys(RESISTANCES)), 0, 8)(v) && new Set(v).size === v.length, "must be distinct resistance names"],
    "killer?": NAME,
    "sound?": among(SOUNDS),
    "color?": [matches(/^[a-z][a-z ]*$/), "must be a color name"],
    "attacks?": [listOf(attack, 0, NATTK), `must be at most ${NATTK} { type, damage?, dice, sides }`],
  },
  artifacts: { id: ID, object: [text(1, 80), "must be an object type id"], name: NAME, "cost?": range(0, 100000), "identified?": FLAG },
};

const fail = (id, rule) => refuse(id, `content ${rule}`);
const defaultName = (id) => id.slice(id.indexOf(":") + 1).replace(/_/g, " ");
// the native object type (otyp 1..) whose nameOf(otyp) is `name`, or -1
function objectNamed(name, nameOf) {
  for (let i = 1; i < NUM_OBJECTS; i++) if (nameOf(i) === name) return i;
  return -1;
}
// the native monster type one of whose three names (male, female, neutral) is `name`, or -1
function monsterNamed(name) {
  for (let i = 0; i < NUMMONS; i++) if ([0, 1, 2].some((g) => mons[i].pmnames[g] && js_string(mons[i].pmnames[g]) === name)) return i;
  return -1;
}

/** The content export checked for shape (types are resolved when they are built). */
export function checkContent(listing, content) {
  if (content === undefined) return null;
  const no = (rule) => fail(listing.id, rule);
  const { namespace } = fields(content, CONTENT, no, "export");
  for (const [key, rows] of Object.entries(SPECS)) {
    for (const spec of content[key] ?? []) {
      fields(spec, rows, no, typeof spec?.id === "string" ? spec.id : `an entry of ${key}`);
      if (!spec.id.startsWith(namespace + ":") || !KEY.test(spec.id.slice(namespace.length + 1))) {
        no(`id ${JSON.stringify(spec.id)} must be "${namespace}:" and a name of /^[a-z][a-z0-9_]{1,31}$/`);
      }
    }
  }
  return { namespace, objects: content.objects ?? [], monsters: content.monsters ?? [], artifacts: content.artifacts ?? [] };
}

/** The module types, built into the tables: { objects, monsters, artifacts, byId, ... }. */
export function buildTypes(modules) {
  const types = new Types();
  for (const module of modules) {
    const c = module.content;
    if (!c) continue;
    for (const spec of c.objects) types.addObject(module, spec);
    for (const spec of c.monsters) types.addMonster(module, spec);
    for (const spec of c.artifacts) types.addArtifact(module, spec);
  }
  return types;
}

class Types {
  constructor() {
    this.objects = [];
    this.monsters = [];
    this.artifacts = [];
    // content id -> type record { id, kind ("objects" | "monsters" | "artifacts"), index (its
    // row in the C table), spec (the module's declaration), owner (first declaring module),
    // owners (every module declaring it), ...the kind's own fields (record() callers) }
    this.byId = new Map();
  }

  // (null for a native index: below the base, the array has no element)
  objectAt(otyp) {
    return this.objects[otyp - NUM_OBJECTS] ?? null;
  }

  monsterAt(mndx) {
    return this.monsters[mndx - NUMMONS] ?? null;
  }

  /** A filter of the modules that own monster type mndx, or null for a native type. */
  ownersOf(mndx) {
    const t = this.monsterAt(mndx);
    return t ? (module) => t.owners.includes(module) : null;
  }

  artifactAt(index) {
    return this.artifacts[index - NROFARTIFACTS - 1] ?? null;
  }

  // is `spec` a new type of `kind`?  Not when a type with its id and identical text is known:
  // that one is then owned by `module` too (other text is refused).  A new one must fit in
  // the table's room (`max` rows, `noun` in the refusal).
  fresh(module, kind, spec, max, noun) {
    const known = this.byId.get(spec.id);
    if (known) {
      if (known.kind !== kind || JSON.stringify(known.spec) !== JSON.stringify(spec)) fail(module.id, `${spec.id} is declared differently by '${known.owner.id}'`);
      known.owners.push(module);
      return false;
    }
    if (this[kind].length >= max) fail(module.id, `has more ${noun} than this host has room for`);
    return true;
  }

  record(module, kind, spec, index, extra) {
    const t = { id: spec.id, kind, index, spec, owner: module, owners: [module], ...extra };
    this.byId.set(spec.id, t);
    this[kind].push(t);
  }

  addObject(module, spec) {
    if (!this.fresh(module, "objects", spec, EXT_MAX_OBJECTS, "object types")) return;
    const no = (rule) => fail(module.id, `${spec.id}: ${rule}`);
    const like = objectNamed(spec.like, printedName);
    if (like < 0) no(`no object type ${JSON.stringify(spec.like)}`);
    const lc = objects[like].oc_class;
    if ((lc === SPBOOK_CLASS && like !== SPE_NOVEL) || [COIN_CLASS, BALL_CLASS, CHAIN_CLASS, VENOM_CLASS].includes(lc)) no(`cannot be like ${spec.like}`);
    const name = spec.name ?? defaultName(spec.id);
    if (objectNamed(name, typeName) >= 0) no(`name ${name} is an object type's`);
    let material = null;
    if (spec.material !== undefined) {
      for (let m = 0; materialnm[m]; m++) if (js_string(materialnm[m]) === spec.material) material = m;
      if (material === null) no(`no material ${JSON.stringify(spec.material)}`);
    }
    const isBox = like === LARGE_BOX || like === CHEST;
    if (spec.holds !== undefined && !isBox) no("holds is only for a box type");
    const index = NUM_OBJECTS + this.objects.length;
    memcpy(addr_of(objects[index]), addr_of(objects[like]), objects[0].constructor.size);
    const row = objects[index];
    obj_descr[index].oc_name = _(name);
    obj_descr[index].oc_descr = null;
    row.oc_name_idx = row.oc_descr_idx = index;
    row.oc_uname = null;
    row.oc_name_known = row.oc_encountered = 1;
    row.oc_prob = 0;
    row.oc_unique = 0;
    for (const [k, field] of Object.entries(OBJCLASS)) if (spec[k] !== undefined) row[field] = spec[k];
    if (material !== null) row.oc_material = material;
    if (lc === WAND_CLASS) row.oc_dir = NODIR;
    ext_like_otyp[index - NUM_OBJECTS] = like;
    globalThis.ext_num_objects = this.objects.length + 1;
    this.record(module, "objects", spec, index, { like, likeName: spec.like, isBox, holds: spec.holds !== false, fixed: spec.fixed ?? null, invokable: !!spec.invokable });
  }

  addMonster(module, spec) {
    if (!this.fresh(module, "monsters", spec, EXT_MAX_MONSTERS, "monster types")) return;
    const no = (rule) => fail(module.id, `${spec.id}: ${rule}`);
    const like = monsterNamed(spec.like);
    if (like < 0) no(`no monster type ${JSON.stringify(spec.like)}`);
    if (mons[like].geno & G_UNIQ) no(`cannot be like the unique ${spec.like}`);
    const name = spec.name ?? defaultName(spec.id);
    if (monsterNamed(name) >= 0) no(`name ${name} is a monster's`);
    // a color name of NetHack's color options (as a map_description's color), not "no color"
    const color = spec.color !== undefined ? colorOf(spec.color) : null;
    if (color !== null && (color === NO_COLOR || color >= CLR_MAX)) fail(module.id, `${spec.id} color ${JSON.stringify(spec.color)} is not a color`);
    const index = NUMMONS + this.monsters.length;
    memcpy(addr_of(mons[index]), addr_of(mons[like]), mons[0].constructor.size);
    const p = mons[index];
    // pmnames dropped: one name for every gender (NEUTRAL), as an ungendered species has
    p.pmnames[0] = p.pmnames[1] = null;
    p.pmnames[2] = _(name);
    p.pmidx = index;
    for (const [k, field] of Object.entries(PERMONST)) if (spec[k] !== undefined) p[field] = spec[k];
    p.geno = (p.geno & ~G_GENO) | G_NOGEN;
    if (spec.no_corpse !== undefined) p.geno = spec.no_corpse ? p.geno | G_NOCORPSE : p.geno & ~G_NOCORPSE;
    if (spec.attacks !== undefined) {
      for (let k = 0; k < NATTK; k++) {
        const a = spec.attacks[k];
        const at = p.mattk[k];
        at.aatyp = a ? ATTACKS[a.type] : 0;
        at.adtyp = a ? DAMAGE[a.damage ?? "physical"] : 0;
        at.damn = a ? a.dice : 0;
        at.damd = a ? a.sides : 0;
      }
    }
    if (spec.resistances) p.mresists = spec.resistances.reduce((m, r) => m | RESISTANCES[r], 0);
    let f1 = Number(p.mflags1);
    for (const [k, bit] of Object.entries(M1_FLAGS)) if (spec[k] !== undefined) f1 = spec[k] ? f1 | bit : f1 & ~bit;
    if (spec.diet !== undefined) f1 = (f1 & ~DIET_BITS) | DIETS[spec.diet];
    p.mflags1 = f1 >>> 0;
    if (spec.sound !== undefined) p.msound = SOUNDS[spec.sound];
    if (color !== null) p.mcolor = color;
    p.difficulty = mstrength(p);
    svm.mvitals[index].mvflags = p.geno & G_NOCORPSE;
    ext_like_pm[index - NUMMONS] = like;
    globalThis.ext_num_monsters = this.monsters.length + 1;
    this.record(module, "monsters", spec, index, { like, likeName: spec.like, killer: spec.killer ?? null, color });
  }

  addArtifact(module, spec) {
    if (!this.fresh(module, "artifacts", spec, EXT_MAX_ARTIFACTS, "artifacts")) return;
    const no = (rule) => fail(module.id, `${spec.id}: ${rule}`);
    const obj = this.byId.get(spec.object);
    if (!obj || obj.kind !== "objects" || !obj.owners.includes(module)) no("object must be one of the module's object types");
    const name = spec.name;
    for (let i = 1; ext_artilist(i).otyp; i++) {
      if (js_string(ext_artilist(i).name).toLowerCase() === name.toLowerCase()) no(`an artifact is already named ${name}`);
    }
    const index = NROFARTIFACTS + 1 + this.artifacts.length;
    const a = ext_artilist(index);
    a.otyp = obj.index;
    a.name = _(name);
    a.spfx = SPFX_NOGEN | SPFX_RESTR;
    a.alignment = A_NONE;
    a.role = a.race = NON_PM;
    a.cost = spec.cost ?? objects[obj.index].oc_cost;
    a.acolor = NO_COLOR;
    this.record(module, "artifacts", spec, index, { object: obj, identified: !!spec.identified });
  }
}

// ---- 4. BRANCH ------------------------------------------------------------------------------
// A module's `definition`: the branch that replaces Sokoban (API.md "export const definition",
// "Replacing Sokoban during dungeon setup"), and its `levels` export.  The dungeon is set up
// by NetHack's own init_dungeons() from dat/dungeon.lua with the Sokoban dungeon's entry
// rewritten (install(), called by host.load()), so makemaz() loads "<id>" with no variant
// roll, and load_lua() runs the level's build(api) where "<id>.lua" would run (host.js
// ext_build_level, host.builderFor()).

const DUNGEON_PATH = "/dungeon.lua";

// the rows of a definition, its levels and conducts (API.md "export const definition")
const LEVEL_ID = [matches(/^[a-z][a-z0-9-]{1,31}$/), "must match /^[a-z][a-z0-9-]{1,31}$/"];
const DISPLAY = [text(1, 40), "must be 1 to 40 printable characters"];
const STATE = [matches(KEY), "must match /^[a-z][a-z0-9_]{1,31}$/"];
const DEFINITION = {
  id: LEVEL_ID,
  nativeRole: [oneOf(["sokoban"]), "must be sokoban, the branch this host replaces"],
  displayName: DISPLAY,
  "rulesName?": DISPLAY,
  "conducts?": [listOf(isObject, 0, 4), "must be at most four { state, text }"],
  direction: [oneOf(["up"]), 'must be "up" for a Sokoban replacement'],
  levels: [listOf(isObject, 1, 5), "must be one to five levels"],
};
const CONDUCT = { state: STATE, text: [text(1, 60), "must be 1 to 60 plain characters"], "...": OTHERS };
const WATER_NAME = {
  name: [matches(/^[a-z][a-z ]{0,29}$/), "must be 1 to 30 lowercase letters or spaces"],
  "area?": [(a) => listOf(Number.isInteger, 4, 4)(a) && a[0] >= 0 && a[0] <= a[2] && a[2] < 80 && a[1] >= 0 && a[1] <= a[3] && a[3] < 21, "must be [x1, y1, x2, y2] on the map"],
  "...": OTHERS,
};
const LEVEL = {
  id: LEVEL_ID,
  "displayName?": DISPLAY,
  completionState: STATE,
  "waterNames?": [listOf(isObject, 1, Infinity), "must be a nonempty list of { name, area? }"],
  "stashState?": STATE,
  "floatState?": STATE,
  "reflectionState?": STATE,
  build: [(v) => typeof v === "function", "must be the level's build function"],
};

/** The replacing branch of a game (host.game.branch): its checked definition and its levels. */
export class Branch {
  /** The definition checked (refusals name the module and the rule). */
  static check(listing, def) {
    const no = (rule) => refuse(listing.id, rule);
    fields(def, DEFINITION, no, "definition");
    if (listing.replaces !== null && listing.replaces !== def.nativeRole) no(`definition nativeRole differs from module.json replaces '${listing.replaces}'`);
    // completion states and conduct states distinct; each other state key distinct among its kind
    const keys = new Set();
    const unique = (kind, key) => {
      if (keys.has(`${kind}:${key}`)) no(`definition ${kind} ${key} is used twice`);
      keys.add(`${kind}:${key}`);
    };
    for (const c of def.conducts ?? []) unique("completionState", fields(c, CONDUCT, no, "definition conduct").state);
    for (const level of def.levels) {
      fields(level, LEVEL, no, `definition level ${JSON.stringify(level.id)}`);
      unique("level id", level.id);
      unique("completionState", level.completionState);
      for (const k of ["floatState", "stashState", "reflectionState"]) if (level[k] !== undefined) unique(k, level[k]);
      for (const w of level.waterNames ?? []) fields(w, WATER_NAME, no, `definition level ${level.id} waterNames entry`);
    }
    return def;
  }

  /** The `levels` export: { <native special level>: build }. */
  static checkLevels(listing, levels) {
    if (!levels || typeof levels !== "object") refuse(listing.id, "levels must be an object");
    for (const [name, build] of Object.entries(levels)) {
      if (!/^[A-Za-z0-9_-]{1,31}$/.test(name) || typeof build !== "function") refuse(listing.id, `levels.${name} is not a level builder`);
    }
    return { ...levels };
  }

  constructor(module) {
    this.module = module;
    this.def = module.definition;
    this.levels = this.def.levels;
  }

  /** The definition level whose id is `id`, or null. */
  level(id) {
    return this.levels.find((l) => l.id === id) ?? null;
  }

  /**
   * Name the dungeon init_dungeons() made for the branch by the definition's displayName:
   * every place the game prints a dungeon's dname then names it so (the wizard's listings,
   * #overview, ^X, the death line, the high-score list).  NetHack finds Sokoban by name only
   * while setting up the dungeon; a save still calls it "Sokoban" (state/FIELDS.md 4.1.1).
   */
  name() {
    put_string(svd.dungeons[sokoban_dnum()].dname, this.def.displayName.slice(0, 23)); // char dname[24]
    // the top level is sokoend_level, the role soko1 has in Sokoban (init_dungeons() found no soko1)
    assign_level(svd.dungeon_topology.d_sokoend_level, find_level(_(this.levels.at(-1).id)).dlevel);
  }

  /** dat/dungeon.lua's Sokoban dungeon, rewritten for this branch. */
  dungeonEntry() {
    const n = this.levels.length;
    const levels = this.levels.map((l, i) => `         { name = "${l.id}", base = ${n - i} },`).join("\n");
    return `{\n      name = "Sokoban",\n      base = ${n},\n      alignment = "neutral",\n      flags = { "mazelike" },\n      entry = -1,\n      levels = {\n${levels}\n      }\n   }`;
  }

  /**
   * Rewrite the installed dungeon description (before init_dungeons() reads it): the dungeon
   * table `{ name = "Sokoban", base = ...}` of dungeon.lua's top level (not a branch entry,
   * which has a chainlevel) replaced by dungeonEntry().
   */
  install(vfs) {
    const text = new TextDecoder("latin1").decode(vfs.readFile(DUNGEON_PATH));
    const m = /\{\s*name = "Sokoban",\s*base = /.exec(text);
    if (!m) throw new Error("ext: dungeon.lua has no dungeon Sokoban");
    let depth = 0, end = -1;
    for (let i = m.index; i < text.length && end < 0; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}" && --depth === 0) end = i;
    }
    if (end < 0) throw new Error("ext: dungeon.lua is not balanced");
    const out = text.slice(0, m.index) + this.dungeonEntry() + text.slice(end + 1);
    vfs.writeFile(DUNGEON_PATH, Uint8Array.from(out, (c) => c.charCodeAt(0)));
    for (const l of this.levels) {
      if (vfs.exists(`/${l.id}.lua`)) refuse(this.module.id, `level id ${l.id} names a native special level`);
    }
  }
}

/**
 * The definition.levels[].id of level `uz` (default: the hero's), the `level` of hook
 * payloads and hero(); null outside the replaced branch.  Not a Livesnap "level:<ledger>" id.
 */
export function branchLevelId(host, uz = u.uz) {
  const branch = host.game?.branch;
  if (!branch || !In_sokoban(uz)) return null;
  return branch.levels[branch.levels.length - uz.dlevel]?.id ?? null;
}

/** The d_level a branch level id or (api.transfer only) a "dungeon:<dnum>:<dlevel>" place names (TypeError otherwise). */
export function levelOf(host, place, label = "api.transfer") {
  const branch = host.game.branch;
  const level = typeof place === "string" && branch?.level(place);
  if (level) return { dnum: sokoban_dnum(), dlevel: branch.levels.length - branch.levels.indexOf(level) };
  const m = label === "api.transfer" && typeof place === "string" && /^dungeon:(\d+):(\d+)$/.exec(place);
  if (m) {
    const dnum = Number(m[1]), dlevel = Number(m[2]);
    if (dnum < svn.n_dgns && dlevel >= 1 && dlevel <= svd.dungeons[dnum].num_dunlevs) return { dnum, dlevel };
  }
  throw new TypeError(`${label}: no level ${JSON.stringify(place)}`);
}
