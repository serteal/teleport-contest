// ext/loader.js - the parts of the JavaScript extension host (phase2/extensions/API.md) that
// touch no game state, so this file imports nothing of the engine: the table of ext_* entry
// points, the declaration rules, the module listing and the `mods` option, loading a module
// tree from memory, the api.state store, the hook dispatch rules and the check of what
// operations a module names.  host/boot.js and the tests load it before the game machine.
//
// The extension host is four files (import order: loader <- content <- api <- host, no cycle):
//   loader.js   this file (no engine imports)
//   content.js  module types and the replacing branch, and the shared C-text / window /
//               entity-view helpers the other files use
//   api.js      makeApi(): the api object and all 64 operations by area (core, objects,
//               monsters, movement, api.des / api.selection, api.map.* with
//               permuteRectangles), and the world the host adds for them (map descriptions,
//               reflection overlays, a pending transfer) and its drawing
//   host.js     ExtensionHost (loading, snapshots, Livesnap) and every ext_* entry point:
//               where each hook fires in the C and what its answer means
//
// Sections of this file:
//   1. ENTRY POINTS   EXT_ENTRY_POINTS, EXT_STRUCT_RESULTS, EXT_NATIVE
//   2. RULES          field-table checks (fields(), text(), int(), ...), onMap(), square()
//   3. LISTING        a config.jsModules record and module.json; the `mods` option; selection
//   4. SOURCE         tokens(), rewrite(), treeUrl(): module code imported from data: URLs
//   5. SURFACE        the 64 operations; checkApiUse()
//   6. STATE          ModuleStates: every module's api.state map
//   7. HOOKS          HOOK_EVENTS and their dispatch rules; Hooks
//   8. NOTICES        a module's `notices` export
//
// Facts at a glance:
// - C reaches the host only through the ext_* functions of EXT_ENTRY_POINTS (declared in
//   include/extern.h by the port patches, tools/c2js/patches/ext); host/boot.js binds each
//   to the running game's ExtensionHost.entryPoints, or, in a game without a host, to
//   EXT_NATIVE's answer (a value or a function of the arguments; else 0): NetHack's own.
// - An entry point that returns undefined gives C 0 (NULL for ext_stash, the only one that
//   returns a struct).
// - A refusal is a TypeError whose message starts "extension '<id>': " (refuse()); a
//   record without a string id is named "#<index>".
// - Listings are made from module.json alone, before any module code runs; ids configured
//   twice refuse the later record.  Only `replaces: "sokoban"` is supported; `adds` refuses.
// - Selection: an array of booleans in config.jsModules order.  Of several enabled modules
//   that replace one branch only one stays: the first by default (defaultEnabled), the first
//   listed in `mods`, a newly ticked one in the `?` selector.
// - `mods`: names split on spaces and '+', matched lowercased; "none" enables none; an empty
//   value or `!mods` gives the defaults; errors are reported one per call
//   ("mods: no extension named 'x'", "mods: 'a' replaces the same branch as 'b'").
// - NetHack reports `mods` as the enabled ids, space separated, or "none".
// - Module code is loaded with no file system: each file of the tree becomes a base64
//   data: URL with its relative imports rewritten to the URLs of the files they name; an
//   import outside the tree, of a non-.mjs file or a cycle refuses the module.  `async` and
//   `await` are blanked (same length) so callbacks run to completion inside the C calls.
// - checkApiUse(): `api.<name>` or `api.<area>.<name>` in any .mjs file naming an operation
//   outside SURFACE refuses the module before the game starts.
// - api.state stores JSON text: get() returns a fresh copy; undefined is stored as null; a
//   value with no JSON form, a cycle, a BigInt, a member __proto__, a member `constructor`
//   with its own prototype, nesting deeper than 252 or a string longer than 1048576 code
//   points is refused; the key must be a string other than "__proto__".
// - Hook dispatch: listeners run in config.jsModules order, then registration order; each
//   gets its own structuredClone of the payload; a listener returning a Promise (a thenable)
//   is refused; one that throws answers undefined (host.js, Failures).  Rules: admission (the
//   first `false` ends it; cmd_before also "handled"), first_true (the first `true` ends it;
//   object_used also "used_up"), message (the first non-empty string), observe (all run,
//   answers ignored; object_used "loot" and "broken" too).
// - Notices: title 1..60 printable characters; text printable ASCII lines of at most 79
//   characters, a final empty line dropped; listed in the help menu after the NetHack license.

