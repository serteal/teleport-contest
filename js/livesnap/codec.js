// livesnap/codec.js - the machinery Livesnap's tables run on: the kit binding, the game's state by
// name, the table and codec definitions, registry enumerations and schema defaults, and the two
// value encodings shared by many records (display glyphs and map squares).  The record tables are
// tables.js; the session record, export and import are index.js.
//
// Sections (in file order):
//   (kit.js)       KIT: the kit's registry and schema (phase2/state), handed over by
//                  phase2-adapter.mjs (useKit()) before any game; read lazily, never at module load
//   engine         G (every C global by member name), staticCell()/staticToSet() (function and
//                  file statics by runtime key), mem()/allocView()/link()/chain() (heap helpers)
//   message moves  trackMessageMoves()/messageMove()/setMessageMove(): MessageEntry.move
//   tables         T(), rows(), exportRec(), importRec(): one table read both ways
//   codecs         I L B NOT STR K XY R ARR val fn INV (generic), E LIST BITS (enumerations)
//   registry       enumOf(), useAddedTypes(): enumeration keys by C number, module-added types
//   schema         expandDefaults(), typed(), keysOf(): what the schema says about a field
//   inverse        inverse(): a decoder from an encoder over a finite domain
//   glyphs         glyphRecord()/glyphNumber(): display glyph numbers <-> glyph records
//   map squares    flagState()/flagBits(), squareState()/setSquare(), amask <-> alignment
//
// Facts at a glance:
// - A table is a list of rows [wire field, C member path, codec]; exportRec() and importRec() run
//   the same rows, so every mapping is written once for both directions.
// - A row written as a word "wire=member" (or "wire" when the member has the same name) takes its
//   codec from the wire field's type in the kit schema (typed()): int64 -> decimal string,
//   integer, boolean, string, registry enumeration, or an enumeration listed in the schema in C order.
// - A C member path is dotted ("uevent.minor_oracle"), comma-joined for multi-member codecs
//   ("ux,uy"), or "" for a codec that works on the whole view.
// - A codec get() returning undefined leaves the field out of the record (a state the record
//   does not have); import passes whatever the record holds, undefined for a missing field.
// - Enumeration keys come from the kit registry (by cIndex, cValue or row position); types added
//   by extension modules are keyed "mod:<content id>" (FIELDS.md 4.1.1, useAddedTypes()).
// - Elided defaults are put back on import by expandDefaults() from the schema's
//   x-livesnap-default / default members; a field the schema does not know is copied as is.
// - The game's globals live in the decl.h instance structs (gc, svm, ...); G finds a name in
//   whichever one holds it, so tables name C globals by member name only.
// - Function and file statics (rnd.c rnglist, artifact.c artiexist) are found by their runtime key;
//   a function static not yet made is made on import (staticToSet()) with the type its C declares.
// - The tty keeps no move per message: trackMessageMoves() wraps the tty's message procedures and
//   keeps the moves in a heap static, so snapshots and undo carry them.
// - A glyph number is an offset into one of display.h's ranges, each range one arm of the glyph
//   record; glyphNumber() is glyphRecord() inverted over every glyph number.
// - A map square's rm.flags means different things per terrain (rm.h); bits the terrain does not
//   name are kept as terrainTransitionResidue, so every square reads back exactly.

import * as decl from "../src/decl.js";
import { alloc } from "../src/alloc.js";
import { MAX_MSG_HISTORY } from "../src/global.h.js";
import * as RM from "../src/rm.h.js";
import { AM_MASK, AM_SANCTUM, AM_SHRINE } from "../src/align.h.js";
import { ROOMOFFSET } from "../src/mkroom.h.js";
import * as D from "../src/display.h.js";
import { S_altar, S_arrow_trap, S_digbeam, S_expl_tl, S_grave, S_ndoor, S_sw_tl, S_vbeam, S_vwall } from "../src/defsym.h.js";
import { NUMMONS } from "../src/monsters.h.js";
import { NUM_OBJECTS } from "../src/objects.h.js";
import { tty_procs, wins } from "../win/tty/wintty.js";
import { long } from "../rt/ctypes.js";
import { chars, memset } from "../rt/heap.js";
import { static_array, static_entries, static_var } from "../rt/locals.js";
import { js_string, put_string } from "../rt/strings.js";
import { addr, cell, view } from "../rt/struct.js";
import { KIT } from "./kit.js";
export { KIT };

/** Throw a Livesnap error (export or import cannot go on). */
export const fail = (message) => { throw new Error("livesnap: " + message); };
/** x, or a Livesnap error when it is undefined (a C value or key with no counterpart). */
const known = (x, message) => (x !== undefined ? x : fail(message));

// ---- engine: the game's state by name ------------------------------------------------------------