// ---- 1. ENTRY POINTS ------------------------------------------------------------------------

// every ext_* function the patched C calls; host.js entryPoints implements each
export const EXT_ENTRY_POINTS = [
  "ext_mods_option", "ext_mods_value", "ext_selector", "ext_load", "ext_version_line", "ext_dungeons_made", "ext_level_name",
  "ext_build_level", "ext_map_glyphinfo", "ext_flush_reflections", "ext_map_description",
  "ext_cmd_before", "ext_cmd_handled", "ext_end_turn", "ext_hero_step", "ext_hero_bump", "ext_hero_climb",
  "ext_level_leave", "ext_level_travel", "ext_transfer_landing", "ext_monster_before", "ext_monster_after",
  "ext_monster_lifesave", "ext_monster_killed", "ext_attack_monster", "ext_zap_monster", "ext_ray_at", "ext_hero_kick", "ext_chat", "ext_monster_attack_hero", "ext_pickup", "ext_object_used", "ext_pick_lock",
  "ext_fixed", "ext_holds_nothing", "ext_killer", "ext_artifact_made", "ext_artifact_known", "ext_level_has_types", "ext_water_name", "ext_teleport_landing", "ext_help_notices", "ext_show_notice", "ext_rules_name", "ext_conduct",
  "ext_door_site", "ext_door_rm", "ext_message", "ext_branch_name", "ext_branch_noun", "ext_invokable", "ext_stash", "ext_stash_fetch", "ext_stash_identify", "ext_stash_contents", "ext_floats", "ext_artifact_box", "ext_level_solved",
];

/** Entry points that return a struct view: null when there is none (C compares the pointer). */
export const EXT_STRUCT_RESULTS = new Set(["ext_stash"]);

/** The answers of a game with no extension host (host/game.js): NetHack's own behavior. */
export const EXT_NATIVE = { ext_cmd_before: 1, ext_hero_step: 1, ext_hero_climb: 1, ext_monster_before: -1,
  ext_attack_monster: 1, ext_zap_monster: 1, ext_ray_at: 1, ext_monster_attack_hero: 1, ext_hero_kick: 1, ext_pick_lock: 1, ext_object_used: -1,
  ext_message: (line) => line, ext_level_name: (proto) => proto, ext_level_solved: (dnum, dlevel, native) => native };

// ---- 2. RULES -------------------------------------------------------------------------------
// A declaration is checked against a table: one row per field, `field: [rule, wording]`, the
// wording the spec's own ("must be 1 to 40 printable characters"), so a refusal reads
// `<what> <field> <wording>`.  A field named "name?" is optional (absent or undefined
// passes); every other field is required, and a field the table does not name is refused,
// unless the table has the row `"...": OTHERS` (other fields ignored).

const PRINTABLE = /^[ -~]*$/;
export const KEY = /^[a-z][a-z0-9_]{1,31}$/; // namespaces, type names, state keys

// rules: each a test of one value
export const text = (min, max, chars = PRINTABLE) => (v) => typeof v === "string" && v.length >= min && v.length <= max && chars.test(v);
export const int = (lo, hi) => (v) => Number.isInteger(v) && v >= lo && v <= hi;
const bool = (v) => typeof v === "boolean";
export const matches = (re) => (v) => typeof v === "string" && re.test(v);
export const oneOf = (values) => (v) => values.includes(v);
export const listOf = (rule, min, max) => (v) => Array.isArray(v) && v.length >= min && v.length <= max && v.every(rule);
export const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
export const OTHERS = [() => true, ""];
export const FLAG = [bool, "must be true or false"];

/** Throw the refusal of module `id`: a TypeError "extension '<id>': <rule>". */
export function refuse(id, rule) {
  throw new TypeError(`extension '${id}': ${rule}`);
}

/**
 * `value` checked against `table`: no(text) is called (and must throw) with `<what> must be an
 * object`, `<what> has a field <k>` or `<what> <field> <wording>`; returns value.
 */
export function fields(value, table, no, what) {
  if (!isObject(value)) no(`${what} must be an object`);
  for (const k of Object.keys(value)) if (!table[k] && !table[`${k}?`] && !table["..."]) no(`${what} has a field ${k}`);
  for (const [key, [rule, wording]] of Object.entries(table)) {
    if (key === "...") continue;
    const name = key.replace(/\?$/, "");
    if (value[name] === undefined ? !key.endsWith("?") : !rule(value[name])) no(`${what} ${name} ${wording}`);
  }
  return value;
}

/** Is (x, y) an integer square of the map (x 1..79, y 0..20)? */
export const onMap = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 1 && x <= 79 && y >= 0 && y <= 20;

/** (x, y) checked to be on the map: a TypeError naming `what` otherwise. */
export function square(x, y, what = "api.map") {
  if (!onMap(x, y)) throw new TypeError(`${what}: (${x}, ${y}) is off the map`);
}

// ---- 3. LISTING -----------------------------------------------------------------------------
// The configured modules as the host lists them before any of their code runs (API.md
// "Module identity and loading"), the `mods` option and the selection rules.

const JS_PATH = /^[A-Za-z0-9._\/-]+\.mjs$/;
// the branches this host can replace (API.md "Replaceable branches": sokoban is required)
const SUPPORTED_BRANCHES = ["sokoban"];

// a config.jsModules record
const RECORD = {
  id: [matches(/./), "must be a string"],
  entry: [matches(/./), "must be a string"],
  files: [isObject, "must be an object mapping each file of the module tree to its text"],
};
// module.json
const MODULE_JSON = {
  id: [matches(/^[a-z][a-z0-9_-]{1,31}$/), "must match /^[a-z][a-z0-9_-]{1,31}$/"],
  version: [(v) => Number.isSafeInteger(v) && v >= 1, "must be a positive integer"],
  name: [text(1, 60), "must be 1 to 60 printable ASCII characters"],
  description: [text(0, 160), "must be 0 to 160 printable ASCII characters"],
  defaultEnabled: FLAG,
  entry: [matches(JS_PATH), "must be a module-tree path"],
  "replaces?": [oneOf(["sokoban", "mines", "quest", "ludios", "gehennom", "vlad", "planes", "tutorial"]), "names no replaceable branch"],
  "adds?": [oneOf(["unconnected"]), "must be \"unconnected\""],
};