const INSTANCES = Object.entries(decl).filter(([k]) => /^(g|sv)[a-z]$/.test(k)).map(([, v]) => v);
const owner = new Map();
function holder(name) {
  if (!owner.has(name)) owner.set(name, INSTANCES.find((s) => Object.hasOwn(s.constructor.fields, name)) ?? decl[name] ?? null);
  return owner.get(name);
}
/** Every C global by name: G.moves, G.toplines (a char array's address), G.uwep. */
export const G = new Proxy({}, {
  get(_, k) {
    const h = holder(k);
    return h === null ? globalThis[k] : h === decl[k] ? h : h[k];
  },
  set(_, k, v) {
    const h = holder(k);
    if (h === null) globalThis[k] = v;
    else h[k] = v;
    return true;
  },
});

/**
 * Address of the runtime-owned static `key` ("rnglist", "movebubbles.up"); 0 if absent.  Not
 * cached: a static first made during a run that a snapshot rewinds is made again elsewhere.
 */
export const staticAddr = (key) => static_entries().find((e) => e.key === key)?.addr ?? 0;
/** A scalar static as a cell (x[0]), or null when this engine has none of that name. */
export const staticCell = (key, type) => { const a = staticAddr(key); return a ? cell(type, a) : null; };
/**
 * A function static to write (import): made now when its function has not run yet in this
 * game, with the type its function declares (it then finds this one, and keeps its value).
 */
export const staticToSet = (key, type) => staticCell(key, type) ?? static_var(key, type, 0); // (each of these starts at 0)

/** n bytes of the game's heap (its alloc()), as an address. */
export const mem = (n) => addr(alloc(n));
/** A string copied to the game's heap (0 for null). */
export const heapString = (s) => (s == null ? 0 : put_string(mem(s.length + 1), s));
/** A C string as a JS string (null for a null pointer). */
export const cstr = (a) => (a ? js_string(a) : null);
/** n zeroed structs of class cls on the game's heap, as a view of the first. */
export const allocView = (cls, n = 1) => { const a = mem(cls.size * n); memset(a, 0, cls.size * n); return view(cls, a); };
/** Element i of a struct array starting at view (or address) a. */
export const nth = (cls, a, i) => view(cls, (typeof a === "number" ? a : a._a) + i * cls.size);
/** Views linked in list order through member `next`; the first, or null. */
export function link(list, next) {
  list.forEach((e, i) => { e[next] = list[i + 1] ?? null; });
  return list[0] ?? null;
}
/** The views of a chain from `head`, following member `next` (or a function of the view). */
export function chain(head, next) {
  const out = [];
  for (let e = head; e; e = typeof next === "function" ? next(e) : e[next]) out.push(e);
  return out;
}
/** The number at the end of a wire id ("monster:12" -> 12). */
export const num = (id) => +id.slice(id.lastIndexOf(":") + 1);
export const monId = (m) => `monster:${m.m_id}`;
export const objId = (o) => `object:${o.o_id}`;

// ---- message moves: the move on which each message line started (MessageEntry.move) -------------
// When a tty call starts a new top line (remember_topl() moved the old one into the history ring,
// or the empty top line got text), the old line's move goes with it to its ring slot and the new
// line gets the current move; a prompt's line and a line put by putmsghistory() get none.

// moves + 1 of history slot i (i < MAX_MSG_HISTORY) and of the pending line; 0: none (looked up
// at each use, as emitted code looks up its statics: a new game allocates it again)
const messageMoves = () => static_array("livesnap.message_moves", long, MAX_MSG_HISTORY + 1);
const PENDING = MAX_MSG_HISTORY;
// one wrapper per procedure for the life of the process (the same function-table entry in
// every game, so heap images of two games compare equal)
const wrappers = new Map(); // tty procedure -> its wrapper
let inside = false; // a tracked call is running (yn_function's prompt is put by its own putstr)
const now = () => G.moves + 1;
function tracked(f, lineMove) {
  if (wrappers.has(f)) return wrappers.get(f);
  const w = (...args) => {
    const cw = G.WIN_MESSAGE >= 0 ? wins[G.WIN_MESSAGE] : null;
    if (inside || !cw || (lineMove === now && args[0] !== G.WIN_MESSAGE)) return f(...args);
    const slot = cw.maxrow, had = chars[G.toplines] !== 0;
    let r;
    inside = true;
    try {
      r = f(...args);
    } finally {
      inside = false;
    }
    if (cw.maxrow !== slot) {
      const m = messageMoves();
      m[slot] = m[PENDING];
      m[PENDING] = lineMove();
    } else if (!had && chars[G.toplines]) messageMoves()[PENDING] = lineMove();
    return r;
  };
  wrappers.set(f, w);
  return w;
}
/** Wrap the tty's message procedures (session.js, before each game: windowprocs is copied from them). */
export function trackMessageMoves() {
  for (const [name, lineMove] of [["win_putstr", now], ["win_yn_function", () => 0], ["win_getlin", () => 0], ["win_putmsghistory", () => 0]]) {
    const f = tty_procs[name];
    if (![...wrappers.values()].includes(f)) tty_procs[name] = tracked(f, lineMove);
  }
}
/** The move of history slot i (-1: the pending line), as an int64 string, or null. */
export function messageMove(i) {
  const m = messageMoves()[i < 0 ? PENDING : i];
  return m ? String(m - 1) : null;
}
/** Set the move of history slot i (-1: the pending line) from an int64 string or null (import). */
export const setMessageMove = (i, move) => { messageMoves()[i < 0 ? PENDING : i] = move == null ? 0 : +move + 1; };

// ---- tables ----------------------------------------------------------------------------------------
// A record is described once, as rows [wire field, C member, codec]:
//     T([["base", "uluck", I], ["carriedBonus", "moreluck", I]])  ==  T(["base=uluck carriedBonus=moreluck"])
// A codec has get(view, paths, ctx) -> wire value and set(view, paths, wire, ctx).  `ctx` is the
// context index.js builds for one bundle (level ids, references, the part being written, import's
// deferred links); its members are listed at exportContext() / importContext().

const split = (p) => (p === "" ? [] : p.split("."));
/** The member of view v at pre-split path p (["uevent", "minor_oracle"]); wr() sets it. */
export function rd(v, p) {
  for (let i = 0; i < p.length; i++) v = v[p[i]];
  return v;
}
export function wr(v, p, x) {
  const n = p.length - 1;
  for (let i = 0; i < n; i++) v = v[p[i]];
  v[p[n]] = x;
}

/**
 * A table: rows [wire, path, codec] with the path pre-split ("a.b,c" -> [["a","b"],["c"]]); a row
 * [wire, codec] has the path "" (its codec works on the whole view, or on globals).  A string
 * entry lists rows whose codec is their field's schema type: "hitPoints=mhp level=m_lev" ("wire"
 * alone: the member has the same name).
 */
export function T(list) {
  return list.flatMap((r) => (typeof r === "string"
    ? r.trim().split(/\s+/).map((word) => { const [w, m = w] = word.split("="); return [w, [split(m)], typed(w)]; })
    : [r[2] ? [r[0], r[1].split(",").map(split), r[2]] : [r[0], [[]], r[1]]]));
}
/** Rows of one codec from "wire=member" words, each member between `prefix` and `suffix`: rows("canSee=mcansee female", B). */
export const rows = (words, c, prefix = "", suffix = "") => words.trim().split(/\s+/).map((w) => {
  const [wire, member = wire] = w.split("=");
  return [wire, prefix + member + suffix, c];
});

/** The wire record of a struct view by a table. */
export function exportRec(v, table, ctx) {
  const o = {};
  for (const [w, p, c] of table) {
    const x = c.get(v, p, ctx);
    if (x !== undefined) o[w] = x; // undefined: a field the record's state does not have
  }
  return o;
}
/** Fill a struct view from a wire record by the same table. */
export function importRec(v, table, rec, ctx) {
  for (const [w, p, c] of table) c.set(v, p, rec[w], ctx);
}

// ---- codecs ------------------------------------------------------------------------------------------
//   I int as is            L int64 as a decimal string     B nonzero as true    NOT !B
//   STR char array/pointer as a string    K(k) constant k, nothing in C (import ignores it)
//   XY two members as [x, y]              R(table) a nested struct as its own record
//   ARR(n, enc, dec) elements 0..n-1      E(name, by, none) registry enumeration key
//   LIST(keys, none) key at C index       BITS(pairs) bit set as a list of keys
//   val(enc, dec) one member              fn(get, set) any members, or the whole view
//   INV(enc, domain) one member, decoded by enc's inverse over a finite domain
//   OUT(get) export only (import derives the member elsewhere or not at all)

/** A codec over one member: enc(C value) -> wire, dec(wire) -> C value. */
export const val = (enc, dec) => ({
  get: (v, [p], ctx) => enc(rd(v, p), ctx),
  set: (v, [p], x, ctx) => wr(v, p, dec(x, ctx)),
});
/** A codec over the members themselves (several paths, or the whole view). */
export const fn = (get, set) => ({ get, set });
/** A codec written by export only. */
export const OUT = (get) => fn(get, () => {});
/** A codec over one member written one way: enc, decoded by its inverse() over `domain`. */
export const INV = (enc, domain) => val(enc, inverse(enc, domain));

const same = (x) => x;
export const I = val(same, same);
export const L = val(String, Number); // int64 as a decimal string
export const B = val((x) => !!x, (x) => (x ? 1 : 0));
export const NOT = val((x) => !x, (x) => (x ? 0 : 1)); // a wire boolean that negates the C one
export const STR = fn((v, [p]) => js_string(rd(v, p)), (v, [p], s) => put_string(rd(v, p), s ?? ""));
/** Fixed value on the wire, nothing in C (import ignores it). */
export const K = (k) => OUT(() => k);
/** A coordinate [x, y] from two members. */
export const XY = fn(
  (v, [x, y]) => [rd(v, x), rd(v, y)],
  (v, [x, y], c) => { wr(v, x, c[0]); wr(v, y, c[1]); },
);
/** Nested record: the member is a struct view, described by its own table. */
export const R = (table) => fn(
  (v, [p], ctx) => exportRec(rd(v, p), table, ctx),
  (v, [p], rec, ctx) => importRec(rd(v, p), table, rec ?? {}, ctx),
);
/** The elements 0..n-1 of an indexable member, each through enc/dec. */
export const ARR = (n, enc = same, dec = same) => fn(
  (v, [p]) => { const a = rd(v, p); return Array.from({ length: n }, (_, i) => enc(a[i])); },
  (v, [p], xs) => { const a = rd(v, p); for (let i = 0; i < n; i++) a[i] = dec(xs[i]); },
);