/** One config.jsModules record checked: its listing { id, version, name, description, defaultEnabled, entry, replaces, record }. */
function listing(record, index) {
  const who = typeof record?.id === "string" ? record.id : `#${index}`;
  const no = (rule) => refuse(who, rule);
  const { files } = fields(record, RECORD, no, "a config.jsModules record");
  for (const [path, text] of Object.entries(files)) {
    if (typeof text !== "string") no(`file ${path} is not text`);
    // a module-tree path: relative, `.mjs`, no `..` or empty component
    if (path !== "module.json" && !(JS_PATH.test(path) && path.split("/").every((seg) => seg !== ".." && seg !== ""))) {
      no(`file path ${JSON.stringify(path)} is not a module-tree path`);
    }
  }
  if (typeof files["module.json"] !== "string") no("module.json is missing");
  let json;
  try {
    json = JSON.parse(files["module.json"]);
  } catch {
    no("module.json is not JSON");
  }
  const { id, version, name, description, defaultEnabled, entry, replaces, adds } = fields(json, MODULE_JSON, no, "module.json");
  if (id !== record.id) no(`module.json id '${id}' differs from the record's`);
  if (entry !== record.entry) no(`module.json entry '${entry}' differs from the record's`);
  if (typeof files[entry] !== "string") no(`files has no entry ${entry}`);
  if (replaces !== undefined && adds !== undefined) no("module.json has replaces or adds, not both");
  if (replaces !== undefined && !SUPPORTED_BRANCHES.includes(replaces)) no(`this host cannot replace the ${replaces} branch`);
  if (adds !== undefined) no("this host cannot add an unconnected branch");
  return { id, version, name, description, defaultEnabled, entry, replaces: replaces ?? null, record };
}

/** The listings of config.jsModules, checked; duplicate ids refuse the later module. */
export function listingsOf(jsModules = []) {
  const all = jsModules.map(listing);
  all.forEach((l, i) => {
    if (all.findIndex((o) => o.id === l.id) !== i) refuse(l.id, "the id is configured twice");
  });
  return all;
}

/**
 * The selection with no selector and no `mods` option: each module's defaultEnabled, of
 * several that replace one branch only the first.
 */
export function defaultSelection(listings) {
  return keepFirstPerBranch(listings, listings.map((l) => l.defaultEnabled));
}

function keepFirstPerBranch(listings, enabled, order = listings.map((_, i) => i)) {
  const out = enabled.slice();
  const taken = new Set();
  for (const i of order) {
    const b = listings[i].replaces;
    if (!out[i] || !b) continue;
    if (taken.has(b)) out[i] = false;
    else taken.add(b);
  }
  return out;
}

/**
 * The `mods` option's value (API.md "The mods option"): { enabled, errors }.  `null` (no
 * option, `!mods`, an empty value) gives the defaults.
 */
export function parseMods(listings, value) {
  if (value === null || !value.trim()) return { enabled: defaultSelection(listings), errors: [] };
  const names = value.split(/[\s+]+/).filter(Boolean);
  const enabled = listings.map(() => false);
  const errors = [];
  if (names.length === 1 && names[0].toLowerCase() === "none") return { enabled, errors };
  const holder = new Map(); // branch -> id of the module listed first
  for (const name of names) {
    const i = listings.findIndex((l) => l.id === name.toLowerCase());
    if (i < 0) {
      errors.push(`mods: no extension named '${name}'`);
      continue;
    }
    if (enabled[i]) continue;
    const b = listings[i].replaces;
    if (b && holder.has(b)) {
      errors.push(`mods: '${listings[i].id}' replaces the same branch as '${holder.get(b)}'`);
      continue;
    }
    if (b) holder.set(b, listings[i].id);
    enabled[i] = true;
  }
  return { enabled, errors };
}

/** The selector's accepted choice: modules newly turned on win their branch over ones already on. */
export function acceptSelection(listings, before, chosen) {
  const order = listings.map((_, i) => i);
  order.sort((a, b) => (chosen[b] && !before[b]) - (chosen[a] && !before[a]) || a - b);
  return keepFirstPerBranch(listings, chosen, order);
}

/** The value NetHack reports for `mods`: the enabled ids in installed order, or "none". */
export function reportedMods(listings, enabled) {
  const ids = listings.filter((_, i) => enabled[i]).map((l) => l.id);
  return ids.length ? ids.join(" ") : "none";
}