// ---- registry enumerations -----------------------------------------------------------------------

const enums = new Map();
// the extension modules' added types of the game being saved or restored (FIELDS.md "Added
// types"): { monster, object, artifact } lists of { index, id, like }, keyed "mod:<content id>"
let added = { monster: [], object: [], artifact: [] };
/** Use host.game.types (or none) for this export or import; index.js calls it first. */
export function useAddedTypes(types) {
  added = { monster: types?.monsters ?? [], object: types?.objects ?? [], artifact: types?.artifacts ?? [] };
}
const addedRow = (name, c) => added[name]?.find((x) => x.index === c);
const addedKey = (name, c) => { const t = addedRow(name, c); return t && `mod:${t.id}`; };
/** How many types of enumeration `name` the modules added. */
export const addedCount = (name) => added[name]?.length ?? 0;
/** The type an added type is like (its record shape and defaults), else `c` itself. */
export const likeOf = (name, c) => addedRow(name, c)?.like ?? c;
/**
 * Registry enumeration `name` keyed by its C number: `by` is "cIndex" or "cValue" (default:
 * whichever the rows carry, else the row position).  { key(c), code(key), rows, keys }.
 */
export function enumOf(name, by) {
  const id = name + ":" + (by ?? "");
  if (!enums.has(id)) {
    const list = KIT.registry.enums[name], byC = new Map(), byK = new Map();
    list.forEach((r, i) => {
      const c = by ? r[by] : r.cIndex ?? r.cValue ?? i;
      byC.set(c, r.key);
      byK.set(r.key, c);
    });
    enums.set(id, {
      // the registry's rows, then the added types' ({ key, cIndex } only)
      get rows() {
        return added[name]?.length ? list.concat(added[name].map((x) => ({ key: `mod:${x.id}`, cIndex: x.index }))) : list;
      },
      keys: list.map((r) => r.key),
      key: (c) => known(byC.get(c) ?? addedKey(name, c), `no ${name} key for C value ${c}`),
      code: (k) => known(byK.get(k) ?? added[name]?.find((x) => `mod:${x.id}` === k)?.index, `unknown ${name} key ${JSON.stringify(k)}`),
    });
  }
  return enums.get(id);
}
/** Enumeration codec; `none` is the C value written as null (NON_PM, 0, ...), if any. */
export const E = (name, by, none) => {
  const e = enumOf(name, by);
  return val((c) => (none !== undefined && c === none ? null : e.key(c)), (k) => (none !== undefined && k == null ? none : e.code(k)));
};
/** An enumeration given as a plain list of keys indexed by C value. */
export const LIST = (keys, none) =>
  val((c) => (none !== undefined && c === none ? null : known(keys[c], `no key for C value ${c} in [${keys}]`)), (k) => (k == null ? none : keys.indexOf(k)));
/** Bit set <-> ordered key list (pairs [key, bit] in wire order). */
export const bitsKeys = (bits, pairs) => pairs.filter(([, b]) => (bits & b) !== 0).map(([k]) => k);
export const keysBits = (keys, pairs) => pairs.reduce((m, [k, b]) => (keys?.includes(k) ? m | b : m), 0);
export const BITS = (pairs) => val((b) => bitsKeys(b, pairs), (ks) => keysBits(ks, pairs));
/** [key, cValue] pairs of a registry bit-flag enumeration. */
export const flagPairs = (name) => KIT.registry.enums[name].map((r) => [r.key, r.cValue]);

// ---- schema: defaults, field types, enumerations -------------------------------------------------

const resolved = new WeakMap(); // (schema nodes never change)
function resolve(node) {
  if (!node || typeof node !== "object") return node;
  if (resolved.has(node)) return resolved.get(node);
  let n = node;
  const extra = [];
  while (n?.$ref?.startsWith("#/$defs/")) {
    const { $ref, ...rest } = n;
    if (Object.keys(rest).length) extra.push(rest);
    n = KIT.schema.$defs[$ref.slice(8)];
  }
  const r = extra.length ? Object.assign({}, n, ...extra.reverse()) : n;
  resolved.set(node, r);
  return r;
}
function typeMatches(x, t) {
  if (t === "null") return x === null;
  if (t === "array") return Array.isArray(x);
  if (t === "object") return x !== null && typeof x === "object" && !Array.isArray(x);
  if (t === "integer") return Number.isInteger(x);
  return typeof x === t;
}
// the arm of a oneOf/anyOf a value belongs to, by its type and its discriminating constants and
// enumerations (an object's type selects its type-conditioned fields, a monster's placement its
// migration fields), as the kit's canonical form picks it
const keyed = new WeakMap();
/** { k, arms }: the property whose enum/const values tell the object arms apart (value -> arm), or null. */
function discriminator(n, arms) {
  if (!keyed.has(n)) {
    const rs = arms.map(resolve), values = (a, k) => { const p = resolve(a.properties?.[k]); return p?.enum ?? (p && "const" in p ? [p.const] : null); };
    const k = Object.keys(rs[0].properties ?? {}).find((k) => {
      const vs = rs.map((a) => values(a, k));
      return vs.every(Boolean) && new Set(vs.flat()).size === vs.flat().length; // (disjoint)
    });
    keyed.set(n, k ? { k, arms: new Map(rs.flatMap((a) => values(a, k).map((v) => [v, a]))) } : null);
  }
  return keyed.get(n);
}
function arm(x, node) {
  let n = resolve(node);
  while (n && (n.oneOf || n.anyOf)) {
    const arms = n.oneOf ?? n.anyOf, d = x && typeof x === "object" && !Array.isArray(x) ? discriminator(n, arms) : null;
    n = d?.arms.get(x[d.k]) ?? resolve(arms.find((a0) => {
      const a = resolve(a0);
      if (a.type && ![a.type].flat().some((t) => typeMatches(x, t))) return false;
      if (a.const !== undefined && a.const !== x) return false;
      if (x && typeof x === "object" && a.properties) {
        for (const [k, p0] of Object.entries(a.properties)) {
          const p = resolve(p0);
          if (Object.hasOwn(x, k) && p.const !== undefined && p.const !== x[k]) return false;
          if (a.required?.includes(k) && !Object.hasOwn(x, k)) return false;
        }
      }
      return true;
    }) ?? arms[0]);
  }
  return n;
}
/** A copy of wire value x (of schema node `node`, e.g. "globalDocument") with every elided default. */
export function expandDefaults(x, node) {
  const n = arm(x, typeof node === "string" ? KIT.schema.$defs[node] : node);
  if (Array.isArray(x)) return n?.items ? x.map((y) => expandDefaults(y, n.items)) : x;
  if (x === null || typeof x !== "object") return x;
  const out = {}, props = n?.properties ?? {}, ap = n?.additionalProperties;
  for (const [k, p] of Object.entries(props)) {
    if (Object.hasOwn(x, k)) out[k] = expandDefaults(x[k], p);
    else if (p["x-livesnap-default"]) out[k] = structuredClone(p.default);
  }
  for (const [k, y] of Object.entries(x)) if (!Object.hasOwn(props, k)) out[k] = ap && typeof ap === "object" ? expandDefaults(y, ap) : y;
  return out;
}

let types = null; // field name -> its type names, over every record of the schema
// the one type the schema gives field `name` wherever it occurs: "L", "I", "B", "STR", a registry
// enumeration "enum_<name>", or the JSON of an enumeration the schema lists itself
function fieldType(name) {
  if (!types) {
    types = new Map();
    const codec = (p) => {
      const r = p?.$ref?.slice(8);
      if (r === "int64") return "L";
      if (r?.startsWith("enum_")) return r;
      const keys = p?.enum ?? (p?.anyOf?.[1]?.type === "null" ? p.anyOf[0].enum : null); // (nullable: null is not a key)
      if (keys) return JSON.stringify(keys);
      return { integer: "I", boolean: "B", string: "STR" }[p?.type] ?? "-";
    };
    (function walk(n) {
      if (!n || typeof n !== "object") return;
      if (n.properties && !n.properties.type?.type) for (const [k, p] of Object.entries(n.properties)) (types.get(k) ?? types.set(k, new Set()).get(k)).add(codec(p));
      Object.values(n).forEach(walk);
    })(KIT.schema.$defs);
  }
  const t = [...(types.get(name) ?? [])];
  if (t.length !== 1 || t[0] === "-") fail(`field ${name} has no single schema type (${t})`);
  return t[0];
}
/**
 * The codec of wire field `name` from its schema type: int64 L, integer I, boolean B, string STR,
 * registry enumeration E, or LIST of an enumeration the schema lists itself, whose keys are then
 * in C order.
 */
export function typed(name) {
  const t = fieldType(name);
  return { L, I, B, STR }[t] ?? (t[0] === "[" ? LIST(JSON.parse(t)) : E(t.slice(5)));
}
/** The keys the schema lists for field `field` (of record `def` when the name is used elsewhere too). */
export function keysOf(field, def) {
  if (!def) return JSON.parse(fieldType(field));
  const p = KIT.schema.$defs[def].properties[field];
  return p.enum ?? p.anyOf[0].enum;
}
/** The schema default of field `field` of record `def`. */
export const defaultOf = (def, field) => KIT.schema.$defs[def].properties[field].default;