// ---- 4. SOURCE ------------------------------------------------------------------------------
// A module tree (config.jsModules[i].files) as ES modules in memory, for
// ExtensionHost.importModules().  Each file becomes a data: URL whose relative imports are
// rewritten to the data: URLs of the files they name, so `import()` of the entry loads the
// whole tree with no file system and no loader hooks.  data: URLs cannot import each other
// in a cycle: a cyclic tree is refused.
//
// The game runs synchronously (phase2/session.js): a hook is called from inside C code that
// cannot wait for a Promise.  The API defines sequential execution only (API.md section 1:
// no timers, no concurrent turns), so a module's `async` functions and `await`s change no
// order of events; the tree is loaded with those two keywords blanked out, and every
// callback, builder and operation then runs to completion before the game goes on.  A
// callback that still returns a Promise (it builds one itself) is refused when called.

const PUNCT_BEFORE_REGEX = new Set(["return", "typeof", "instanceof", "in", "of", "new", "delete",
  "void", "throw", "case", "do", "else", "yield", "await"]);

/** The tokens of JS source text: { t: 'id'|'str'|'tpl'|'num'|'p'|'re', s, i } (i: offset). */
function tokens(src) {
  const out = [];
  const braces = []; // per open `${`: the brace depth that closes it
  let depth = 0;
  let i = 0;
  const n = src.length;
  const push = (t, start) => out.push({ t, s: src.slice(start, i), i: start });
  const regexAllowed = () => {
    const p = out.at(-1);
    if (!p) return true;
    if (p.t === "p") return !")]}".includes(p.s);
    return p.t === "id" && PUNCT_BEFORE_REGEX.has(p.s);
  };
  const template = (start) => { // from just after ` or }, to the closing ` or ${
    let j = start;
    while (j < n && src[j] !== "`") {
      if (src[j] === "\\") j += 2;
      else if (src[j] === "$" && src[j + 1] === "{") { braces.push(depth); depth++; return j + 2; }
      else j++;
    }
    return j + 1;
  };
  while (i < n) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && src[i + 1] === "/") { while (i < n && src[i] !== "\n") i++; continue; }
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    const start = i;
    if (c === "'" || c === '"') {
      i++;
      while (i < n && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++;
      push("str", start);
    } else if (c === "`") {
      i = template(i + 1);
      push("tpl", start);
    } else if (c === "}" && braces.length && braces[braces.length - 1] === depth - 1) {
      braces.pop();
      depth--;
      i = template(i + 1);
      push("tpl", start);
    } else if (/[A-Za-z_$\u0080-￿]/.test(c)) {
      while (i < n && /[\w$\u0080-￿]/.test(src[i])) i++;
      push("id", start);
    } else if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(src[i + 1]))) {
      while (i < n && /[\w.]/.test(src[i])) i++;
      push("num", start);
    } else if (c === "/" && regexAllowed()) {
      let cls = false;
      for (i++; i < n && (cls || src[i] !== "/"); i++) {
        if (src[i] === "\\") i++;
        else if (src[i] === "[") cls = true;
        else if (src[i] === "]") cls = false;
      }
      for (i++; i < n && /\w/.test(src[i]); i++);
      push("re", start);
    } else {
      if ("({[".includes(c)) depth++;
      else if (")}]".includes(c)) depth--;
      i++;
      push("p", start);
    }
  }
  return out;
}

/**
 * The module text with `async` and `await` blanked and each import specifier replaced by
 * resolve(specifier) (a URL).  Specifiers are the strings after `from`, after a bare
 * `import`, and in `import(...)`.
 */
export function rewrite(src, resolve) {
  const toks = tokens(src);
  const edits = [];
  const blank = (tok) => edits.push([tok.i, tok.s.length, " ".repeat(5)]);
  toks.forEach((tok, k) => {
    const before = toks[k - 1], after = toks[k + 1];
    const member = before && before.t === "p" && before.s === ".";
    if (tok.t === "id" && !member && tok.s === "await" && after && !(after.t === "p" && ",:;)=]}".includes(after.s))) blank(tok);
    else if (tok.t === "id" && !member && tok.s === "async" && after
      && (after.t === "id" ? after.s === "function" || toks[k + 2]?.s === "(" || (toks[k + 2]?.s === "=" && toks[k + 3]?.s === ">")
        : after.s === "(" || after.s === "*" || after.s === "[")) blank(tok);
    else if (tok.t === "str" && before && (before.s === "from" || (before.s === "import" && before.t === "id")
      || (before.s === "(" && toks[k - 2]?.s === "import"))) {
      edits.push([tok.i, tok.s.length, JSON.stringify(resolve(JSON.parse(tok.s.replace(/^'|'$/g, '"'))))]);
    }
  });
  let out = "";
  let at = 0;
  for (const [i, len, text] of edits) {
    out += src.slice(at, i) + text;
    at = i + len;
  }
  return out + src.slice(at);
}

const encoder = new TextEncoder();
function dataUrl(text) {
  const bytes = encoder.encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return "data:text/javascript;base64," + btoa(bin);
}

/** The path a relative specifier names from the file at `from`, or null outside the tree. */
export function resolvePath(from, spec) {
  if (!spec.startsWith("./") && !spec.startsWith("../")) return null;
  const parts = from.split("/").slice(0, -1);
  for (const seg of spec.split("/")) {
    if (seg === "..") {
      if (!parts.length) return null;
      parts.pop();
    } else if (seg !== "." && seg !== "") parts.push(seg);
  }
  return parts.join("/");
}

/** The data: URL of the entry of module `id` with tree `files` (errors name the module). */
export function treeUrl(id, files, entry) {
  const urls = new Map();
  const visiting = new Set();
  const build = (path) => {
    if (urls.has(path)) return urls.get(path);
    if (visiting.has(path)) refuse(id, `import cycle through ${path}`);
    visiting.add(path);
    const text = rewrite(files[path], (spec) => {
      const target = resolvePath(path, spec);
      if (target === null || typeof files[target] !== "string" || !target.endsWith(".mjs")) {
        refuse(id, `${path} imports '${spec}', which is not a file of the module`);
      }
      return build(target);
    });
    visiting.delete(path);
    const url = dataUrl(text);
    urls.set(path, url);
    return url;
  };
  return build(entry);
}

// ---- 5. SURFACE -----------------------------------------------------------------------------

export const DES_OPERATIONS = ["door", "engraving", "exclusion", "feature", "ladder", "level_flags", "level_init", "levregion",
  "map", "map_description", "monster", "non_diggable", "non_passwall", "object", "region", "stair", "teleport_region",
  "terrain", "trap"];

// the whole interface: 64 operations counting api.on (API.md section 7); api.js makeApi()
// builds exactly these
export const SURFACE = {
  state: ["get", "set"],
  map: ["getmap", "canSee", "isLit", "reveal", "setDescription", "setStructure", "setTerrain", "reflect", "unreflect", "permuteRectangles"],
  monster: ["current", "name", "create", "remove", "inventory", "stow", "take", "anger", "flee", "transfer"],
  des: DES_OPERATIONS,
  selection: ["area"],
  "": ["on", "rn2", "displayRn2", "hero", "moves", "monsters", "monsterAt", "objects_at", "pline", "yn", "passage",
    "createObject", "setLock", "markPrize", "consume", "step", "shove", "moveObject", "sendObject", "hurtle", "teleport", "transfer"],
};

/**
 * Refuse a module whose code names an operation outside the interface (`api.x` or
 * `api.<area>.x` in its source), before the game starts (API.md: a module that uses an
 * operation the host does not provide is rejected).
 */