// ---- inverse ---------------------------------------------------------------------------------------

/** A wire value as a key, top-level fields limited to `fields`, nulls, falses and zeros left out (elided defaults). */
const key = (x, fields) => JSON.stringify(x, (k, v) => (v && typeof v === "object" && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().filter((n) => v[n] !== null && v[n] !== false && v[n] !== 0 && (v !== x || fields.has(n))).map((n) => [n, v[n]])) : v));
/**
 * The inverse of encoder f over a finite domain (a list, a function making it, or the numbers 0..n-1): the decoder that
 * gives back the first domain value f encodes as the wire value (its fields f writes), so a
 * mapping is written one way.
 */
export function inverse(f, domain) {
  let values = null;
  const fields = new Set();
  return (x) => {
    if (!values) {
      values = new Map();
      const all = typeof domain === "number" ? [...Array(domain).keys()] : typeof domain === "function" ? domain() : domain;
      for (const d of all) for (const n in f(d)) fields.add(n);
      for (const d of [...all].reverse()) values.set(key(f(d), fields), d);
    }
    return known(values.get(key(x, fields)), `nothing encodes as ${JSON.stringify(x)}`);
  };
}

// ---- glyphs: display glyph numbers <-> RememberedGlyph / DrawnGlyph (FIELDS.md 5.1, 14) ------------

const WALL_SETS = ["main", "Mines", "Gehennom", "Fort Ludios", "Sokoban"];
const WALLS = D.GLYPH_CMAP_MINES_OFF - D.GLYPH_CMAP_MAIN_OFF;
const ALTARS = ["unaligned", "chaotic", "neutral", "lawful", null]; // altar_unaligned..altar_other
const GENDER = ["male", "female"];
const PRESENTATION = ["normal", "pet", "detected", "ridden"];
// [first glyph, presentation] for the four male/female monster ranges
const MONSTER_RANGES = [[D.GLYPH_MON_OFF, 0], [D.GLYPH_PET_OFF, 1], [D.GLYPH_DETECT_OFF, 2], [D.GLYPH_RIDDEN_OFF, 3]];
// [first glyph, pile top] for objects, corpses and male/female statues
const OBJECT_RANGES = [
  [D.GLYPH_OBJ_OFF, D.GLYPH_BODY_OFF, D.GLYPH_STATUE_OFF, false],
  [D.GLYPH_OBJ_PILETOP_OFF, D.GLYPH_BODY_PILETOP_OFF, D.GLYPH_STATUE_MALE_PILETOP_OFF, true],
];
const terrain = (sym, wallSet = null, altarAlignment = null) => ({ kind: "terrain", symbol: enumOf("mapSymbol").key(sym), wallSet, altarAlignment });
const within = (g, lo, n) => g >= lo && g < lo + n;
const mon = (i) => enumOf("monster").key(i);
let appearances = null; // objects[] slot -> key of the appearance-only slots
/** The key of objects[] slot i when it is an appearance-only slot, else undefined. */
export const appearanceKey = (i) => (appearances ??= new Map(enumOf("objectAppearance").rows.map((r) => [r.cIndex, r.key]))).get(i);
/** The record of glyph number g (a map square's memory, or what the map window draws). */
export function glyphRecord(g) {
  if (g === D.GLYPH_UNEXPLORED || g === D.NO_GLYPH) return { kind: "unexplored" };
  if (g === D.GLYPH_NOTHING) return { kind: "nothing" };
  if (g === D.GLYPH_INVISIBLE) return { kind: "invisible monster" };
  for (const [lo, p] of MONSTER_RANGES) {
    if (within(g, lo, 2 * NUMMONS)) return { kind: "monster", species: mon((g - lo) % NUMMONS), gender: GENDER[((g - lo) / NUMMONS) | 0], presentation: PRESENTATION[p] };
  }
  for (const [obj, body, statue, pileTop] of OBJECT_RANGES) {
    if (within(g, obj, NUM_OBJECTS)) {
      const a = appearanceKey(g - obj);
      return { kind: "object", detail: a ? { kind: "appearance", appearance: a } : { kind: "object", object: enumOf("object").key(g - obj) }, pileTop };
    }
    if (within(g, body, NUMMONS)) return { kind: "object", detail: { kind: "corpse", species: mon(g - body) }, pileTop };
    if (within(g, statue, 2 * NUMMONS)) {
      return { kind: "object", detail: { kind: "statue", species: mon((g - statue) % NUMMONS), gender: GENDER[((g - statue) / NUMMONS) | 0] }, pileTop };
    }
  }
  if (g === D.GLYPH_CMAP_STONE_OFF) return terrain(0);
  if (within(g, D.GLYPH_CMAP_MAIN_OFF, 5 * WALLS)) {
    const i = g - D.GLYPH_CMAP_MAIN_OFF;
    return terrain(S_vwall + (i % WALLS), WALL_SETS[(i / WALLS) | 0]);
  }
  if (within(g, D.GLYPH_CMAP_A_OFF, S_altar - S_ndoor)) return terrain(S_ndoor + g - D.GLYPH_CMAP_A_OFF);
  if (within(g, D.GLYPH_ALTAR_OFF, 5)) return terrain(S_altar, null, ALTARS[g - D.GLYPH_ALTAR_OFF]);
  if (within(g, D.GLYPH_CMAP_B_OFF, S_arrow_trap - S_grave)) return terrain(S_grave + g - D.GLYPH_CMAP_B_OFF);
  if (g >= D.GLYPH_TRAP_OFF && g < D.GLYPH_ZAP_OFF) return { kind: "trap", trap: enumOf("trap").key(g - D.GLYPH_TRAP_OFF + 1) };
  if (g >= D.GLYPH_ZAP_OFF && g < D.GLYPH_CMAP_C_OFF) return terrain(S_vbeam + ((g - D.GLYPH_ZAP_OFF) & 3));
  if (g >= D.GLYPH_CMAP_C_OFF && g < D.GLYPH_SWALLOW_OFF) return terrain(S_digbeam + g - D.GLYPH_CMAP_C_OFF);
  if (g >= D.GLYPH_SWALLOW_OFF && g < D.GLYPH_EXPLODE_OFF) {
    const i = g - D.GLYPH_SWALLOW_OFF;
    return { kind: "swallow", species: mon(i >> 3), symbol: enumOf("mapSymbol").key(S_sw_tl + (i & 7)) };
  }
  if (g >= D.GLYPH_EXPLODE_OFF && g < D.GLYPH_WARNING_OFF) return terrain(S_expl_tl + ((g - D.GLYPH_EXPLODE_OFF) % 9));
  if (within(g, D.GLYPH_WARNING_OFF, 6)) return { kind: "warning", level: g - D.GLYPH_WARNING_OFF };
  fail(`glyph ${g} has no record`);
}
/** The glyph number of a record (glyphRecord() inverted over every glyph number). */
export const glyphNumber = inverse(glyphRecord, D.MAX_GLYPH);