export function checkApiUse(listing) {
  for (const [path, text] of Object.entries(listing.record.files)) {
    if (!path.endsWith(".mjs")) continue;
    const t = tokens(text);
    for (let k = 0; k + 2 < t.length; k++) {
      if (t[k].s !== "api" || t[k + 1].s !== "." || t[k + 2].t !== "id" || (k && t[k - 1].s === ".")) continue;
      let name = t[k + 2].s;
      const area = name !== "" && Object.hasOwn(SURFACE, name) ? SURFACE[name] : null;
      if (area) {
        if (t[k + 3]?.s !== "." || t[k + 4]?.t !== "id" || area.includes(t[k + 4].s)) continue;
        name += `.${t[k + 4].s}`;
      } else if (SURFACE[""].includes(name)) continue;
      refuse(listing.id, `${path} uses api.${name}, which this host does not provide`);
    }
  }
}

// ---- 6. STATE -------------------------------------------------------------------------------
// Each module's api.state map (API.md "Persistent State"), held as host.states.  A map holds
// JSON text per key, so get() always returns a fresh deep clone and set() stores exactly what
// a save can hold.  The maps are the module's whole saved state (Livesnap moduleState,
// FIELDS.md 4.1.1: exportEntry() / importEntry()), and they roll back with undo: save() /
// restore() are part of the host's snapshot pair (host.js).  host.load() writes the host's
// own key `__host_enabled` when it installs a module.

// API.md "Persistent State": the save nests at most 256 levels counted from its global part,
// and a module's value starts at the fifth, which leaves 252 levels for the value itself
const MAX_DEPTH = 252;
const MAX_STRING = 1048576;
const STATE = "api.state: ";

function checkSavable(value, depth = 1) {
  if (typeof value === "string") {
    if (value.length > MAX_STRING && [...value].length > MAX_STRING) throw new TypeError(`${STATE}a string longer than 1048576 code points`);
    return;
  }
  if (value === null || typeof value !== "object") return;
  if (depth > MAX_DEPTH) throw new TypeError(`${STATE}the value nests deeper than a save allows`);
  for (const [k, v] of Object.entries(value)) {
    if (k === "__proto__") throw new TypeError(`${STATE}a member named __proto__`);
    if (k === "constructor" && v && typeof v === "object" && Object.hasOwn(v, "prototype")) {
      throw new TypeError(`${STATE}a member constructor with its own prototype`);
    }
    checkSavable(v, depth + 1);
  }
}

/** The JSON text of value as api.state.set stores it, or a thrown TypeError / SyntaxError. */
function stateJson(value) {
  if (value === undefined) return "null";
  const text = JSON.stringify(value); // TypeError for a cycle or a BigInt
  if (text === undefined) throw new SyntaxError(`${STATE}the value has no JSON form`);
  checkSavable(JSON.parse(text));
  return text;
}

const copyMaps = (maps) => new Map([...maps].map(([id, m]) => [id, new Map(m)]));

/** Every module's api.state map (host.states). */
export class ModuleStates {
  constructor() {
    this.maps = new Map(); // module id -> Map(key -> JSON text)
  }

  /** A module's map (made empty on first use). */
  of(id) {
    if (!this.maps.has(id)) this.maps.set(id, new Map());
    return this.maps.get(id);
  }

  get(id, key) {
    const text = this.maps.get(id)?.get(String(key));
    return text === undefined ? undefined : JSON.parse(text);
  }

  set(id, key, value) {
    if (typeof key !== "string") throw new TypeError("api.state.set: the key must be a string");
    if (key === "__proto__") throw new TypeError("api.state.set: the key __proto__");
    this.of(id).set(key, stateJson(value));
  }

  /** The map of `id` as a plain object (the Livesnap moduleState entry). */
  exportEntry(id) {
    const out = {};
    for (const [k, text] of this.of(id)) out[k] = JSON.parse(text);
    return out;
  }

  /** Replace the whole map of `id` by a saved entry (no defaults merged in). */
  importEntry(id, entry) {
    this.maps.set(id, new Map(Object.entries(entry).map(([k, v]) => [k, stateJson(v)])));
  }

  save() {
    return copyMaps(this.maps);
  }

  restore(saved) {
    this.maps = copyMaps(saved);
  }
}