// ---- map squares: struct rm <-> MapColumns / TerrainFlagState (FIELDS.md 8.2, 9.8) -----------------
// NetHack keeps a terrain's door/wall/altar/... state in the 5-bit rm.flags; which bits mean what
// depends on the terrain (rm.h's table), and the bits the terrain does not name are kept as
// terrainTransitionResidue.

const AMASK = { 0: "unaligned", 1: "chaotic", 2: "neutral", 4: "lawful" };
/** An alignment mask (align.h AM_*: 0 unaligned, 1 chaotic, 2 neutral, 4 lawful) as its key, and back. */
export const amaskAlignment = (m) => AMASK[m & AM_MASK];
export const alignmentAmask = inverse(amaskAlignment, [0, 1, 2, 4]);

// Each terrain group: [named bits, flags -> fields] (flagBits() is its inverse).  Bit flags
// become booleans ([field, bit] pairs) unless a group decodes them itself.
const bitFields = (pairs) => [
  pairs.reduce((m, [, b]) => m | b, 0),
  (f) => Object.fromEntries(pairs.filter(([, b]) => f & b).map(([k]) => [k, true])),
];
const DOOR_STATES = [[0, "doorway"], [RM.D_BROKEN, "broken"], [RM.D_ISOPEN, "open"], [RM.D_CLOSED, "closed"], [RM.D_LOCKED, "locked"]];
const DB_DIRS = ["north", "south", "east", "west"];
const DB_UNDER = { [RM.DB_MOAT]: "moat", [RM.DB_LAVA]: "lava", [RM.DB_ICE]: "ice", [RM.DB_FLOOR]: "floor" };
const WALL_BITS = [["wallNonDiggable", RM.W_NONDIGGABLE], ["wallNonPassable", RM.W_NONPASSWALL]];
const GROUPS = {
  wall: [0x1f, (f) => ({ wallMode: f & RM.WM_MASK, ...bitFields(WALL_BITS)[1](f) })],
  sdoor: [0x1f, (f) => ({ wallMode: f & RM.WM_MASK, doorState: f & RM.D_LOCKED ? "locked" : null, doorTrapped: !!(f & RM.D_TRAPPED) })],
  door: [0x1f, (f) => ({ doorState: DOOR_STATES.find(([b]) => b === (f & 0x0f))?.[1] ?? null, doorTrapped: !!(f & RM.D_TRAPPED) })],
  drawbridge: [0x1f, (f) => ({ drawbridgeDirection: DB_DIRS[f & RM.DB_DIR], drawbridgeSubstrate: DB_UNDER[f & RM.DB_UNDER] })],
  altar: [0x1f, (f) => ({ altarAlignment: amaskAlignment(f), altarShrine: !!(f & AM_SHRINE), altarSanctum: !!(f & AM_SANCTUM) })],
  stone: bitFields(WALL_BITS),
  tree: bitFields([["treeLooted", RM.TREE_LOOTED], ["treeSwarmReleased", RM.TREE_SWARM], ...WALL_BITS]),
  sink: bitFields([["sinkLootedPudding", RM.S_LPUDDING], ["sinkLootedDishwasher", RM.S_LDWASHER], ["sinkLootedRing", RM.S_LRING]]),
  fountain: bitFields([["fountainLooted", RM.F_LOOTED], ["fountainWarned", RM.F_WARNED]]),
  ladder: [3, (f) => ({ ladderDirection: f & RM.LA_UP ? "up" : f & RM.LA_DOWN ? "down" : null })],
  ice: [RM.ICED_POOL | RM.ICED_MOAT, (f) => ({ iceOrigin: f & RM.ICED_POOL ? "pool" : f & RM.ICED_MOAT ? "moat" : null })],
  throne: bitFields([["throneLooted", RM.T_LOOTED]]),
  grave: bitFields([["graveEmpty", 1]]),
  other: [0, () => ({})],
};
const GROUP_OF = {
  [RM.SDOOR]: "sdoor", [RM.STONE]: "stone", [RM.IRONBARS]: "stone", [RM.DOOR]: "door", [RM.DRAWBRIDGE_UP]: "drawbridge",
  [RM.DRAWBRIDGE_DOWN]: "drawbridge", [RM.ALTAR]: "altar", [RM.TREE]: "tree", [RM.SINK]: "sink", [RM.FOUNTAIN]: "fountain",
  [RM.LADDER]: "ladder", [RM.ICE]: "ice", [RM.THRONE]: "throne", [RM.GRAVE]: "grave",
};
const isWall = (t) => t >= RM.VWALL && t <= RM.DBWALL;
const group = (typ) => GROUPS[typ !== RM.SDOOR && isWall(typ) ? "wall" : GROUP_OF[typ] ?? "other"];

/** TerrainFlagState of terrain typ with rm.flags f (only the non-neutral fields). */
function flagState(typ, f) {
  const [mask, decode] = group(typ);
  const s = { terrain: enumOf("terrain").key(typ), ...decode(f & mask) };
  if (f & ~mask) s.terrainTransitionResidue = f & ~mask;
  return s;
}
/** [typ, rm.flags] of a TerrainFlagState (flagState() inverted over every terrain and flag bits). */
const flagBits = inverse(([typ, f]) => flagState(typ, f), () => enumOf("terrain").rows.flatMap((r) => Array.from({ length: 32 }, (_, f) => [r.cIndex, f])));
/** A codec over two members (terrain type, rm.flags) as a TerrainFlagState. */
export const TERRAIN_STATE = (typ, flags) => fn((v) => flagState(v[typ], v[flags]), (v, _, s) => { [v[typ], v[flags]] = flagBits(s); });

const oriented = (t) => isWall(t) || [RM.SDOOR, RM.DOOR, RM.IRONBARS, RM.DRAWBRIDGE_UP, RM.DRAWBRIDGE_DOWN].includes(t);
const SHARED = { 1: "diagonal neighbors", 2: "all neighbors" };
/** Every semantic field of square `rm` that is not neutral (MapColumns defaults elided). */
export function squareState(rm) {
  const t = rm.typ, s = flagState(t, rm.flags);
  if (rm.horizontal) {
    if (t === RM.FOUNTAIN) s.fountainBlessed = true;
    else if (t === RM.GRAVE) s.graveDisturbed = true;
    else s.orientation = "horizontal";
  } else if (oriented(t)) s.orientation = "vertical";
  if (rm.candig) s[t === RM.SDOOR ? "arborealSecretDoor" : "digDownAllowed"] = true;
  if (rm.lit) s.lit = true;
  if (rm.waslit) s.wasLit = true;
  if (rm.seenv) s.seenDirections = rm.seenv;
  if (rm.roomno >= ROOMOFFSET) s.room = "room:" + (rm.roomno - ROOMOFFSET);
  else if (rm.roomno) s.roomMembershipSearch = SHARED[rm.roomno];
  if (rm.edge) s.roomEdge = true;
  return s;
}
/** Write square `rm` from its semantic fields. */
export function setSquare(rm, s) {
  [rm.typ, rm.flags] = flagBits(s);
  rm.horizontal = s.fountainBlessed || s.graveDisturbed || s.orientation === "horizontal" ? 1 : 0;
  rm.candig = s.arborealSecretDoor || s.digDownAllowed ? 1 : 0;
  rm.lit = s.lit ? 1 : 0;
  rm.waslit = s.wasLit ? 1 : 0;
  rm.seenv = s.seenDirections ?? 0;
  rm.roomno = s.room ? ROOMOFFSET + num(s.room) : s.roomMembershipSearch ? +Object.keys(SHARED).find((k) => SHARED[k] === s.roomMembershipSearch) : 0;
  rm.edge = s.roomEdge ? 1 : 0;
}