// ---- 7. HOOKS -------------------------------------------------------------------------------
// api.on(event, callback) and the dispatch rules of API.md section 3.  host.load() makes one
// Hooks per game (host.game.hooks); api.on calls register() during install(api); the ext_*
// entry points of host.js call dispatch() through their run().  Where each event fires in the
// C code: host.js, "Facts at a glance".

// event -> rule: how a listener loop ends
const RULES = {
  cmd_before: "admission", hero_step: "admission", hero_kick: "admission", hero_climb: "admission",
  pick_lock: "admission", monster_action: "admission", monster_attack_hero: "admission",
  attack_monster: "admission", hero_attack_monster: "admission",
  monster_lifesave: "first_true", chat: "first_true", object_used: "first_true",
  door_message: "message",
  hero_bump: "observe", pickup: "observe", monster_killed: "observe", level_leave: "observe",
  level_travel: "observe", end_turn: "observe",
};
const OBSERVED_USES = ["loot", "broken"]; // object_used `how`s that only observe

export const HOOK_EVENTS = Object.keys(RULES);

/** The listeners of the enabled modules: register() during install, dispatch() in play. */
export class Hooks {
  /** call(fn, payload) calls a listener (host.js: one that throws answers undefined). */
  constructor(call = (fn, payload) => fn(payload)) {
    this.listeners = new Map(HOOK_EVENTS.map((e) => [e, []])); // event -> [{ module, fn }]
    this.call = call;
  }

  register(module, event, fn) {
    if (!this.listeners.has(event)) throw new TypeError(`api.on: no event '${event}'`);
    if (typeof fn !== "function") throw new TypeError("api.on: the callback must be a function");
    // config.jsModules order, then registration order (modules install in that order)
    this.listeners.get(event).push({ module, fn });
  }

  has(event, filter = () => true) {
    return this.listeners.get(event).some((l) => filter(l.module));
  }

  /**
   * Run the listeners of `event` (only those of modules `filter` accepts) on copies of
   * `payload`; returns the answer that ended the loop, or undefined.
   */
  dispatch(event, payload, filter = () => true) {
    let rule = RULES[event];
    if (event === "object_used" && OBSERVED_USES.includes(payload.how)) rule = "observe";
    for (const { module, fn } of this.listeners.get(event)) {
      if (!filter(module)) continue;
      const answer = this.call(fn, payload === undefined ? undefined : structuredClone(payload));
      if (answer && typeof answer.then === "function") refuse(module.id, `a ${event} listener returned a Promise the host cannot wait for`);
      if (rule === "admission" && (answer === false || (event === "cmd_before" && answer === "handled"))) return answer;
      if (rule === "first_true" && (answer === true || (event === "object_used" && answer === "used_up"))) return answer;
      if (rule === "message" && typeof answer === "string" && answer !== "") return answer;
    }
    return undefined;
  }
}

// ---- 8. NOTICES -----------------------------------------------------------------------------
// A module's `notices` export: license texts listed in the `?` help menu after "The NetHack
// license." (API.md "export const notices"); host.js ext_help_notices / ext_show_notice list
// and page them.

const NOTICE = {
  title: [text(1, 60), "must be 1 to 60 printable characters"],
  text: [(t) => typeof t === "string" && t.split("\n").every(text(0, 79)), "must be printable ASCII lines of at most 79 characters"],
  "...": OTHERS,
};

/** The notices checked: [{ title, lines }] (a final empty line dropped). */
export function checkNotices(listing, notices) {
  if (notices === undefined) return [];
  const no = (rule) => refuse(listing.id, rule);
  if (!listOf(isObject, 0, Infinity)(notices)) no("notices must be an array of { title, text }");
  return notices.map((n) => {
    fields(n, NOTICE, no, "a notice");
    const lines = n.text.split("\n");
    if (lines.at(-1) === "") lines.pop();
    return { title: n.title, lines };
  });
}
