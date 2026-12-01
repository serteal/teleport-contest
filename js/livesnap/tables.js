// livesnap/tables.js - every Livesnap record as a table over the engine's structs and globals
// (FIELDS.md 4-14), each run both ways: export (codec.js exportRec()) and import (importRec()).
// The bundle around them (parts, entities, orderings, levels) is assembled by index.js.
//
// Sections (in file order):
//   shared codecs     ids, level ids, references, chains, bits, rooms, statics, conditional fields
//   global document   IDENTITY TIME RNG (4.2-4.4), PLAYER (4.5), GAMEPLAY_FLAGS (4.6)
//   dungeon           DUNGEON BRANCH SPECIAL_LEVEL DUNGEON_STATE_SCALARS (11.1), themeOrder()
//   knowledge         KNOWLEDGE LEVEL_MEMORY OBJECT_TYPE_KNOWLEDGE (11.2)
//   progress          PROGRESS QUEST ARTIFACT_STATE VITALITY killers (11.3), oracles, artifacts
//   overlays          definitionRecord()/setDefinition(): objects[] slot overlays (11.4)
//   command context   COMMAND_CONTEXT (12.1)
//   history           HISTORY_SCALARS, historyState()/setHistoryState() (12.2)
//   script state      SCRIPT_DATA (11.5), loadLua()
//   hero              HERO (5.1) over struct you, youmonst and the equipment pointers
//   monsters          MONSTER (6.1), APPEARANCE, MonsterExtra arms
//   objects           objectRecord()/setObject() (7.1): OBJECT plus the type-conditioned fields
//   level             LEVEL_FLAGS ARRIVAL ROOM (8.1, 8.3), MAP (8.2), TRAP ENGRAVING STAIRWAY
//                     LIGHT TIMER REGION CEMETERY SHOP_DAMAGE EXCLUSION HERO_TRACK (9)
//   presentation      presentation() export, MAP_WINDOW DISPLAY_OPTIONS (14)
//
// Facts at a glance:
// - IdentityState.nextEntity and nextLightSource are both context.ident; nextTimer is timer_id;
//   nextDungeonBranch is the static add_branch.branch_id.
// - TimeState: moves and turnSequence are both svm.moves; birthDatetime is config.datetime moved
//   by tzOffset minutes; elapsedSimulationSeconds and realTimeSeconds are the constant "0".
// - RngState: core and display are rnd.c rnglist[0] and [1] (isaac64 contexts, words as 16 lower-case
//   hex digits); lua is a fresh ISAAC64 seeded from the game seed (never advanced, nothing to set
//   on import); boundaryReseeding is never written, and ignored on import.
// - PlayerIdentity: role/race/gender/alignment are flags.initrole/initrace/female/initalign;
//   preferredPet is the preferred_pet char ('d' little dog, 'c' kitten, 'h' pony; null keeps the rc's).
// - GameplayFlags are the options a game keeps (flags, iflags, a11y); rule lists (autopickup
//   exceptions, message types, key bindings, autocompletions) are rebuilt on import through the
//   option parser's own functions.
// - The dungeon key of the Sokoban branch stays "Sokoban" when a module renames its dname.
// - Progress: artifact state is artifact.c artiexist[] and artidisco[] (file statics); remaining
//   oracles are rumors.c oracle_loc[] offsets, keyed by their position in the oracles file header.
// - The hero a tutorial suspended (nh.gamestate()) is written with the same HERO table, its
//   equipment from the worn masks of its saved inventory (ctx.suspended, ctx.spellBook).
// - Monster.placement comes from the chain a monster is on; on import it sets mstate bits and
//   index.js links the chains from the orderings.  mstate bits no field names go to unmodeledState.
// - While a monster migrates, mux/muy and mtrack[0..2] hold migration codes (dog.c
//   migrate_to_level()): destinationLevel, arrivalMode, preferredPosition, originLevel.
// - An object's type-conditioned fields (enchantment, charges, species, ...) come from the
//   registry's stateKind of its type; spe and usecount values its fields do not use, and
//   otrapped/obroken/olocked/bypass bits its type gives no meaning, go to unmodeledState.
// - The map is column-encoded, row-major yx; a column whose every square is neutral is left out.
// - Region expirationMove is lastActiveMove + ttl; a region's callbacks and glyph follow from its
//   damage (always a gas cloud).
// - Presentation: drawnGlyphs lists only squares whose drawn glyph differs from the remembered
//   one; a symbol the shadow terminal did not record is written as a glyph that shows like it.

import { NON_PM } from "../src/monsters.h.js";
import { G_EXTINCT, G_GENOD, G_NOCORPSE, MV_KNOWS_EGG } from "../src/monflag.h.js";
import { CMDQ_DIR, CMDQ_EXTCMD, CMDQ_INT, CMDQ_KEY, CQ_REPEAT, MSGTYP_NOREP, MSGTYP_NORMAL, MSGTYP_NOSHOW, MSGTYP_STOP, NHCB_CMD_BEFORE, NHCB_END_TURN,
  NHCB_LVL_ENTER, NHCB_LVL_LEAVE, NHCORE_ENTER_TUTORIAL, NHCORE_LEAVE_TUTORIAL, NUM_NHKF, SYM_MAX, SYM_OFF_X, struct_kinfo, struct_strbuf } from "../src/hack.h.js";
import { COLNO, MAXNROFROOMS, MAXULEV, NHL_SB_SAFE, ROWNO, struct_nhl_sandbox_info } from "../src/global.h.js";
import { get_lua_version, nhl_init, nhl_loadlua } from "../src/nhlua.js";
import { QTEXT_FILE, free_questpager } from "../src/questpgr.js";
import { struct_arti_info } from "../src/artifact.h.js";
import { MIGR_LEFTOVERS, MIGR_NOBREAK, MIGR_NOSCATTER, MIGR_TO_SPECIES, struct_mapseen } from "../src/dungeon.h.js";
import { struct_cemetery } from "../src/rm.h.js";
import { NUM_OBJECTS } from "../src/objects.h.js";
import { dataFiles } from "../dat/index.js";
import { bind_key, cmdbind_freeall, extcmdlist, parseautocomplete, reset_commands } from "../src/cmd.js";
import { AUTOCOMPLETE, AUTOCOMP_ADJ } from "../src/func_tab.h.js";
import { add_autopickup_exception, free_autopickup_exceptions, msgtype_add, msgtype_free } from "../src/options.js";
import { objects, obj_descr } from "../src/objects.js";
import { hands_obj } from "../src/decl.js";
import { mons } from "../src/monst.js";
import * as M from "../src/monst.h.js";
import { A_CURRENT, A_ORIGINAL, UTOTYPE_ATSTAIRS, UTOTYPE_DEFERRED, UTOTYPE_FALLING, UTOTYPE_PORTAL, UTOTYPE_RMPORTAL } from "../src/you.h.js";
import { NO_SPELL } from "../src/spell.h.js";
import { W_AMUL, W_ARM, W_ARMC, W_ARMF, W_ARMG, W_ARMH, W_ARMS, W_ARMU, W_BALL, W_CHAIN, W_QUIVER, W_RINGL, W_RINGR, W_SWAPWEP, W_TOOL, W_WEP, I_SPECIAL } from "../src/prop.h.js";
import { ROOMOFFSET } from "../src/mkroom.h.js";
import * as OB from "../src/obj.h.js";
import { TIMER_OBJECT } from "../src/timeout.h.js";
import { cmdq_add_dir, cmdq_add_ec, cmdq_add_int, cmdq_add_key, cmdq_add_userinput, cmdq_clear } from "../src/cmd.js";
import { gamelog_add } from "../src/pline.js";
import { isaac64_init } from "../src/isaac64.js";
import { newmextra } from "../src/makemon.js";
import { newoextra, newomonst } from "../src/mkobj.js";
import { new_mgivenname, new_oname } from "../src/do_name.js";
import { newegd } from "../src/vault.js";
import { newepri } from "../src/priest.js";
import { neweshk } from "../src/shknam.js";
import { newemin } from "../src/minion.js";
import { newedog } from "../src/dog.js";
import { newebones } from "../src/bones.js";
import { REG_HERO_INSIDE, REG_NOT_HEROS } from "../src/region.h.js";
import { EXPIRE_GAS_CLOUD, INSIDE_GAS_CLOUD, NO_CALLBACK } from "../src/region.js";
import { actual_text, pristine_text, remembered_text } from "../src/engrave.h.js";
import { LS_MONSTER, LS_OBJECT } from "../src/vision.h.js";
import { struct_nhrect } from "../src/rect.h.js";
import { struct_nhcoord } from "../src/coord.h.js";
import { TOPLINE_EMPTY, TOPLINE_NEED_MORE } from "../src/wintty.h.js";
import { H_DEC, H_UTF8, PRIMARYSET, ROGUESET, SYM_BOULDER, SYM_CONTROL, WARNCOUNT } from "../src/sym.h.js";
import { SYMHANDLING } from "../src/sym.h.macros.js";
import { BL_ATTCLR_MAX, BL_TIME, CONDITION_COUNT } from "../src/botl.h.js";
import { MAX_GLYPH, MG_BW_ICE, MG_BW_LAVA, MG_DETECT, MG_FEMALE, MG_OBJPILE, MG_PET } from "../src/display.h.js";
import { CLR_MAX, NH_BASIC_COLOR, NO_COLOR } from "../src/color.h.js";
import { COLORVAL } from "../src/color.h.macros.js";
import { WC2_U_UTF8STR } from "../src/winprocs.h.js";
import { ATR_NONE, struct_glyphinfo } from "../src/wintype.h.js";
import { MAX_WISH_HISTORY } from "../src/zap.js";
import { map_glyphinfo } from "../src/display.js";
import { clear_symsetentry, init_primary_symbols, init_rogue_symbols, load_symset, loadsyms } from "../src/symbols.js";
import { all_options_statushilites, clear_status_hilites, condtests, parse_status_hl1, reset_status_hilites } from "../src/botl.js";
import { add_menu_coloring_parsed, attr2attrname, clr2colorname, free_menu_coloring } from "../src/coloratt.js";
import { strbuf_empty, strbuf_init } from "../src/strutil.js";
import { tty_procs, wins } from "../win/tty/wintty.js";
import { nomux_buf } from "../win/tty/termcap.js";
import { chars, memset, stack_frame, stack_pop, u32, uchars } from "../rt/heap.js";
import { stack_array, stack_struct } from "../rt/locals.js";
import { char, int, long, schar, short, ulong, unsigned } from "../rt/ctypes.js";
import { _, js_string, put_string } from "../rt/strings.js";
import { cell, ptr_to, struct, view } from "../rt/struct.js";
import { lua_callk, lua_getglobal, lua_gettable, lua_gettop, lua_pushinteger, lua_pushstring, lua_settable, lua_settop, lua_tolstring } from "../rt/lua.js";
import { ARR, B, BITS, appearanceKey, E, G, I, INV, K, L, LIST, NOT, OUT, KIT, R, STR, T, TERRAIN_STATE, XY, allocView, alignmentAmask, amaskAlignment, bitsKeys,
  chain, cstr, defaultOf, enumOf, exportRec, fail, flagPairs, fn, glyphNumber, glyphRecord, heapString, importRec, inverse, keysBits, keysOf, likeOf,
  link, mem, messageMove, monId, nth, num, objId, rd, rows, setMessageMove, setSquare, squareState, staticAddr, staticCell, staticToSet, typed, val, wr } from "./codec.js";

const MON = () => enumOf("monster"), OBJ = () => enumOf("object");
const EXT = ["extensions", K({})]; // a record's extensions: none written, none read

// ---- shared codecs --------------------------------------------------------------------------------

/** "kind:<n>" ids of a number member. */
const ID = (kind) => val((n) => `${kind}:${n}`, num);
/** An id held as a number, 0 for none (null); the entity need not exist. */
const HID = (kind) => val((n) => (n ? `${kind}:${n}` : null), (id) => (id ? num(id) : 0));
/** A species (monster enumeration) with NON_PM as null. */
const NMON = E("monster", undefined, NON_PM);
const ALIGN = E("alignment", "cValue");
/** A level id from two members (dnum, dlevel). */
const LEVEL = fn(
  (v, [a, b], ctx) => ctx.levelId(rd(v, a), rd(v, b)),
  (v, [a, b], id, ctx) => { const [d, l] = ctx.dlevel(id); wr(v, a, d); wr(v, b, l); },
);
/** A level id from a struct d_level member; `none` (if given) is the d_level of a null id. */
const DLEVEL = (none) => fn(
  (v, [p], ctx) => { const d = rd(v, p); return none && d.dlevel <= 0 ? null : ctx.levelId(d.dnum, d.dlevel); },
  (v, [p], id, ctx) => { const d = rd(v, p); [d.dnum, d.dlevel] = id || !none ? ctx.dlevel(id) : none; },
);
/** A typed reference to a monster or object (null pointer: null); import links it later. */
const REF = (kind) => fn(
  (v, [p], ctx) => { const e = rd(v, p); return e ? ctx.ref(kind, kind === "monsters" ? monId(e) : objId(e)) : null; },
  (v, [p], r, ctx) => ctx.later((get) => wr(v, p, r ? get(r) : null)),
);
/** The ids of a chain (head member `p`, next member `next`); import links it later. */
const CHAIN = (kind, next) => fn(
  (v, [p], ctx) => ctx.ids(kind, rd(v, p), next),
  (v, [p], ids, ctx) => ctx.later((get) => wr(v, p, link((ids ?? []).map(get), next))),
);
const OBJ_REF = REF("objects");
/** A chain of structs (member p, linked by `next`) as a list of records; import allocates and links them. */
const CHAIN_OF = (cls, next, table) => fn(
  (v, [p], ctx) => chain(rd(v, p), next).map((e) => exportRec(e, table, ctx)),
  (v, [p], list, ctx) => wr(v, p, link(list.map((r) => { const e = allocView(cls); importRec(e, table, r, ctx); return e; }), next)),
);
/** A boolean that is one bit of a member. */
const BIT = (bit) => fn(
  (v, [p]) => !!(rd(v, p) & bit),
  (v, [p], x) => wr(v, p, x ? rd(v, p) | bit : rd(v, p) & ~bit),
);
/** A room-slot id of a member holding the room number plus `offset` (ROOMOFFSET or 0). */
const ROOM = (offset) => val((n) => `room:${n - offset}`, (id) => num(id) + offset);
/**
 * Members that only exist while a record is in some state (export: test(view); import: wanted(view),
 * so a default the canonical form expands for another state writes nothing): undefined (absent) otherwise.
 */
const WHEN = (test, wanted, c) => fn(
  (v, p, ctx) => (test(v, ctx) ? c.get(v, p, ctx) : undefined),
  (v, p, x, ctx) => { if (x !== undefined && wanted(v, ctx)) c.set(v, p, x, ctx); },
);
/** A scalar function/file static by its runtime key (absent in an engine without it: 0). */
const S = (key, type, c = I) => fn(
  (v, p, ctx) => { const x = staticCell(key, type); return c.get({ x: x ? x[0] : 0 }, [["x"]], ctx); },
  (v, p, w, ctx) => { const o = { x: 0 }; c.set(o, [["x"]], w, ctx); staticToSet(key, type)[0] = o.x; },
);
/** A coordinate pair that is null when unset(x, y) holds; import writes (0, 0) for null. */
const XY_OR_NULL = (unset) => fn(
  (v, [x, y]) => (unset(rd(v, x), rd(v, y)) ? null : [rd(v, x), rd(v, y)]),
  (v, [x, y], c) => { wr(v, x, c ? c[0] : 0); wr(v, y, c ? c[1] : 0); },
);
/** A rectangle from four members. */
const RECT = (lx, hx, ly, hy) => fn(
  (v) => ({ lowX: v[lx], highX: v[hx], lowY: v[ly], highY: v[hy] }),
  (v, _, r) => { v[lx] = r.lowX; v[hx] = r.highX; v[ly] = r.lowY; v[hy] = r.highY; },
);
const BOX = RECT("lx", "hx", "ly", "hy");
/** A char member holding one of the characters of `cs`, keyed by position. */
const CHARS = (keys, cs) => INV((c) => keys[cs.indexOf(String.fromCharCode(c))], [...cs].map((c) => c.charCodeAt(0)));
/** A map keyed by enumeration `name`: each key's record of view at(C index, view); import first calls before(that view, index). */
const KEYED = (name, at, table, before) => fn(
  (v, _, ctx) => Object.fromEntries(enumOf(name).rows.map(({ key, cIndex }) => [key, exportRec(at(cIndex, v), table, ctx)])),
  (v, _, m, ctx) => enumOf(name).rows.forEach(({ key, cIndex }) => { const e = at(cIndex, v); before?.(e, cIndex); importRec(e, table, m[key] ?? {}, ctx); }),
);
/** A codec of the active hero only; the suspended one has `neutral` (FIELDS.md 11.6). */
const ACTIVE = (c, neutral) => fn((v, p, ctx) => (ctx.suspended ? neutral : c.get(v, p, ctx)), (v, p, x, ctx) => { if (!ctx.suspended) c.set(v, p, x, ctx); });

// ---- global document: identity, time, RNG, player, gameplay flags ---------------------------------

/** IdentityState (FIELDS.md 4.2). */
export const IDENTITY = T([
  ["gameId", OUT((_, __, ctx) => ctx.gameId)],
  "nextEntity=context.ident nextTimer=timer_id nextLightSource=context.ident",
  ["nextDungeonBranch", S("add_branch.branch_id", int, L)],
  "heroSequence=hero_seq",
]);

/** config.datetime (local) + tzOffset minutes -> "YYYY-MM-DDTHH:mm:ssZ". */
function birthInstant(config) {
  const d = config.datetime, t = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), +d.slice(8, 10), +d.slice(10, 12), +d.slice(12, 14));
  return new Date(t + (config.tzOffset ?? 0) * 60000).toISOString().replace(/\.\d+Z$/, "Z");
}
/** TimeState (FIELDS.md 4.3). */
export const TIME = T([
  "moves turnSequence=moves", ["elapsedSimulationSeconds", K("0")],
  ["birthDatetime", OUT((_, __, ctx) => birthInstant(ctx.config))], ["realTimeSeconds", K("0")],
]);

// rnd.c's rnglist[]: { fn, init, rng_state }, core first, then display (redeclared by its members)
const RNGLIST = struct("struct_rnglist_t", { fn: ptr_to("void"), init: schar, rng_state: "struct_isaac64_ctx" });
/** The isaac64 context of RNG stream i (0 core, 1 display). */
const rngState = (i) => nth(RNGLIST, staticAddr("rnglist"), i).rng_state;
const hex = (x) => BigInt.asUintN(64, BigInt(x)).toString(16).padStart(16, "0"), unhex = (h) => BigInt("0x" + h);
const HEX = val(hex, unhex);
const STREAM = T([
  ["algorithm", K("isaac64")], ["algorithmVersion", K(1)], ["wordEncoding", K("u64-lower-hex-16")],
  ["accumulator", "a", HEX], ["lastResult", "b", HEX], ["counter", "c", HEX],
  "remaining=n", ["memory", "m", ARR(256, hex, unhex)], ["results", "r", ARR(256, hex, unhex)],
]);
const STREAM_OF = (i) => fn((_, __, ctx) => exportRec(rngState(i), STREAM, ctx), (_, __, r, ctx) => importRec(rngState(i), STREAM, r, ctx));
/**
 * RngState (FIELDS.md 4.4): the ISAAC64 streams of rnd.c rnglist[].  The optional
 * boundaryReseeding (with its keyed event streams) has no row: NetHack has no such mode, so
 * it is never written, and a record's is ignored (its core and display streams are installed).
 */
export const RNG = T([
  ["core", STREAM_OF(0)], ["display", STREAM_OF(1)],
  // the reserved Lua stream: a fresh ISAAC64 seeded like init_isaac64(), never advanced (Lua
  // draws from core), so import has nothing to set
  ["lua", OUT((_, __, ctx) => {
    const sp = stack_frame();
    try {
      const st = stack_struct(rngState(0).constructor), bytes = stack_array(char, 8);
      let seed = BigInt.asUintN(64, BigInt(ctx.config.seed));
      for (let i = 0; i < 8; i++, seed >>= 8n) uchars[bytes + i] = Number(seed & 0xffn);
      isaac64_init(st, bytes, 8);
      return exportRec(st, STREAM, ctx);
    } finally { stack_pop(sp); }
  })],
]);

const PETS = { d: "little dog", c: "kitten", h: "pony" };
/** PlayerIdentity (FIELDS.md 4.5). */
export const PLAYER = T([
  ["name", "plname", STR], "role=flags.initrole race=flags.initrace",
  ["gender", "flags.female", E("gender")], "initialGender=flags.initgend",
  ["alignment", "flags.initalign", E("alignment", "cIndex")], "characterCode=pl_character",
  // null is both "none" and "random": the rc file's pettype (the boot game's) then stays
  ["preferredPet", "preferred_pet", fn((v, [p]) => PETS[String.fromCharCode(rd(v, p))] ?? null,
    (v, [p], k) => { const c = Object.keys(PETS).find((d) => PETS[d] === k); if (c) wr(v, p, c.charCodeAt(0)); })],
  "dogName=dogname catName=catname horseName=horsename fruitName=pl_fruit",
  ["gameSeed", OUT((_, __, ctx) => String(ctx.config.seed))],
]);

/** A NUL-terminated char array of object class numbers. */
const CLASSES = fn(
  (v, [p]) => { const a = rd(v, p), out = []; for (let i = 0; chars[a + i]; i++) out.push(enumOf("objectClass").key(chars[a + i])); return out; },
  (v, [p], ks) => { const a = rd(v, p); ks.forEach((k, i) => { chars[a + i] = enumOf("objectClass").code(k); }); chars[a + ks.length] = 0; },
);
// flags.end_disclose: one character of "-+yn#?" per disclosure (the schema's keys, in order)
const DISCLOSE_CS = "-+yn#?";
const DISCLOSURE = fn(
  (v, [p]) => Object.fromEntries(Object.keys(KIT.schema.$defs.disclosurePolicy.properties).map((k, i) =>
    [k, keysOf("inventory", "disclosurePolicy")[DISCLOSE_CS.indexOf(String.fromCharCode(chars[rd(v, p) + i]))] ?? "prompt no"])),
  (v, [p], r) => Object.keys(KIT.schema.$defs.disclosurePolicy.properties).forEach((k, i) => {
    chars[rd(v, p) + i] = DISCLOSE_CS.charCodeAt(keysOf("inventory", "disclosurePolicy").indexOf(r[k]));
  }),
);
// iflags.num_pad / num_pad_mode as the schema's layouts: vi, vi with y-z swap, then num_pad modes
const KEY_LAYOUT = fn(
  (v, [p]) => { const f = rd(v, p); return keysOf("directionKeyLayout")[f.num_pad ? 2 + f.num_pad_mode : f.num_pad_mode ? 1 : 0]; },
  (v, [p], k) => { const f = rd(v, p), i = keysOf("directionKeyLayout").indexOf(k); f.num_pad = i >= 2 ? 1 : 0; f.num_pad_mode = i >= 2 ? i - 2 : i; reset_commands(0); },
);
// suppress_alert is FEATURE_NOTICE_VER(major, minor, patch): major << 24 | minor << 16 | patch << 8
const ALERT = val((v) => (v ? `${(v / 16777216) & 255}.${(v >>> 16) & 255}.${(v >>> 8) & 255}` : ""),
  (s) => (s ? s.split(".").reduce((m, x, i) => m + +x * 2 ** (24 - 8 * i), 0) : 0));
/**
 * A pattern chain (autopickup exceptions, message types), head first.  Import rebuilds it with
 * the option parser's own functions, which prepend: so in reverse, after freeing the rc's.
 */
const RULES = (head, action, free, add) => fn(
  () => chain(G[head], "next").map((e) => ({ pattern: js_string(e.pattern), action: action(e) })),
  (_v, _p, list) => { free(); for (const r of [...list].reverse()) add(r); },
);
// (no autopickup pattern holds a '"': the game's own come through this parse too)
const APE = RULES("apelist", (e) => (e.grab ? "always pick up" : "never pick up"), free_autopickup_exceptions,
  (r) => add_autopickup_exception(_(`"${r.action === "always pick up" ? "<" : ">"}${r.pattern}"`)));
// a rule's MSGTYP_* and its wire action; import adds the rule with its exact pattern (one set
// in the game may hold a '"', which an rc MSGTYPE= line cannot)
const MSGTYPE_ACTIONS = [[MSGTYP_NORMAL, "show"], [MSGTYP_NOREP, "suppress repeats"], [MSGTYP_NOSHOW, "hide"], [MSGTYP_STOP, "stop for acknowledgement"]];
const MSGTYPES = RULES("plinemsg_types", (e) => MSGTYPE_ACTIONS.find(([t]) => t === e.msgtype)?.[1] ?? "show", msgtype_free,
  (r) => msgtype_add(MSGTYPE_ACTIONS.find(([, a]) => a === r.action)[0], _(r.pattern)));
// the key bindings a player changed (rc BIND lines, #bind), as cmd.c get_changed_key_binds()
// lists them: the Cmd.cmdbinds entries marked userbind that bind a command to another key than
// its own (oldest first), then "nothing" for each key a command has by default but no entry
// binds; import binds them again (bind_key(), which unbinds for "nothing") on a rebuilt table
const KEY_NAMES = { 32: "<space>", 10: "<enter>", 27: "<esc>", 127: "<del>" };
const keyName = (c) => KEY_NAMES[c] ?? (c & 0x80 ? "M-" : "") + ((c & 0x7f) < 32 ? "^" + String.fromCharCode((c & 0x7f) + 64) : String.fromCharCode(c & 0x7f));
const keyCode = inverse(keyName, 256);
/** extcmdlist[] up to its terminator. */
const extcmds = () => { const out = []; for (let i = 0; extcmdlist[i].ef_txt; i++) out.push(extcmdlist[i]); return out; };
const BINDINGS = fn(
  () => {
    const out = [], bound = new Set();
    for (const b of chain(G.Cmd.cmdbinds, "next")) {
      bound.add(b.key);
      if (b.userbind && b.cmd && b.cmd.key !== b.key) out.unshift({ key: keyName(b.key), command: js_string(b.cmd.ef_txt) + (b.param ? `(${js_string(b.param)})` : "") });
    }
    for (const e of extcmds()) if (e.key && !bound.has(e.key)) out.push({ key: keyName(e.key), command: "nothing" });
    return out;
  },
  (_v, _p, list) => {
    // the ruleset's command table, then the direction layout and restOnSpace (FIELDS.md 4.6),
    // the special keys the rc bound kept; then the saved bindings
    const sp = G.Cmd.spkeys, keep = chars.slice(sp, sp + NUM_NHKF);
    cmdbind_freeall();
    reset_commands(1);
    chars.set(keep, sp);
    reset_commands(0);
    for (const b of list) bind_key(keyCode(b.key), _(b.command), 1);
  },
);
// AUTOCOMPLETE options: the engine marks every command it flipped with AUTOCOMP_ADJ
const AUTOCOMPLETIONS = fn(
  () => extcmds().filter((e) => e.flags & AUTOCOMP_ADJ).map((e) => ({ command: js_string(e.ef_txt), enabled: !!(e.flags & AUTOCOMPLETE) })),
  (_v, _p, list) => {
    // the boot game's flips (its rc file's) are undone first: the record lists every deviation
    for (const e of extcmds()) if (e.flags & AUTOCOMP_ADJ) e.flags = (e.flags ^ AUTOCOMPLETE) & ~AUTOCOMP_ADJ;
    for (const a of list) parseautocomplete(_((a.enabled ? "" : "!") + a.command), 1);
  },
);
/** GameplayFlags (FIELDS.md 4.6): the options a game keeps (flags, iflags, a11y). */
export const GAMEPLAY_FLAGS = T([
  ...rows(`acoustics autoDig=autodig autoQuiver=autoquiver autoOpen=autoopen beginner mailEnabled=biff
    bonesEnabled=bones confirmTameAttack=confirm debugMode=debug exploreMode=explore helpEnabled=help
    tipsEnabled=tips tutorialEnabled=tutorial ignoreInterrupts=ignintr insuranceCheckpoint=ins_chkpt
    constantInventoryLetters=invlet_constant mentionDecor=mention_decor mentionWalls=mention_walls
    timedDelay=nap pickup pickupStolen=pickup_stolen pickupThrown=pickup_thrown pushOldWeapon=pushweapon
    quickFarsight=quick_farsight restOnSpace=rest_on_space safePet=safe_dog safeWait=safe_wait
    armorStatus=armorstatus darkRoom=dark_room goldUsesUnknownClass=goldX
    implicitUncursed=implicit_uncursed litCorridor=lit_corridor showOwnScores=end_own
    showExperience=showexp showScore=showscore showVersion=showvers silentBell=silent
    sortInventory=sortpack sparkleEffects=sparkle standoutMore=standout terrainStatus=terrainstatus
    showTime=time tombstone verboseCombat=verbose weaponStatus=weaponstatus showHeroAsRace=showrace
    travelCommandEnabled=travelcmd fruitCreated=made_fruit`, B, "flags."),
  ["pickupDropped", "flags.nopick_dropped", NOT],
  ...rows(`commandAssistance=cmdassist fireAssist=fireassist autoDescribe=autodescribe
    statusUpdates=status_updates combineMetaEscape=altmeta eightBitInput=wc_eight_bit_input
    extendedCommandMenu=extmenu inventorySelectionMenus=force_invmenu locationCommandMenu=herecmd_menu
    queryMenus=query_menu popupDialogs=wc_popup_dialog showDamageMessages=showdamage
    showPriceQuotes=pricequotes`, B, "iflags."),
  ...rows(`accessibleMessages=accessiblemsg announceMonsterSpots=mon_notices
    announceMonsterMovement=mon_movement announceMapChanges=glyph_updates`, B, "a11y."),
  `paranoidConfirmations=flags.paranoia_bits versionComponents=flags.versinfo
    autoUnlockActions=flags.autounlock pileLimit=flags.pile_limit scoreListTop=flags.end_top
    scoreListAround=flags.end_around messageHistoryLimit=iflags.msg_history
    pickupBurden=flags.pickup_burden vanquishedSort=flags.vanq_sortmode selectedPantheon=flags.pantheon`,
  ["suppressAlertsBefore", "flags.suppress_alert", ALERT],
  ["discoverySort", "flags.discosort", CHARS(enumOf("discoverySort").keys, "osca")],
  ["lootSort", "flags.sortloot", CHARS(enumOf("lootSort").keys, "nlf")],
  ["inventoryClassOrder", "flags.inv_order", CLASSES], ["pickupClasses", "flags.pickup_types", CLASSES],
  "menuStyle=flags.menu_style lootLetterStyle=flags.lootabc runDisplayMode=flags.runmode",
  ["disclosurePolicy", "flags.end_disclose", DISCLOSURE],
  ["directionKeyLayout", "iflags", KEY_LAYOUT],
  "menuInvertBehavior=iflags.menuinvertmode",
  ["previousMessageDisplay", "iflags.prevmsg_window", CHARS(keysOf("previousMessageDisplay"), "scfr")],
  ["autopickupExceptions", APE], ["messageRules", MSGTYPES],
  ["commandBindings", BINDINGS], ["commandAutocompletions", AUTOCOMPLETIONS],
]);

// ---- dungeon ------------------------------------------------------------------------------------------

/**
 * The dungeon key of dungeon number d: its name, except that a branch a module replaces keeps
 * the native name (FIELDS.md 4.1.1, "Replacing Sokoban") while dname shows the module's.
 */
export const dungeonKey = (d) => (d === G.dungeon_topology.d_sokoban_dnum ? "Sokoban" : js_string(G.dungeons[d].dname));
const dnumOf = (v) => (v._a - G.dungeons[0]._a) / v.constructor.size;
const AMASK = val(amaskAlignment, alignmentAmask);
const DFLAGS = "hellish=flags.hellish mazeLike=flags.maze_like rogueLike=flags.rogue_like unconnected=flags.unconnected";
const CHARSTR = val((c) => (c ? String.fromCharCode(c) : ""), (s) => (s ? s.charCodeAt(0) : 0));
/** one DungeonState.dungeons entry (FIELDS.md 11.1) over dungeons[d]. */
export const DUNGEON = T([
  ["displayName", "dname", fn((v) => dungeonKey(dnumOf(v)), (v, p, k) => { if (dnumOf(v) !== G.dungeon_topology.d_sokoban_dnum) STR.set(v, p, k); })],
  "prototype=proto", ["bonesKey", "boneid", CHARSTR],
  `fillLevel=fill_lvl themedRooms=themerms entryLevelNumber=entry_lev
    reachedLevelNumber=dunlev_ureached levelCount=num_dunlevs ledgerStart=ledger_start
    depthStart=depth_start`,
  ["alignment", "flags.align", AMASK], DFLAGS,
]);
const ENDPOINT = fn(
  (b, [p], ctx) => { const d = rd(b, p); return d.dnum >= G.n_dgns ? { kind: "unplaced" } : { kind: "level", level: ctx.levelId(d.dnum, d.dlevel), position: null }; },
  (b, [p], e, ctx) => { const d = rd(b, p); [d.dnum, d.dlevel] = e.kind === "unplaced" ? [G.n_dgns, 0] : ctx.dlevel(e.level); },
);
/** one DungeonState.branches entry (FIELDS.md 11.1) over a struct branch; type is BR_STAIR..BR_PORTAL. */
export const BRANCH = T([
  ["id", "id", ID("branch")], ["endpointA", "end1", ENDPOINT], ["endpointB", "end2", ENDPOINT],
  ["type", "type", LIST(keysOf("type", "branchRecord"))], ["endOrientation", "end1_up", INV((u) => (u ? "endpoint A upward" : "endpoint B upward"), 2)],
]);
/** one DungeonState.specialLevels entry (FIELDS.md 11.1) over a struct s_level. */
export const SPECIAL_LEVEL = T([
  ["key", "proto", STR], ["level", "dlevel", DLEVEL()],
  ["bonesKey", "boneid", CHARSTR], "variantCount=rndlevs", ["alignment", "flags.align", AMASK],
  ["flags", R(T(["town=flags.town", DFLAGS]))],
]);
// DungeonState.levelAnchors: wire name=X for dungeon_topology member d_X_level (X the wire name when alone)
const ANCHORS = `oracle medusa castle=stronghold valley sanctum waterPlane=water firePlane=fire airPlane=air earthPlane=earth
  astralPlane=astral questHome=qstart questLocate=qlocate questGoal=nemesis minesEnd=mineend sokobanEnd=sokoend asmodeus
  baalzebub bigRoom=bigroom fakeWizardPortal=portal juiblex knox orcus rogueLevel=rogue wizardTower1=wiz1 wizardTower2=wiz2
  wizardTower3=wiz3`;
const DNUM = val(dungeonKey, (k) => [...Array(G.n_dgns).keys()].find((d) => dungeonKey(d) === k));
/** DungeonState's scalar fields (FIELDS.md 11.1): dungeon_topology and friends. */
export const DUNGEON_STATE_SCALARS = T([
  ["mainDungeon", K("The Dungeons of Doom")],
  ...["mines", "quest", "sokoban", "tutorial", "tower"].map((d) => [`${d}Dungeon`, `dungeon_topology.d_${d}_dnum`, DNUM]),
  ["levelAnchors", "dungeon_topology", R(T(rows(ANCHORS, DLEVEL([0, 0]), "d_", "_level")))],
  ["planeBubbleTraversal", S("movebubbles.up", schar, INV((u) => (u ? "forward" : "reverse"), 2))],
  ["invocationPosition", "inv_pos.x,inv_pos.y", XY_OR_NULL((x, y) => !x && !y)],
]);

// nhlib.lua (loaded with themerms.lua) shuffles align = { "law", "neutral", "chaos" }
const LUA_ALIGN = { law: "lawful", neutral: "neutral", chaos: "chaotic" };
/** The themed-room alignment order of dungeon d's Lua state (null: not loaded). */
export function themeOrder(d) {
  const L = G.luathemes[d];
  if (!L) return null;
  const top = lua_gettop(L), out = [];
  lua_getglobal(L, _("align"));
  for (let i = 1; i <= 3; i++) {
    lua_pushinteger(L, i);
    lua_gettable(L, -2);
    out.push(LUA_ALIGN[js_string(lua_tolstring(L, -1, 0))]);
    lua_settop(L, -2);
  }
  lua_settop(L, top);
  return out;
}
/** Give a themed-room Lua state the alignment order `order` (import). */
export function setThemeOrder(L, order) {
  const top = lua_gettop(L);
  lua_getglobal(L, _("align"));
  order.forEach((a, i) => { lua_pushinteger(L, i + 1); lua_pushstring(L, _(Object.keys(LUA_ALIGN).find((k) => LUA_ALIGN[k] === a))); lua_settable(L, -3); });
  lua_settop(L, top);
}

// ---- knowledge ------------------------------------------------------------------------------------------

/** A seen-price bound; unseen is min 0UL - 1 above max 0. */
const PRICE = (lo, hi, m, unseen) => fn((o) => (o[lo] > o[hi] ? null : String(o[m])), (o, _, s) => { o[m] = s == null ? unseen : +s; });
/** one KnowledgeState.objectTypeKnowledge entry (FIELDS.md 11.2) over objects[otyp]. */
const OBJECT_TYPE_KNOWLEDGE = T([
  "nameKnown=oc_name_known encountered=oc_encountered", ["userName", "oc_uname", val(cstr, heapString)],
  ...["sell", "buy"].flatMap((k) => {
    const lo = `oc_${k}_minseen`, hi = `oc_${k}_maxseen`;
    return [[`${k}PriceMinimumSeen`, PRICE(lo, hi, lo, -1)], [`${k}PriceMaximumSeen`, PRICE(lo, hi, hi, 0)]];
  }),
]);
const SHOPBASE = () => enumOf("roomType").code("shop base");
const FEATURES = T([
  "fountains=nfount sinks=nsink altars=naltar thrones=nthrone graves=ngrave trees=ntree water lava ice shops=nshop temples=ntemple",
  ["altarAlignment", "msalign", LIST([null, "chaotic", "neutral", "lawful"])],
  // shoptype: 0 none or several; SHOPBASE - 1 (one below the first shop type) untended
  ["shopType", "shoptype", val((t) => (!t ? null : t === SHOPBASE() - 1 ? "untended" : enumOf("roomType").key(t)),
    (k) => (!k ? 0 : k === "untended" ? SHOPBASE() - 1 : enumOf("roomType").code(k)))],
]);
const MEMORY_FLAGS = T(rows(`notReachable=notreachable forgotten=forgot knownBones=knownbones oracle sokobanSolved=sokosolved
    bigRoom=bigroom castle castleTuneKnown=castletune valley sanctum=msanctum ludios
    rogueLevel=roguelevel questSummons=quest_summons questing vibratingSquare=vibrating_square`, B));
/** CemeteryEntry (FIELDS.md 9.8) over a struct cemetery: a level's bones (level.bonesinfo) and its overview's final resting places. */
export const CEMETERY_CHAIN = CHAIN_OF(struct_cemetery, "next", T(["who deathReason=how deathDatetime=when", ["position", "frpx,frpy", XY], "known=bonesknown"]));
/** one KnowledgeState.levelOverview entry (FIELDS.md 11.2) over a struct mapseen. */
const LEVEL_MEMORY = T([
  ["level", "lev", DLEVEL()],
  ["features", "feat", R(FEATURES)], ["flags", "flags", R(MEMORY_FLAGS)],
  ["customName", fn((m) => cstr(m.custom), (m, _p, t) => { m.custom = heapString(t); m.custom_lth = t == null ? 0 : t.length; })],
  ["rooms", fn(
    (m) => m.msrooms.map((r, i) => (r.seen || r.untended ? { room: `room:${i}`, seen: !!r.seen, untended: !!r.untended } : null)).filter(Boolean),
    (m, _, rs) => rs.forEach((r) => { const s = m.msrooms[num(r.room)]; s.seen = r.seen ? 1 : 0; s.untended = r.untended ? 1 : 0; }),
  )],
  ["finalRestingPlaces", "final_resting_place", CEMETERY_CHAIN],
  ["knownBranch", "br", fn((m) => (m.br ? `branch:${m.br.id}` : null), (m, _, id, ctx) => ctx.later(() => { m.br = id ? chain(G.branches, "next").find((b) => b.id === num(id)) ?? null : null; }))],
]);
/** KnowledgeState (FIELDS.md 11.2). */
export const KNOWLEDGE = T([
  ["objectDiscoveries", fn(
    () => { const out = []; for (let i = 0; i < NUM_OBJECTS; i++) if (G.disco[i]) out.push(OBJ().key(G.disco[i])); return out; },
    (_, __, keys) => {
      for (let i = 0; i < G.disco.length; i++) G.disco[i] = 0;
      // discover_object(): each class's discoveries fill its own slots, from bases[class] on
      for (const otyp of keys.map((k) => OBJ().code(k))) {
        let i = G.bases[objects[otyp].oc_class];
        while (G.disco[i]) i++;
        G.disco[i] = otyp;
      }
    },
  )],
  ["objectTypeKnowledge", KEYED("object", (i) => objects[i], OBJECT_TYPE_KNOWLEDGE)],
  // mapseenchn in ledger order (dungeon.c init_mapseen())
  ["levelOverview", "mapseenchn", fn(
    (v, [p], ctx) => Object.fromEntries(chain(G.mapseenchn, "next").map((m) => { const r = exportRec(m, LEVEL_MEMORY, ctx); return [r.level, r]; })),
    (v, [p], o, ctx) => CHAIN_OF(struct_mapseen, "next", LEVEL_MEMORY).set(v, [p], Object.values(o).sort((a, b) => num(a.level) - num(b.level)), ctx),
  )],
  ["eggKnowledge", fn(
    () => Object.fromEntries(MON().rows.filter(({ cIndex }) => G.mvitals[cIndex].mvflags & MV_KNOWS_EGG).map(({ key }) => [key, true])),
    (_, __, eggs) => MON().rows.forEach(({ key, cIndex }) => { const v = G.mvitals[cIndex]; v.mvflags = (v.mvflags & ~MV_KNOWS_EGG) | (eggs[key] ? MV_KNOWS_EGG : 0); }),
  )],
  EXT,
]);

// ---- progress --------------------------------------------------------------------------------------------

/** ProgressState.quest (FIELDS.md 11.3) over quest_status. */
const QUEST = T([
  `firstHomeReached=first_start metLeader=met_leader readinessRejections=not_ready
    leaderAngry=pissed_off questAssigned=got_quest leaderKilled=killed_leader
    firstLocateReached=first_locate metIntermediary=met_intermed finalQuestAssigned=got_final
    goalVisits=made_goal metNemesis=met_nemesis nemesisKilled=killed_nemesis fightingNemesis=in_battle
    cheatingDetected=cheater touchedArtifact=touched_artifact offeredArtifact=offered_artifact
    receivedThanks=got_thanks`, ...rows("leaderGender=ldrgend nemesisGender=nemgend deityGender=godgend", E("gender")),
  "leaderDead=leader_is_dead", ["leader", "leader_m_id", HID("monster")],
]);
/** artifact.c artiexist[i] (index 0 is a dummy) and artidisco[i] (0: empty). */
const artifactState = (i) => nth(struct_arti_info, staticAddr("artiexist"), i);
const artidisco = (i) => cell(short, staticAddr("artidisco") + 2 * i);
/** one ProgressState.artifacts entry (FIELDS.md 11.3) over artiexist[i]. */
const ARTIFACT_STATE = T(rows(`exists found gift wish named viaDip=viadip levelDefined=lvldef bones randomlyGenerated=rndm`, B));
/** one ProgressState.monsterVitality entry (FIELDS.md 11.3) over mvitals[pm]. */
export const VITALITY = T([
  "born died",
  ...[["genocided", G_GENOD, G_NOCORPSE], ["extinct", G_EXTINCT, 0]].map(([w, b, c]) => [w, fn((v) => !!(v.mvflags & b), (v, _, x) => { if (x) v.mvflags |= b | c; })]),
  "seenClose=seen_close", ["photographed", "photographed", B],
]);
/** The mvflags bit that is not progress: no corpse for this species (allmain.c; genocide adds it). */
export const noCorpse = (i) => (mons[i]?.geno ?? 0) & G_NOCORPSE;
/** one ProgressState.delayedKillers entry (FIELDS.md 11.3) over a struct kinfo; IMMEDIATE_KILLER is killer itself. */
const KILLER = [["format", "format", LIST(keysOf("format", "delayedKiller"))], ["name", "name", STR]];
const IMMEDIATE_KILLER = T(KILLER);
/** ProgressState (FIELDS.md 11.3); import after KNOWLEDGE (the egg bits of mvitals stay). */
export const PROGRESS = T([
  ["quest", "quest_status", R(QUEST)],
  ["artifacts", KEYED("artifact", artifactState, ARTIFACT_STATE)],
  ["artifactDiscoveryOrder", fn(
    () => enumOf("artifact").rows.map((_, i) => artidisco(i)[0]).filter(Boolean).map((a) => enumOf("artifact").key(a)),
    (_, __, keys) => enumOf("artifact").rows.forEach((_, i) => { artidisco(i)[0] = keys[i] ? enumOf("artifact").code(keys[i]) : 0; }),
  )],
  ["monsterVitality", KEYED("monster", (i) => G.mvitals[i], VITALITY, (v, i) => { v.mvflags = (v.mvflags & MV_KNOWS_EGG) | noCorpse(i); })],
  ["remainingOracles", fn(oracleKeys, (_, __, keys) => setOracles(keys))],
  ["castleTune", "tune", STR],
  ["immediateKiller", fn((_, __, ctx) => (chars[G.killer.name] ? exportRec(G.killer, IMMEDIATE_KILLER, ctx) : null),
    (_, __, r, ctx) => { if (r) importRec(G.killer, IMMEDIATE_KILLER, r, ctx); else chars[G.killer.name] = 0; })],
  ["delayedKillers", "killer.next", CHAIN_OF(struct_kinfo, "next", T(["property=id", ...KILLER]))],
  EXT,
]);

// rumors.c oracle_loc[] holds offsets into the oracles file; the file's own header lists them all
// in order: entry 0 is the scornful (special) oracle, entry k the k-th ordinary one
let oracleOffsets = null;
/** rumors.c oracle_loc[0 .. oracle_cnt - 1] as oracle keys ("oracle 3", "scornful oracle"). */
function oracleKeys() {
  if (!oracleOffsets) {
    const [, bytes] = dataFiles().find(([p]) => /(^|\/)oracles$/.test(p));
    const lines = (typeof bytes === "string" ? bytes : new TextDecoder("latin1").decode(bytes)).split("\n");
    oracleOffsets = lines.slice(2, 2 + parseInt(lines[1], 10)).map((l) => parseInt(l, 16));
  }
  const key = (off) => { const k = oracleOffsets.indexOf(off); return k === 0 ? "scornful oracle" : `oracle ${k}`; };
  return Array.from({ length: G.oracle_cnt }, (_, i) => key(G.oracle_loc[i]));
}
/** Set oracle_loc / oracle_cnt from oracle keys (import); oracle_flg 1: the offsets are loaded. */
function setOracles(keys) {
  oracleKeys();
  G.oracle_cnt = keys.length;
  if (!keys.length) return;
  G.oracle_loc = mem(keys.length * 8);
  keys.forEach((k, i) => { G.oracle_loc[i] = oracleOffsets[k === "scornful oracle" ? 0 : +k.slice(7)]; });
  G.oracle_flg = 1;
}

// ---- static overlays: objects[] slot definitions (FIELDS.md 11.4) ---------------------------------------

/** The key of object table slot i: an object type or an appearance-only slot. */
export const slotKey = (i) => appearanceKey(i) ?? OBJ().key(i);
/** The objects[] slot of a key slotKey() made. */
export const slotIndex = (k) => (/^(scroll|wand) appearance: /.test(k) ? enumOf("objectAppearance").code(k) : OBJ().code(k));
// oc_dir: a wand's or spellbook's direction, a weapon-like object's strike mode, else none
const DIRECTIONS = ["not applicable", "non-directional", "immediate", "ray"];
const STRIKES = ["none", "piercing", "slashing", "piercing and slashing", "whacking", "piercing and whacking", "slashing and whacking", "piercing, slashing, and whacking"];
const directionKey = (i, d) => {
  const cls = enumOf("objectClass").key(objects[i].oc_class);
  if (cls === "wand" || cls === "spellbook") return DIRECTIONS[d];
  return ["weapon", "tool", "iron ball", "chain", "gem"].includes(cls) ? STRIKES[d] : "none";
};
/** An object table slot's definition overlay (appearance slots omit probability and direction). */
export function definitionRecord(i) {
  const o = objects[i], d = o.oc_descr_idx;
  const r = {
    unidentifiedDescription: cstr(obj_descr[d].oc_descr), color: enumOf("color").key(o.oc_color),
    material: enumOf("material").key(o.oc_material), tough: !!o.oc_tough,
    descriptionSource: d === i ? null : slotKey(d),
  };
  if (!appearanceKey(i)) Object.assign(r, { generationProbability: o.oc_prob, directionBehavior: directionKey(i, o.oc_dir) });
  return r;
}
/** Write an object slot's definition overlay back (import; appearance slots keep oc_prob and oc_dir). */
export function setDefinition(i, r) {
  const o = objects[i];
  o.oc_descr_idx = r.descriptionSource == null ? i : slotIndex(r.descriptionSource);
  o.oc_color = enumOf("color").code(r.color);
  o.oc_material = enumOf("material").code(r.material);
  o.oc_tough = r.tough ? 1 : 0;
  if (r.generationProbability !== undefined) {
    o.oc_prob = r.generationProbability;
    o.oc_dir = DIRECTIONS.includes(r.directionBehavior) ? DIRECTIONS.indexOf(r.directionBehavior) : Math.max(0, STRIKES.indexOf(r.directionBehavior));
  }
}

// ---- command context (FIELDS.md 12.1) ---------------------------------------------------------------------

/** align_shift()'s cached move when it is the current move, else 0. */
const alignCacheMove = () => { const m = staticCell("align_shift.oldmoves", long)?.[0] ?? 0; return m === G.moves ? m : 0; };
const REPEAT_KINDS = { [CMDQ_KEY]: "key", [CMDQ_EXTCMD]: "command", [CMDQ_DIR]: "direction", [CMDQ_INT]: "integer" };
/** The repeat queue (CQ_REPEAT) as RepeatCommandEntry records; import rebuilds it with cmd.c's cmdq_add_*(). */
const REPEAT = fn(
  () => chain(G.command_queue[CQ_REPEAT], "next").map((q) => {
    const kind = REPEAT_KINDS[q.typ] ?? "user input";
    return kind === "key" ? { kind, character: String.fromCharCode(q.key & 255) }
      : kind === "command" ? { kind, command: js_string(q.ec_entry.ef_txt) }
        : kind === "direction" ? { kind, direction: { dx: q.dirx, dy: q.diry, dz: q.dirz } }
          : kind === "integer" ? { kind, value: q.intval } : { kind };
  }),
  (_, __, list) => {
    cmdq_clear(CQ_REPEAT);
    for (const e of list) {
      if (e.kind === "key") cmdq_add_key(CQ_REPEAT, e.character.charCodeAt(0));
      else if (e.kind === "command") cmdq_add_ec(CQ_REPEAT, extcmds().find((x) => js_string(x.ef_txt) === e.command).ef_funct);
      else if (e.kind === "direction") cmdq_add_dir(CQ_REPEAT, e.direction.dx, e.direction.dy, e.direction.dz);
      else if (e.kind === "integer") cmdq_add_int(CQ_REPEAT, e.value);
      else cmdq_add_userinput(CQ_REPEAT);
    }
  },
);
// lock.c xlock: picktyp is the tool's object type when picking, 1 / 0 (blade / blunt) when forcing;
// door is a square of levl[COLNO][ROWNO] (column-major)
const PICKS = ["skeleton key", "lock pick", "credit card"];
const LOCK = T([
  "usedTurns=usedtime successChance=chance",
  ["method", fn((x) => { const key = x.picktyp > 1 ? OBJ().key(x.picktyp) : null; return PICKS.includes(key) ? { kind: "picking", tool: key } : { kind: "forcing", force: x.picktyp ? "blade" : "blunt" }; },
    (x, _, m) => { x.picktyp = m.kind === "picking" ? OBJ().code(m.tool) : m.force === "blade" ? 1 : 0; })],
  "magicKey=magic_key", ["box", "box", OBJ_REF],
  ["door", fn((x) => { if (!x.door) return null; const i = (x.door._a - G.level.locations[0][0]._a) / x.door.constructor.size; return [(i / ROWNO) | 0, i % ROWNO]; },
    (x, _, d) => { if (d) x.door = G.level.locations[d[0]][d[1]]; })],
]);
/** CommandContextState.lockAttempt over xlock: null when no lock is being worked on. */
const LOCK_ATTEMPT = fn(
  (_, __, ctx) => { const x = G.xlock; return !x.box && !x.door && !x.usedtime ? null : exportRec(x, LOCK, ctx); },
  (_, __, r, ctx) => {
    const x = G.xlock;
    memset(x._a, 0, x.constructor.size);
    if (!r) return;
    // (the single tagged `target` of early version-1 writers, which FIELDS.md 12.1 has readers
    // accept when box and door are both null; export never writes it)
    const t = !r.box && !r.door ? r.target : null;
    importRec(x, LOCK, { ...r, door: r.door ?? (t?.kind === "door" ? t.position : null), box: r.box ?? (t?.kind === "box" ? t.object : null) }, ctx);
  },
);
const HUNGER = () => keysOf("savedMealHungerCategory");
/** CommandContextState (FIELDS.md 12.1): svc.context and the other per-command globals. */
export const COMMAND_CONTEXT = T([
  "wizardCount=context.no_of_wizards", ["runMode", "context.run", E("commandRunMode", "cValue")],
  ["startingPet", "context.startingpet_mid", HID("monster")], ["startingPetSpecies", "context.startingpet_typ", NMON],
  ["currentFruit", "context.current_fruit", HID("fruit")],
  `mysteriousForceCounter=context.mysteryforce randomizedEscapeIntroducer=context.rndencode warningLevel=context.warnlevel
    nextAttributeCheckMove=context.next_attrib_check nextClairvoyanceMove=context.seer_turn lastSnickersneeMove=context.snickersnee_turn
    lastStethoscopeMove=context.stethoscope_seq makeObjectTrapWarningCount=mkot_trap_warn_count tipsShown=context.tips jingle=context.jingle`,
  ...rows(`travel firstTravelStep=travel1 forceFight=forcefight suppressPickup=nopick madeAmulet=made_amulet
    monstersMoving=mon_moving movementInProgress=mv objectBypassesPresent=bypasses
    doorOpenedThisMonsterTurn=door_opened resumeWish=resume_wish`, B, "context."),
  ["heroMovesThisCycle", K(true)],
  ["lockAttempt", LOCK_ATTEMPT],
  // context.digging.level: null when no generated level is remembered (dlevel 0 or -1)
  ["digging", "context.digging", R(T([
    "effort", ["level", "level", DLEVEL([0, 0])], ["position", "pos.x,pos.y", XY], "lastDigMove=lastdigtime down chewing=chew warned quiet"]))],
  ["tin", "context.tin", R(T([["object", "tin", OBJ_REF], "usedTurns=usedtime requiredTurns=reqtime"]))],
  ["spellbook", "context.spbook", R(T([["object", "book", OBJ_REF], "remainingDelay=delay"]))],
  ["takeoff", "context.takeoff", R(T(["remainingMask=mask currentMask=what remainingDelay=delay cancelledPuttingOn=cancelled_don verb=disrobing"]))],
  ["meal", "context.victual", R(T([["object", "piece", OBJ_REF],
    `usedTurns=usedtime requiredTurns=reqtime nutritionPerTurnCode=nmod couldChoke=canchoke
      fullWarningGiven=fullwarn eating resetAtTurnEnd=doreset`]))],
  ["engraving", "context.engraving", R(T([
    "text", ["nextCharacterIndex", fn((e) => (e.nextc ? e.nextc - e.text : 0), (e, _, n) => { e.nextc = e.text + n; })],
    // engrave.c: the stylus is a carried object, or the static hands_obj for a finger, which has
    // no record: written null, and a started engraving with none is read as a finger's
    ["stylus", "stylus", fn(
      (e, p, ctx) => (chain(G.invent, "nobj").some((o) => o._a === e.stylus?._a) ? OBJ_REF.get(e, p, ctx) : null),
      (e, p, r, ctx) => (r ? OBJ_REF.set(e, p, r, ctx) : (e.stylus = e.type ? hands_obj : null)),
    )],
    // type 0 (nothing being engraved) is "none" here; an Engraving record's type is never 0
    ["type", "type", LIST(keysOf("type", "engravingContext"))], ["position", "pos.x,pos.y", XY],
    "actionCount=actionct"]))],
  ["warningTarget", "context.warntype", R(T([...rows("objectTraits=obj polymorphedTraits=polyd", BITS(flagPairs("migrationTrait"))),
    ["species", "speciesidx", NMON]]))],
  ["polearm", "context.polearm", R(T([["lastTarget", "hitmon", REF("monsters")]]))],
  ["splitObjects", "context.objsplit", R(T(rows("parent=parent_oid child=child_oid", HID("object"))))],
  ["tribute", "context.tribute", R(T(["enabled bookStocked=bookstock deathNoticed=Deathnotice"]))],
  ["novel", "context.novel", R(T([["object", "id", HID("object")], "passageCount=count",
    ["passageIndices", fn((n) => Array.from({ length: n.count }, (_, i) => chars[n.pasg + i]), (n, _, xs) => xs.forEach((x, i) => { chars[n.pasg + i] = x; }))]]))],
  // the castle prize's id member is (sic) castle_prize_old; each prize's type is the _otyp member
  ["achievementTracking", "context.achieveo", R(T([
    ...[["mines", "mines_prize_oid"], ["sokoban", "soko_prize_oid"], ["castle", "castle_prize_old"]].flatMap(([w, id]) => {
      const t = id.replace(/_o[il]d$/, "_otyp");
      return [[`${w}Prize`, id, HID("object")], [`${w}PrizeType`, fn((a) => (a[id] ? OBJ().key(a[t]) : null), (a, _, k) => { a[t] = k ? OBJ().code(k) : 0; })]];
    }),
    "minetownReached=minetn_reached"]))],
  ["lifeLists", "context.lifelist", R(T(["seenUpClose=total_seen_upclose", ["photographed", "total_photographed", L]]))],
  ["repeatCommand", REPEAT],
  EXT,
  ["lastPushedBoulder", "bldrpush_oid", HID("object")],
  `lastBoulderPushMessageMove=bldrpushtime lastMonsterCombatNoiseMove=noisetime lastMonsterCombatNoiseWasFar=far_noise
    lastWarningWailMove=wailmsg lastShopkeeperFollowMessageMove=followmsg`,
  ["lastShopkeeperPickComplaintMove", S("pick_pick.pickmovetime", long, L)],
  "deferredDecorPending=iflags.defer_decor",
  // makemon.c align_shift()'s cache, which only a later level creation in the same move reads:
  // a cache from an earlier move is written as move 0 and level null (FIELDS.md 12.1)
  ["monsterAlignmentCacheMove", fn(() => String(alignCacheMove()), S("align_shift.oldmoves", long, L).set)],
  ["monsterAlignmentCacheSpecialLevel", fn(
    (_, __, ctx) => { const p = alignCacheMove() && staticCell("align_shift.lev", ptr_to("struct_s_level"))?.[0]; return p ? ctx.levelId(p.dlevel.dnum, p.dlevel.dlevel) : null; },
    (_, __, id, ctx) => { staticToSet("align_shift.lev", ptr_to("struct_s_level"))[0] = id ? chain(G.sp_levchn, "next").find((s) => ctx.levelId(s.dlevel.dnum, s.dlevel.dlevel) === id) ?? null : null; },
  )],
  "lastReportedBurden=oldcap inventoryLetterCursor=lastinvnr",
  ["rememberedTravelTarget", "iflags.travelcc.x,iflags.travelcc.y", XY_OR_NULL((x) => x <= 0)], // none: 0, as upstream resets it
  "unsafeWaitWarningCount=did_nothing_flag unsafeSearchWarningCount=already_found_flag",
  ["lastHitPosition", "bhitpos.x,bhitpos.y", XY],
  "lastMonsterCorpseDestroyed=disintegested",
  // eat.c newuhs(): save_hs is the hunger state before a meal while saved_hs says one is kept
  ["savedMealHungerCategory", fn(
    () => (staticCell("newuhs.saved_hs", schar)?.[0] ? HUNGER()[staticCell("newuhs.save_hs", unsigned)[0]] : null),
    (_, __, k) => { staticToSet("newuhs.saved_hs", schar)[0] = k ? 1 : 0; staticToSet("newuhs.save_hs", unsigned)[0] = k ? HUNGER().indexOf(k) : 0; },
  )],
]);

// ---- history (FIELDS.md 12.2) --------------------------------------------------------------------------
// The tty keeps message history in the message window's rows: data[i] for i < rows (the
// msg_history capacity), maxrow the slot the next message is written to and maxcol the ^P recall
// cursor; gt.toplines is the pending line that enters history when the next message replaces it.

const GAMELOG_ATTRS = () => flagPairs("gameLogAttribute");
/** HistoryState's fields besides the message ring. */
const HISTORY_SCALARS = T([
  "repeatSuppressionMessage=prevmsg lastMessageKind=iflags.last_msg",
  ["lastHidingMonster", "last_hider", HID("monster")],
  ["whatDoesIntroShown", S("dowhatdoes.once", schar, B)],
  ["versionInformationInitialized", "lua_ver", fn((v, [p]) => chars[rd(v, p)] !== 0, (v, [p], x) => {
    if (x) get_lua_version(); // (it fills lua_ver)
    else chars[rd(v, p)] = 0;
  })],
  "simpleOptionsHelpEnabled=simple_options_help warningArtifactVisibleMonsterCount=warn_obj_cnt autoSelectHintWithoutConfirmationCount=A_first_hint autoSelectHintWithConfirmationCount=A_second_hint",
  ["returningWeaponMessageCooldownMove", S("return_from_mtoss.do_not_annoy", long, L)],
  ["elementalSiegeMessageCooldownMove", S("elemental_clog.msgmv", long, L)],
  ["nextCleaverSweepDirection", S("hitum_cleave.clockwise", schar, LIST(["counterclockwise", "clockwise"]))],
  ["pendingDelayedShapeChange", S("mvl_change", int, typed("pendingDelayedShapeChange"))],
  ["lastCannibalismCheckMove", S("maybe_cannibal.ate_brains", long, L)],
  "lastMentionedDecor=iflags.prev_decor",
  ["gameLog", fn(
    () => chain(G.gamelog, "next").map((g) => ({ move: String(g.turn), text: js_string(g.text), attributes: bitsKeys(g.flags, GAMELOG_ATTRS()) })),
    (_v, _p, list) => { G.gamelog = null; for (const g of list) gamelog_add(keysBits(g.attributes, GAMELOG_ATTRS()), +g.move, _(g.text)); },
  )],
]);
const msgWindow = () => wins[G.WIN_MESSAGE];
const rowText = (cw, i) => (cw.data[i] && chars[cw.data[i]] ? js_string(cw.data[i]) : null);
/** HistoryState of the game in memory. */
export function historyState(ctx) {
  const cw = msgWindow(), n = cw.rows, next = cw.maxrow, messages = [], wishes = [];
  for (let k = 0; k < n; k++) {
    const i = (next + k) % n, t = rowText(cw, i);
    if (t !== null) messages.push({ text: t, move: messageMove(i) });
  }
  const a = staticAddr("wish_history"), wnext = staticCell("wish_history_idx", int)[0];
  for (let k = 0; k < MAX_WISH_HISTORY; k++) {
    const p = u32[(a >> 2) + ((wnext + k) % MAX_WISH_HISTORY)];
    if (p) wishes.push(js_string(p));
  }
  return {
    messages,
    pendingMessage: chars[G.toplines] ? { text: js_string(G.toplines), move: messageMove(-1) } : null,
    messageRecallOffset: (next - cw.maxcol + n) % n,
    oldestAtNextWrite: rowText(cw, next) !== null,
    ...exportRec(G, HISTORY_SCALARS, ctx),
    wishHistory: wishes,
  };
}
/** Put HistoryState back into the tty ring and the game's globals. */
export function setHistoryState(h, ctx) {
  const cw = msgWindow(), n = cw.rows, list = h.messages.slice(-n);
  for (let i = 0; i < n; i++) if (cw.data[i]) chars[cw.data[i]] = 0;
  // oldestAtNextWrite: the oldest entry is at the next-write slot (0), then the empty slots, then
  // the others; otherwise the entries are contiguous from slot 0 and the next write follows them
  const old = h.oldestAtNextWrite, next = old ? 0 : list.length % n;
  list.forEach((m, k) => {
    const i = old && k ? n - list.length + k : k;
    if (!cw.data[i] || cw.datlen[i] < m.text.length + 1) {
      const len = (m.text.length + 8) & ~7;
      cw.data[i] = mem(len);
      cw.datlen[i] = len;
    }
    put_string(cw.data[i], m.text);
    setMessageMove(i, m.move);
  });
  setMessageMove(-1, h.pendingMessage?.move);
  cw.maxrow = next;
  cw.maxcol = (next - (h.messageRecallOffset ?? 0) + n) % n;
  put_string(G.toplines, h.pendingMessage?.text ?? "");
  importRec(G, HISTORY_SCALARS, h, ctx);
  const a = staticAddr("wish_history"), wishes = h.wishHistory ?? [];
  wishes.forEach((w, i) => { u32[(a >> 2) + i] = heapString(w); });
  staticCell("wish_history_idx", int)[0] = wishes.length % MAX_WISH_HISTORY;
}

// ---- script state (FIELDS.md 11.5) -----------------------------------------------------------------------

// nh.callback() registrations (nhlua.c): the counts in nhcb_counts[], the Lua side in
// nhlib.lua's nh_callback_set / nh_callback_rm; wire array -> [callback, registry enumeration]
const HANDLERS = { commandBefore: NHCB_CMD_BEFORE, levelEnter: NHCB_LVL_ENTER, levelLeave: NHCB_LVL_LEAVE, endTurn: NHCB_END_TURN };
const handler = (w) => enumOf(`${w}Handler`).rows[0];
function luaCall(name, ...args) {
  const L = G.luacore;
  lua_getglobal(L, _(name));
  for (const a of args) lua_pushstring(L, a);
  lua_callk(L, args.length, 0, 0, 0);
}
const CALLBACKS = fn(
  () => Object.fromEntries(Object.entries(HANDLERS).map(([w, i]) => [w, G.nhcb_counts[i] ? [handler(w).key] : []])),
  (_v, _p, r) => Object.entries(HANDLERS).forEach(([w, i]) => {
    const want = r[w].length ? 1 : 0, f = _(handler(w).luaFunction);
    for (; G.nhcb_counts[i] < want; G.nhcb_counts[i]++) luaCall("nh_callback_set", G.nhcb_name[i], f);
    for (; G.nhcb_counts[i] > want; G.nhcb_counts[i]--) luaCall("nh_callback_rm", G.nhcb_name[i], f);
  }),
);
// nhlua.c nhcore_call_available[]: the one-shot tutorial entry and exit hooks, cleared together
const GATES = [NHCORE_ENTER_TUTORIAL, NHCORE_LEAVE_TUTORIAL];
const TUTORIAL_HOOKS = fn(
  () => !!chars[staticAddr("nhcore_call_available") + GATES[0]],
  (_v, _p, x) => GATES.forEach((g) => { chars[staticAddr("nhcore_call_available") + g] = x ? 1 : 0; }),
);
// questpgr.c questlua: quest.lua's cached interpreter (engines without the cache: never loaded)
const QUEST_TEXT = fn(
  () => !!staticCell("questlua", ptr_to("void"))?.[0],
  (_v, _p, loaded) => {
    const q = staticCell("questlua", ptr_to("void"));
    if (!q || !!q[0] === loaded) return;
    if (!loaded) return free_questpager();
    q[0] = loadLua(_(QTEXT_FILE));
  },
);
/** A sandboxed Lua state with script `file` loaded, as com_pager_core() and makerooms() make them. */
export function loadLua(file) {
  const sp = stack_frame(), sbi = stack_struct(struct_nhl_sandbox_info);
  Object.assign(sbi, { flags: NHL_SB_SAFE, memlimit: 1 << 20, steps: 0, perpcall: 1 << 20 });
  const L = nhl_init(sbi);
  nhl_loadlua(L, file);
  stack_pop(sp);
  return L;
}
/** ScriptState.data: nh.callback() registrations, the tutorial hooks, the quest-text Lua state. */
export const SCRIPT_DATA = T([["callbacks", CALLBACKS], ["tutorialTransitionAvailable", TUTORIAL_HOOKS], ["questTextLoaded", QUEST_TEXT]]);

// ---- hero (FIELDS.md 5.1) ----------------------------------------------------------------------------------

const ATTRIBUTE_NAMES = ["strength", "intelligence", "wisdom", "dexterity", "constitution", "charisma"]; // A_STR..A_CHA
/** u.acurr .. u.atime: six struct attribs; each attribute record takes one of each. */
const ATTRIBUTE_PARTS = { current: "acurr", maximum: "amax", bonus: "abon", exercise: "aexe", temporary: "atemp", temporaryTimeout: "atime" };
const ATTRIBUTES = fn(
  (u) => Object.fromEntries(ATTRIBUTE_NAMES.map((a, i) => [a, Object.fromEntries(Object.entries(ATTRIBUTE_PARTS).map(([w, m]) => [w, chars[u[m].a + i]]))])),
  (u, _, r) => ATTRIBUTE_NAMES.forEach((a, i) => Object.entries(ATTRIBUTE_PARTS).forEach(([w, m]) => { chars[u[m].a + i] = r[a][w]; })),
);
/** An AttributeSet (six values) of one struct attribs member. */
const ATTRIBUTE_SET = fn(
  (u, [p]) => Object.fromEntries(ATTRIBUTE_NAMES.map((a, i) => [a, chars[rd(u, p).a + i]])),
  (u, [p], r) => ATTRIBUTE_NAMES.forEach((a, i) => { chars[rd(u, p).a + i] = r[a]; }),
);
const PROPERTY_PARTS = ["intrinsic", "extrinsic", "blocked"];
const PROPERTIES = KEYED("property", (i, u) => u.uprops[i], T(PROPERTY_PARTS.map((k) => [k, k, L])));
/** A room-number string (u.urooms ...): room ids, each char minus ROOMOFFSET. */
const ROOMS = fn(
  (u, [p]) => { const a = rd(u, p), out = []; for (let i = 0; chars[a + i]; i++) out.push(`room:${chars[a + i] - ROOMOFFSET}`); return out; },
  (u, [p], ids) => { const a = rd(u, p); ids.forEach((id, i) => { chars[a + i] = num(id) + ROOMOFFSET; }); chars[a + ids.length] = 0; },
);
const TRAP_KINDS = () => keysOf("kind", "heroTrapState"); // TT_*
const HERO_TRAP = fn(
  (u) => ({ kind: u.utrap ? TRAP_KINDS()[u.utraptype] : "none", remainingTurns: u.utrap }),
  (u, _, t) => { u.utrap = t.remainingTurns; u.utraptype = TRAP_KINDS().indexOf(t.kind); },
);
// the under-ball glyphs; never set before a punishment (0), which the reference writes as unexplored
const UNDER_BALL = fn(
  (u, [p]) => (!rd(u, p) && !G.uball ? { kind: "unexplored" } : glyphRecord(rd(u, p))),
  (u, [p], g) => { u[p[0]] = g.kind === "unexplored" && !G.uball ? 0 : glyphNumber(g); },
);
/** u.ualignbase[i] (an schar array member). */
const ALIGN_BASE = (i) => fn(
  (u, [p]) => enumOf("alignment", "cValue").key(chars[rd(u, p) + i]),
  (u, [p], k) => { chars[rd(u, p) + i] = enumOf("alignment", "cValue").code(k); },
);
const BC_ORDER = [[], ["ball", "chain"], ["chain", "ball"]]; // BCPOS_DIFFER, BCPOS_CHAIN (chain on top), BCPOS_BALL
// equipment wire field -> [global object pointer, its worn mask]
const SLOTS = { primaryWeapon: ["uwep", W_WEP], secondaryWeapon: ["uswapwep", W_SWAPWEP], quiver: ["uquiver", W_QUIVER], armor: ["uarm", W_ARM],
  cloak: ["uarmc", W_ARMC], helmet: ["uarmh", W_ARMH], shield: ["uarms", W_ARMS], gloves: ["uarmg", W_ARMG], boots: ["uarmf", W_ARMF],
  shirt: ["uarmu", W_ARMU], amulet: ["uamul", W_AMUL], leftRing: ["uleft", W_RINGL], rightRing: ["uright", W_RINGR], facewear: ["ublindf", W_TOOL],
  skin: ["uskin", W_ARM | I_SPECIAL], ball: ["uball", W_BALL], chain: ["uchain", W_CHAIN] };
/**
 * A global object pointer (uwep ...) as a typed reference.  The hero a tutorial suspended
 * (ctx.suspended: its inventory chain) has no slot pointers: its objects keep their worn masks.
 */
const WORN = (wire) => {
  const [name, mask] = SLOTS[wire];
  return fn(
    (_, __, ctx) => (ctx.suspended ? OBJ_REF.get({ o: chain(ctx.suspended.invent, "nobj").find((o) => (o.owornmask & mask) === mask) ?? null }, [["o"]], ctx)
      : OBJ_REF.get(G, [[name]], ctx)),
    (_, __, r, ctx) => { if (!ctx.suspended) OBJ_REF.set(G, [[name]], r, ctx); },
  );
};
const EQUIPMENT = T([
  ...Object.keys(SLOTS).slice(0, 15).map((w) => [w, WORN(w)]),
  ["showBashingReminder", ACTIVE(fn(() => !!G.unweapon, (_, __, x) => { G.unweapon = x ? 1 : 0; }), false)],
]);
const SKILL_STATE = T([
  ["slots", "weapon_slots", I], "advances=skills_advanced",
  ["advancementHistory", fn(
    (u) => Array.from({ length: u.skills_advanced }, (_, i) => enumOf("skill").key(u.skill_record[i])),
    (u, _, h) => h.forEach((k, i) => { u.skill_record[i] = enumOf("skill").code(k); }),
  )],
  ["skills", KEYED("skill", (i, u) => u.weapon_skills[i], T(["current=skill maximum=max_skill advance"]))],
  "twoWeaponing=twoweap",
]);
/** The learned spells of svs.spl_book (empty slots skipped; import fills from slot 0). */
const SPELLS = fn(
  (_, __, ctx) => (ctx.spellBook ?? G.spl_book).filter((s) => s.sp_id !== NO_SPELL)
    .map((s) => ({ spell: OBJ().key(s.sp_id), level: s.sp_lev, knowledge: s.sp_know })),
  (_, __, list, ctx) => (ctx.spellBook ?? G.spl_book).forEach((s, i) => {
    const r = list[i];
    s.sp_id = r ? OBJ().code(r.spell) : NO_SPELL; s.sp_lev = r?.level ?? 0; s.sp_know = r?.knowledge ?? 0;
  }),
);
// reserved1 is the undo conduct (phase2/UNDO.md, raised by phase2/session.js keyRead())
const CONDUCT = T(rows(`animalFood=unvegetarian animalProduct=unvegan food gnostic weaponHits=weaphit kills=killer literate
  objectPolymorphs=polypiles selfPolymorphs=polyselfs wishes artifactWishes=wisharti
  historicElbereth=hf_reserved1 sokobanCheats=sokocheat petsObtained=pets reserved1 reserved2
  reserved3 reserved4`, I));
const ROLEPLAY = T(["blind nudist deaf pauper rerollEnabled=reroll bonesFilesLoaded=numbones rerollsUsed=numrerolls"]);
const EVENTS = T([
  `minorOracle=minor_oracle majorOracle=major_oracle readTribute=read_tribute questCalled=qcalled
    questExpelled=qexpelled questCompleted=qcompleted castleTuneKnowledge=uheard_tune
    openedCastleDrawbridge=uopened_dbridge invoked enteredGehennom=gehennom_entered
    handOfElbereth=uhand_of_elbereth demigod=udemigod vibratingSquare=uvibrated ascended
    amuletWish=amulet_wish`,
]);
const POSSESSIONS = T(rows(`amulet bell book candelabrum=menorah questArtifact=questart`, B));
const isRank = (a) => /^attained rank/.test(enumOf("achievement").key(a));
/** u.uachieved[]: achievement numbers in acquisition order; a rank is negated for a female hero. */
const ACHIEVEMENTS = fn(
  (u) => {
    const out = [];
    for (let i = 0; chars[u.uachieved + i]; i++) {
      const a = chars[u.uachieved + i], k = Math.abs(a);
      out.push({ achievement: enumOf("achievement").key(k), gender: isRank(k) ? (a < 0 ? "female" : "male") : null });
    }
    return out;
  },
  (u, _, list) => {
    list.forEach((r, i) => { const c = enumOf("achievement").code(r.achievement); chars[u.uachieved + i] = r.gender === "female" ? -c : c; });
    chars[u.uachieved + list.length] = 0;
  },
);
const TRANSITIONS = { stairs: UTOTYPE_ATSTAIRS, falling: UTOTYPE_FALLING, portal: UTOTYPE_PORTAL };
const TRANSITION = fn(
  (u) => ({
    mechanism: Object.keys(TRANSITIONS).find((k) => u.utotype & TRANSITIONS[k]) ?? "ordinary",
    removePortal: !!(u.utotype & UTOTYPE_RMPORTAL), deferred: !!(u.utotype & UTOTYPE_DEFERRED),
  }),
  (u, _, t) => { u.utotype = (TRANSITIONS[t.mechanism] ?? 0) | (t.removePortal ? UTOTYPE_RMPORTAL : 0) | (t.deferred ? UTOTYPE_DEFERRED : 0); },
);
/** A level that is null when `test(u)` fails (import leaves the member alone for null). */
const LEVEL_IF = (test) => fn((u, p, ctx) => (test(u) ? DLEVEL().get(u, p, ctx) : null), (u, p, id, ctx) => { if (id) DLEVEL().set(u, p, id, ctx); });
/** Hero (FIELDS.md 5.1) over struct you u (and youmonst, the equipment pointers). */
export const HERO = T([
  ["position", "ux,uy", XY], ["previousPosition", "ux0,uy0", XY],
  ["direction", R(T(["dx dy dz"]))],
  ["travelTarget", ACTIVE(fn((u) => (G.context.travel ? [u.tx, u.ty] : null), (u, _, t) => { if (t) [u.tx, u.ty] = t; }), null)],
  ["level", "uz", DLEVEL()], ["previousLevel", "uz0", DLEVEL()],
  ["destinationLevel", "utolev", LEVEL_IF((u) => u.utotype)],
  ["destinationType", TRANSITION],
  ["cameFromLevel", "ucamefrom", LEVEL_IF((u) => u.ucamefrom.dlevel)],
  "moved=umoved corridorTurnBias=last_str_turn movementPoints=umovement",
  ["experience", R(T([
    ["currentLevel", "ulevel", I], "highestRecoverableLevel=ulevelmax highestLevelEver=ulevelpeak experiencePoints=uexp scoreExperience=urexp",
    ["levelHpGains", "uhpinc", ARR(MAXULEV)], ["levelEnergyGains", "ueninc", ARR(MAXULEV)],
  ]))],
  ["health", R(T(["current=uhp maximum=uhpmax peakMaximum=uhppeak"]))],
  ["energy", R(T(["current=uen maximum=uenmax peakMaximum=uenpeak"]))],
  ["polymorph", R(T([
    "baseSpecies=umonster currentSpecies=umonnum",
    ["chameleonBaseSpecies", "mcham", NMON], "currentHp=mh maximumHp=mhmax remainingTurns=mtimedone",
    ...rows("savedHumanCurrentAttributes=macurr savedHumanMaximumAttributes=mamax", ATTRIBUTE_SET), ["savedHumanGender", "mfemale", E("gender")],
    ["appearance", ACTIVE(fn((_, __, ctx) => APPEARANCE.get(G.youmonst, [], ctx), (_, __, r, ctx) => APPEARANCE.set(G.youmonst, [], r, ctx)),
      { kind: "self", value: null, descriptionKnown: false })],
  ]))],
  ["attributes", ATTRIBUTES],
  ["properties", PROPERTIES],
  ["visionRanges", R(T(["night=nv_range xray=xray_range unblindTelepathy=unblind_telepat_range"]))],
  ["hunger", R(T(["nutrition=uhunger category=uhs"]))],
  ["alignment", R(T([
    ["type", "ualign.type", ALIGN], "record=ualign.record abuse=ualign.abuse",
    ["baseOriginal", "ualignbase", ALIGN_BASE(A_ORIGINAL)], ["baseCurrent", "ualignbase", ALIGN_BASE(A_CURRENT)],
  ]))],
  ["luck", R(T(["base=uluck carriedBonus=moreluck"]))],
  ["combatBonuses", R(T([
    "toHit=uhitinc damage=udaminc armorClass=uac spellProtection=uspellprot spellProtectionRemaining=usptime spellProtectionInterval=uspmtime",
  ]))],
  ["prayer", R(T([
    "godAnger=ugangr artifactGifts=ugifts blessing=ublessed blessingCooldown=ublesscnt invulnerable=uinvulnerable demigodTurns=udg_cnt",
  ]))],
  ["rooms", R(T(rows(`currentRooms=urooms previousRooms=urooms0 enteredRooms=uentered currentShops=ushops previousShops=ushops0
    enteredShops=ushops_entered leftShops=ushops_left`, ROOMS)))],
  ["trap", HERO_TRAP],
  ["swallowing", R(T(["active=uswallow swallowedTurns=uswldtim", ["stuckTo", "ustuck", REF("monsters")]]))],
  ["riding", R(T([["steed", "usteed", REF("monsters")], "gallopTurns=ugallop totalRidingTurns=urideturns"]))],
  ["punishment", R(T([
    ["ball", WORN("ball")], ["chain", WORN("chain")], "feltMask=bc_felt",
    ["displayOrder", "bc_order", val((n) => BC_ORDER[n], (o) => BC_ORDER.findIndex((x) => x.join() === o.join()))],
    ...rows("ballUnderlyingGlyph=bglyph chainUnderlyingGlyph=cglyph", UNDER_BALL),
  ]))],
  ["equipment", R(EQUIPMENT)],
  ["inventory", fn(
    (_, __, ctx) => ctx.ids("objects", ctx.suspended ? ctx.suspended.invent : G.invent, "nobj"),
    (_, __, ids, ctx) => CHAIN("objects", "nobj").set(G, [[ctx.suspended ? "gmst_invent" : "invent"]], ids, ctx),
  )],
  ["skills", R(SKILL_STATE)],
  ["spells", SPELLS],
  ["conduct", "uconduct", R(CONDUCT)], ["roleplay", "uroleplay", R(ROLEPLAY)],
  ["events", "uevent", R(EVENTS)], ["possessions", "uhave", R(POSSESSIONS)],
  ["achievements", ACHIEVEMENTS],
  "mortality=umortality", ["graveAriseSpecies", "ugrave_arise", NMON],
  "moneyAtStart=umoney0 vaultTurns=uinvault sleepStartMove=usleep", ["lycanthropeSpecies", "ulycn", NMON],
  ["sicknessKinds", "usick_type", BITS([["food poisoning", 1], ["illness", 2]])], // SICK_VOMITABLE, SICK_NONVOMITABLE
  `confuseMonsterCharges=umconf creamBlindnessTurns=ucreamed inWater=uinwater
    canSenseUnsafeFood=uedibility lastCleansedMove=ucleansed buried=uburied undetected=uundetected`,
  ["handedness", "uhandedness", LIST(["right-handed", "left-handed"])], // RIGHT_HANDED, LEFT_HANDED
  EXT,
]);

// ---- monsters (FIELDS.md 6.1) --------------------------------------------------------------------------------

const SPEED = LIST(["normal", "slowed", "fast"]); // 0, MSLOW, MFAST
const STATUSES = T(rows(`female invisible=minvis invisibilityBlocked=invis_blkd intrinsicallyInvisible=perminvis
  cancelled=mcan buried=mburied undetected=mundetected canSee=mcansee revived=mrevived cloned=mcloned
  vengeful=mavenge fleeing=mflee sleeping=msleeping stunned=mstun canMove=mcanmove confused=mconf
  peaceful=mpeaceful trapped=mtrapped leashed=mleashed shopkeeper=isshk minion=isminion
  vaultGuard=isgd priest=ispriest wizard=iswiz temporarilyLit=mtemplit everSeen=meverseen
  currentlySpotted=mspotted wandExperienced=mwandexp generatedWithLevel=mgenmklev`, B));
// MonsterTransitState: wire field -> mstate bit
const TRANSIT = { bubbleMoving: M.MON_BUBBLEMOVE, endgameFree: M.MON_ENDGAME_FREE, endgameMigrating: M.MON_ENDGAME_MIGR,
  obliterate: M.MON_OBLITERATE, stillArriving: M.MON_STILL_ARRIVING };
// the mstate bits the typed fields name (placement and transitState); others are residue
const TYPED_MSTATE = Object.values(TRANSIT).reduce((m, b) => m | b, M.MON_DETACH | M.MON_MIGRATING | M.MON_LIMBO);
/** placement: from the chain the monster is on (export) or into mstate (import; index.js builds the chain). */
const PLACEMENT = fn(
  (m, _, ctx) => ctx.monPlacement(m),
  (m, _, p, ctx) => {
    m.mstate = { migrating: M.MON_MIGRATING, limbo: M.MON_MIGRATING | M.MON_LIMBO, detached: M.MON_DETACH }[p] ?? 0;
    ctx.placements.set(m._a, p);
  },
);
const migrating = (m, ctx) => ctx.migrant(m);
const MIGRATION = (c) => WHEN(migrating, (m, ctx) => ["migrating", "limbo"].includes(ctx.placements.get(m._a)), c);

/** The struct mextra of monster m, made when it has none (import). */
const mextra = (m) => m.mextra || (m.mextra = newmextra());

// MonsterAppearance: m_ap_type / mappearance (+ mextra.mcorpsenm for some objects and altars)
const AP_KINDS = ["self", "map feature", "object", "monster"];
const SPECIES_OBJECTS = new Set(["figurine", "corpse", "egg", "tin", "statue"]);
/** The MonsterAppearance of view m (a monster, or the hero's youmonst). */
const APPEARANCE = fn(
  (m) => {
    const kind = AP_KINDS[m.m_ap_type & M.M_AP_TYPMASK], ap = m.mappearance;
    const r = { kind, value: null, descriptionKnown: !!(m.m_ap_type & M.M_AP_F_DKNOWN) };
    const corpsenm = m.mextra ? m.mextra.mcorpsenm : NON_PM;
    if (kind === "map feature") {
      r.value = enumOf("mapSymbol").key(ap);
      if (r.value === "altar") r.altarAlignment = amaskAlignment(corpsenm);
    } else if (kind === "object") {
      r.value = OBJ().key(ap);
      if (SPECIES_OBJECTS.has(r.value)) r.objectSpecies = corpsenm === NON_PM ? null : MON().key(corpsenm);
      else if (r.value === "slime mold") r.fruit = `fruit:${corpsenm}`;
    } else if (kind === "monster") r.value = MON().key(ap);
    return r;
  },
  (m, _, r, ctx) => {
    const k = AP_KINDS.indexOf(r.kind);
    m.m_ap_type = k | (r.descriptionKnown ? M.M_AP_F_DKNOWN : 0);
    m.mappearance = k > 0 ? enumOf(["", "mapSymbol", "object", "monster"][k]).code(r.value) : 0;
    const corpsenm = r.altarAlignment != null ? alignmentAmask(r.altarAlignment)
      : r.fruit ? num(r.fruit) : r.objectSpecies ? MON().code(r.objectSpecies) : null;
    if (corpsenm !== null) mextra(m).mcorpsenm = corpsenm;
  },
);

// MonsterExtra arms (struct mextra); parentMonster is the enclosing monster's id
const PARENT = ["parentMonster", OUT((_, __, ctx) => ctx.parent)];
const BILL_PENDING = -1000; // eshk.bill_p sentinel: shop occupancy to recheck when the shopkeeper returns
/** MonsterExtra arm wire name -> [struct mextra member, its allocator, its table]. */
const EXTRA_ARMS = {
  vaultGuard: ["egd", newegd, T([
    PARENT, "restoreCursor=fcbeg constructedLength=fcend",
    ["vaultRoom", "vroom", ROOM(0)], ["goal", "gdx,gdy", XY], ["previousPosition", "ogx,ogy", XY],
    ["homeLevel", "gdlevel", DLEVEL()], "warningCount=warncnt dropGoldDemandCount=dropgoldcnt released=gddone witnessFlags=witness",
    ["fakeCorridor", fn(
      (g) => Array.from({ length: g.fcend }, (_, i) => { const c = g.fakecorr[i]; return { position: [c.fx, c.fy], state: TERRAIN_STATE("ftyp", "flags").get(c) }; }),
      (g, _, cells) => cells.forEach((c, i) => { const f = g.fakecorr[i]; [f.fx, f.fy] = c.position; TERRAIN_STATE("ftyp", "flags").set(f, [], c.state); }),
    )],
  ])],
  priest: ["epri", newepri, T([
    PARENT, ["shrineAlignment", "shralign", ALIGN], ["shrineRoom", "shroom", ROOM(ROOMOFFSET)],
    ["shrinePosition", "shrpos.x,shrpos.y", XY], ["shrineLevel", "shrlevel", DLEVEL()],
    "cheapskateCount=cheapskate_count lastIntoneMove=intone_time lastEnterMove=enter_time lastHostileMove=hostile_time lastPeacefulMove=peaceful_time",
  ])],
  shopkeeper: ["eshk", neweshk, T([
    PARENT, "robbed credit debit loan", ["shopType", "shoptype", E("roomType")], ["shopRoom", "shoproom", ROOM(ROOMOFFSET)],
    "following surcharge dismissKops=dismiss_kops",
    ["homePosition", "shk.x,shk.y", XY], ["doorPosition", "shd.x,shd.y", XY], ["shopLevel", "shoplevel", DLEVEL()],
    ["bill", fn(
      (e) => Array.from({ length: e.billct }, (_, i) => {
        const b = e.bill[i];
        return { objectId: `object:${b.bo_id}`, usedUp: !!b.useup, unitPrice: String(b.price), usedQuantity: String(b.bquan) };
      }),
      (e, _, bill) => {
        e.billct = bill.length;
        bill.forEach((b, i) => {
          const x = e.bill[i];
          x.bo_id = num(b.objectId); x.useup = b.usedUp ? 1 : 0; x.price = +b.unitPrice; x.bquan = +b.usedQuantity;
        });
      },
    )],
    ["occupancyRecheckPending", fn(
      (e) => e.bill_p !== null && e.bill_p._a === (BILL_PENDING >>> 0),
      (e, _, x) => { e.bill_p = x ? BILL_PENDING >>> 0 : e.bill[0]; },
    )],
    "breakSequence=break_seq sequenceWasPeaceful=seq_peaceful visitCount=visitct customerName=customer shopkeeperName=shknam",
  ])],
  minion: ["emin", newemin, T([PARENT, ["alignment", "min_align", ALIGN], "renegade"])],
  pet: ["edog", newedog, T([
    PARENT, "lastDropMove=droptime lastDropDistance=dropdist apport lastWhistleMove=whistletime hungryAtMove=hungrytime",
    ["previousGoal", "ogoal.x,ogoal.y", XY], "abuse revivals maximumHpPenalty=mhpmax_penalty heroTriedToKill=killed_by_u",
  ])],
  bones: ["ebones", newebones, T([
    PARENT, "role race",
    ["oldAlignment", "oldalign", R(T([["type", "type", ALIGN], "record abuse"]))],
    "experienceLevelAtDeath=deathlevel", ["luck", "luck", I], ["species", "mnum", E("monster")],
    "female demigod crowned",
  ])],
};
/** MonsterExtra: each arm is null unless mextra has it; import allocates each arm the record has. */
const EXTRA = fn(
  (m, _, ctx) => {
    const x = m.mextra, saved = ctx.parent;
    ctx.parent = monId(m);
    const r = { givenName: x?.mgivenname ? js_string(x.mgivenname) : null };
    for (const [w, [member, , table]] of Object.entries(EXTRA_ARMS)) r[w] = x?.[member] ? exportRec(x[member], table, ctx) : null;
    ctx.parent = saved;
    return r;
  },
  (m, _, r, ctx) => {
    if (r.givenName != null) { mextra(m); new_mgivenname(m, r.givenName.length + 1); put_string(m.mextra.mgivenname, r.givenName); }
    for (const [w, [member, alloc, table]] of Object.entries(EXTRA_ARMS)) {
      if (!r[w]) continue;
      mextra(m);
      alloc(m);
      m.mextra[member].parentmid = m.m_id;
      importRec(m.mextra[member], table, r[w], ctx);
    }
  },
);

/** Monster (FIELDS.md 6.1) over a struct monst. */
export const MONSTER = T([
  ["id", "m_id", ID("monster")],
  // (m.data is null for a monster that has died)
  ["species", fn((m) => MON().key(m.mnum), (m, _, k) => { m.mnum = MON().code(k); m.data = mons[m.mnum]; })],
  ["originalShapechangerSpecies", "cham", NMON],
  ["placement", PLACEMENT],
  // the map square of a floor monster; other placements keep (mx, my) unless 0
  ["position", fn((m, _, ctx) => (ctx.monPlacement(m) === "floor" || m.mx || m.my ? [m.mx, m.my] : null), (m, _, xy) => { [m.mx, m.my] = xy ?? [0, 0]; })],
  ["believedHeroPosition", fn((m, _, ctx) => (migrating(m, ctx) ? [0, 0] : [m.mux, m.muy]), (m, _, [x, y]) => { m.mux = x; m.muy = y; })],
  ["track", fn((m, _, ctx) => (migrating(m, ctx) ? [] : m.mtrack.map((c) => [c.x, c.y])), (m, _, t) => t.forEach(([x, y], i) => { m.mtrack[i].x = x; m.mtrack[i].y = y; }))],
  ["goal", "mgoal.x,mgoal.y", XY],
  "hitPoints=mhp maximumHitPoints=mhpmax", ["level", "m_lev", I],
  "alignmentValue=malign movement", ...rows("speed=mspeed intrinsicSpeed=permspeed", SPEED),
  `lastMove=mlstmv specialCooldown=mspec_used eatingTurns=meating tameness=mtame fleeTurns=mfleetim
    blindTurns=mblinded frozenTurns=mfrozen strategy=mstrategy trapKnowledge=mtrapseen`,
  ["transitState", R(T(Object.entries(TRANSIT).map(([w, b]) => [w, "mstate", BIT(b)])))],
  // mux, muy and mtrack[] are migration codes while migrating (dog.c migrate_to_level())
  ["destinationLevel", "mux,muy", MIGRATION(LEVEL)],
  ["arrivalMode", "mtrack.0.x", MIGRATION(E("migrationArrival"))],
  ["preferredPosition", "mtrack.1.x,mtrack.1.y", MIGRATION(XY)],
  ["originLevel", MIGRATION(fn((m, _, ctx) => ctx.address(m.mtrack[2].x, m.mtrack[2].y), (m, _, a, ctx) => { [m.mtrack[2].x, m.mtrack[2].y] = ctx.dlevel(a.levelId); }))],
  ["arrivingFromDeeperLevel", "mtrack.0.y", MIGRATION(BIT(1))],
  ["originWasWizardTower", "mtrack.0.y", MIGRATION(BIT(2))],
  ["speciesLeftovers", "migflags", BIT(MIGR_LEFTOVERS)],
  "intrinsicResistances=mintrinsics extrinsicResistances=mextrinsics observedHeroResistances=seen_resistance",
  ["statuses", R(STATUSES)],
  ["appearance", APPEARANCE],
  ["inventory", "minvent", CHAIN("objects", "nobj")],
  ["wielded", "mw", OBJ_REF],
  ["wornMask", "misc_worn_check", val((w) => String(w & ~I_SPECIAL), (s) => +s)],
  ["gearRecheckPending", "misc_worn_check", BIT(I_SPECIAL)],
  "weaponPreference=weapon_check",
  ["wormState", fn(
    (m, _, ctx) => (!m.wormno ? { kind: "none" }
      // a worm off the level (migrate_to_level(), keepdogs()) keeps its segment count in wormno
      : migrating(m, ctx) || ctx.monPlacement(m) === "following" ? { kind: "detached segments", segmentCount: m.wormno }
        : { kind: "level worm", wormId: `worm:${m.wormno}` }),
    (m, _, w) => { m.wormno = w.kind === "none" ? 0 : w.wormId ? num(w.wormId) : w.segmentCount; },
  )],
  ["extra", EXTRA],
  EXT,
  ["unmodeledState", fn((m) => (m.mstate & ~TYPED_MSTATE ? { mstate: m.mstate } : {}), (m, _, u) => { if (u?.mstate !== undefined) m.mstate = u.mstate; })],
]);

// ---- objects (FIELDS.md 7.1) ---------------------------------------------------------------------------------

let objectRows = null; // the registry's object rows by C index
const objRow = (otyp) => (objectRows ??= new Map(enumOf("object").keys.map((_, i) => [KIT.registry.enums.object[i].cIndex, KIT.registry.enums.object[i]]))).get(likeOf("object", otyp));
const kindOf = (o) => objRow(o.otyp).stateKind ?? "none";
const semantics = (o) => objRow(o.otyp).conditionSemantics ?? {};
const GENDER4 = ["unspecified", "female", "male", "neuter"]; // CORPSTAT_RANDOM..CORPSTAT_NEUTER

/**
 * The type-conditioned fields of each registry stateKind: [field, read(o), write(o, x)].  A
 * read returns undefined for a value its field cannot hold (it then goes to unmodeledState).
 */
const speField = (f, ok = () => true) => [f, (o) => (ok(o.spe) ? o.spe : undefined), (o, x) => { o.spe = x; }];
const speSmall = (f) => speField(f, (s) => s >= 0 && s <= 7);
const speFlag = (f, v) => [f, (o) => (o.spe === 0 || o.spe === v ? o.spe === v : undefined), (o, x) => { o.spe = x ? v : 0; }];
const speKey = (f) => [f, (o) => keysOf(f)[o.spe], (o, k) => { o.spe = keysOf(f).indexOf(k); }];
const member = (f, m) => [f, (o) => o[m], (o, n) => { o[m] = n; }];
const species = ["species", (o) => MON().key(o.corpsenm), (o, k) => { o.corpsenm = MON().code(k); }];
const gender = ["gender", (o) => GENDER4[o.spe & 3], (o, k) => { o.spe = (o.spe & ~3) | GENDER4.indexOf(k); }];
const TIN = () => enumOf("tinPreparation");
const STATE_FIELDS = {
  none: [],
  enchantment: [speField("enchantment")],
  charges: [speField("charges")],
  corpse: [species, gender],
  statue: [species, gender, ["historic", (o) => !!(o.spe & 4), (o, x) => { o.spe = (o.spe & ~4) | (x ? 4 : 0); }]],
  figurine: [species, gender],
  egg: [["species", (o) => NMON.get(o, [["corpsenm"]]), (o, k) => NMON.set(o, [["corpsenm"]], k)],
    ["laidByHero", (o) => (o.spe === 0 || o.spe === 1 || o.spe === 2 ? o.spe === 1 : undefined), (o, x) => { if (x) o.spe = 1; }],
    ["royalJellyUpgraded", (o) => o.spe === 2, (o, x) => { if (x) o.spe = 2; }]],
  // eat.c / objnam.c: spe 1 spinach; else NON_PM empty; spe 0 monster; spe < 0 a preparation
  tin: [["tinContents", (o) => (o.spe === 1 ? "spinach" : o.corpsenm !== NON_PM ? "monster" : o.spe ? undefined : "empty"),
    (o, k) => { o.spe = k === "spinach" ? 1 : 0; }],
  ["species", (o) => (o.corpsenm === NON_PM ? null : MON().key(o.corpsenm)), (o, k) => { o.corpsenm = k ? MON().code(k) : NON_PM; }],
  ["preparation", (o) => (o.spe >= 0 || o.corpsenm === NON_PM ? null : TIN().rows[-o.spe - 1] ? TIN().key(-o.spe - 1) : undefined),
    (o, k) => { if (k) o.spe = -(TIN().code(k) + 1); }]],
  fruit: [["fruit", (o) => `fruit:${o.spe}`, (o, id) => { o.spe = num(id); }]],
  "candy wrapper": [["wrapper", (o) => enumOf("candyWrapper").rows.find((r) => r.cIndex === o.spe)?.key,
    (o, k) => { o.spe = enumOf("candyWrapper").code(k); }]],
  towel: [speSmall("wetness")],
  candelabrum: [speSmall("attachedCandles")],
  "magic lamp": [speFlag("djinniPresent", 1)],
  "special container": [speKey("specialContents")],
  leash: [["leashedMonster", (o, ctx) => (o.corpsenm > 0 ? ctx.ref("monsters", `monster:${o.corpsenm}`) : null),
    (o, r) => { o.corpsenm = r ? num(r.$ref) : 0; }]],
  "potion origin": [["fromSink", (o) => (o.corpsenm === 0 || o.corpsenm === 1 ? o.corpsenm === 1 : undefined),
    (o, x) => { o.corpsenm = x ? 1 : 0; }]],
  "spellbook study": [member("studyCount", "usecount")],
  novel: [member("novelIndex", "corpsenm"), member("studyCount", "usecount")],
  "scare monster scroll": [speKey("pickupState")],
  "mail scroll": [speKey("provenance")],
  venom: [speFlag("createdByHero", 1)],
  "light origin": [["transformedFromSpecialLight", (o) => (o.spe === 0 || o.spe === 1 ? o.spe === 0 : undefined),
    (o, x) => { o.spe = x ? 0 : 1; }]],
  "stack variant": [speSmall("stackVariant")],
};
// the stateKinds whose fields use usecount, and those whose fields do not use spe (any other value is unmodeled)
const USES_USECOUNT = ["spellbook study", "novel"];
const NO_SPE = ["none", "leash", "potion origin", "spellbook study", "novel"];
/** The corpsenm a type has when nothing selects it (mksobj(): NON_PM; gems, next_boulder, leashmon, fromsink 0; globs their ooze). */
function neutralCorpsenm(otyp) {
  const r = objRow(otyp), k = r.key;
  if (k.startsWith("glob of ")) return MON().code(k.slice(8));
  return r.class === "gem" || k === "boulder" || ["leash", "potion origin"].includes(r.stateKind) ? 0 : NON_PM;
}
/** The type fields of object o plus whatever its members hold beyond them (unmodeledState). */
function stateFields(o, ctx) {
  const kind = kindOf(o), out = {}, unmodeled = {};
  for (const [f, read] of STATE_FIELDS[kind]) {
    const x = read(o, ctx);
    if (x !== undefined) { out[f] = x; continue; }
    // spe outside the field's range: the field as if spe were 0, the raw spe unmodeled (FIELDS.md 7.1)
    const raw = o.spe;
    unmodeled.spe = raw;
    o.spe = 0;
    out[f] = read(o, ctx);
    o.spe = raw;
  }
  if (NO_SPE.includes(kind) && o.spe) unmodeled.spe = o.spe;
  if (!USES_USECOUNT.includes(kind) && o.usecount) unmodeled.usecount = o.usecount;
  // an added type's record has no schema arm to give its defaults back: they are elided here
  if (likeOf("object", o.otyp) !== o.otyp) for (const f in out) if (out[f] === 0 || out[f] === false) delete out[f];
  // (corpsenm outside the kinds that use it is not state: import gives it its neutral value)
  return [out, unmodeled];
}
const CONDITION = fn(
  (o) => {
    const s = semantics(o);
    return {
      primaryDamage: o.oeroded, secondaryDamage: o.oeroded2, damageProof: !!o.oerodeproof, rechargeCount: o.recharged,
      onIce: s.recharge === "on ice" && o.recharged !== 0, locked: s.broken === "broken lock" && !!o.olocked,
      broken: s.broken !== "none" && !!o.obroken, hazardActive: s.hazard !== "none" && !!o.otrapped,
    };
  },
  (o, _, c) => {
    o.oeroded = c.primaryDamage; o.oeroded2 = c.secondaryDamage; o.oerodeproof = c.damageProof ? 1 : 0;
    o.recharged = c.rechargeCount; o.olocked = c.locked ? 1 : 0; o.obroken = c.broken ? 1 : 0; o.otrapped = c.hazardActive ? 1 : 0;
  },
);
// otrapped / obroken / olocked bits a type gives no meaning: unmodeledState
const conditionResidue = (o) => {
  const s = semantics(o), u = {};
  if (o.otrapped && s.hazard === "none") u.otrapped = 1;
  if (o.obroken && s.broken === "none") u.obroken = 1;
  if (o.olocked && s.broken !== "broken lock") u.olocked = 1;
  if (o.bypass) u.bypass = 1;
  return u;
};
const MIGR_FLAGS = [["doNotBreak", MIGR_NOBREAK], ["doNotScatter", MIGR_NOSCATTER], ["toSpecies", MIGR_TO_SPECIES], ["leftovers", MIGR_LEFTOVERS]];
// ObjectPlacement kind -> obj.where (any other where is written "free")
const WHERE = { free: OB.OBJ_FREE, floor: OB.OBJ_FLOOR, buried: OB.OBJ_BURIED, contained: OB.OBJ_CONTAINED, "hero-inventory": OB.OBJ_INVENT,
  "monster-inventory": OB.OBJ_MINVENT, migrating: OB.OBJ_MIGRATING, "shop-bill": OB.OBJ_ONBILL, deleted: OB.OBJ_DELETED };
/**
 * ObjectPlacement from obj.where and the object's links (a floor or buried object's level is the
 * part's; a bill object's shopkeeper is found from the shopkeepers' bills: ctx.billShk); import
 * sets where and links the container or carrier once it exists.  A migrating object's
 * destination, origin, arrival and flags are codes in ox/oy, omigr_from_*, owornmask and corpsenm.
 */
const OBJ_PLACEMENT = fn(
  (o, _, ctx) => {
    const kind = Object.keys(WHERE).find((k) => WHERE[k] === o.where) ?? "free";
    if (kind === "floor" || kind === "buried") return { kind, level: ctx.levelHere };
    if (kind === "contained") return { kind, container: ctx.ref("objects", objId(o.v.v_ocontainer)) };
    if (kind === "monster-inventory") return { kind, monster: ctx.ref("monsters", monId(o.v.v_ocarry)) };
    if (kind === "shop-bill") return { kind, shopkeeper: ctx.ref("monsters", ctx.billShk.get(o.o_id)) };
    if (kind !== "migrating") return { kind };
    const w = o.owornmask, r = {
      kind: "migrating",
      destination: o.ox || o.oy ? ctx.address(o.ox, o.oy) : null,
      migrationOrigin: ctx.address(o.omigr_from_dnum, o.omigr_from_dlevel),
      arrival: enumOf("migrationArrival").key(w & (MIGR_NOBREAK - 1)), // (the bits below the MIGR_* flags)
    };
    for (const [k, b] of MIGR_FLAGS) r[k] = !!(w & b);
    r.migrationTraits = r.toSpecies ? bitsKeys(o.corpsenm, flagPairs("migrationTrait")) : [];
    return r;
  },
  (o, _, p, ctx) => {
    o.where = WHERE[p.kind];
    if (p.kind === "contained") ctx.later((get) => { o.v.v_ocontainer = get(p.container); });
    if (p.kind === "monster-inventory") ctx.later((get) => { o.v.v_ocarry = get(p.monster); });
    if (p.kind !== "migrating") return;
    [o.ox, o.oy] = p.destination ? ctx.dlevel(p.destination.levelId) : [0, 0];
    [o.omigr_from_dnum, o.omigr_from_dlevel] = ctx.dlevel(p.migrationOrigin.levelId);
    o.owornmask = MIGR_FLAGS.reduce((m, [k, b]) => (p[k] ? m | b : m), enumOf("migrationArrival").code(p.arrival));
    if (p.toSpecies) o.corpsenm = keysBits(p.migrationTraits, flagPairs("migrationTrait"));
  },
);
const SADDLE = "org.nethack.saddle-carrier-history";
const OBJECT = T([
  ["id", "o_id", ID("object")],
  ["type", "otyp", E("object")],
  ["placement", OBJ_PLACEMENT],
  ["position", fn((o) => (o.where === OB.OBJ_FLOOR || o.where === OB.OBJ_BURIED ? [o.ox, o.oy] : null), (o, _, xy) => { if (xy) [o.ox, o.oy] = xy; })],
  "quantity=quan weight=owt",
  ["inventoryLetter", "invlet", val((c) => (c ? String.fromCharCode(c & 0xff) : ""), (s) => (s ? s.charCodeAt(0) : 0))],
  ["artifact", "oartifact", E("artifact", undefined, 0)],
  "age",
  ["wornMask", fn((o) => (o.where === OB.OBJ_MIGRATING ? "0" : String(o.owornmask)), (o, _, s) => { if (o.where !== OB.OBJ_MIGRATING) o.owornmask = +s; })],
  ["propertiesMask", K("0")],
  "nutritionRemaining=oeaten timersAttached=timed",
  ["condition", CONDITION],
  ...rows(`blessed cursed knownExact=known knownDescription=dknown knownBuc=bknown knownErosionProof=rknown
    knownContents=cknown knownLock=lknown knownTrap=tknown unpaid noCharge=no_charge lit=lamplit greased
    globby pickedUpPreviously=pickup_prev ghostly`, B), ["lossReason", "how_lost", LIST(["none", "other", "dropped", "stolen", "destroyed"])],
  ["nameSource", OUT((o) => (!(o.oextra && o.oextra.oname) ? "none" : o.oartifact ? "artifact" : o.ghostly ? "bones" : "player"))],
  ["contents", "cobj", CHAIN("objects", "nobj")],
  ["extra", fn(
    (o, _, ctx) => {
      const x = o.oextra, omid = x ? x.omid : 0;
      return {
        givenName: x?.oname ? js_string(x.oname) : null,
        attachedMonster: x?.omonst ? exportRec(x.omonst, MONSTER, ctx) : null,
        associatedIdentity: !o.globby && omid ? `monster:${omid}` : null,
        billingWeight: o.globby && omid ? omid : null,
      };
    },
    (o, _, x, ctx) => {
      if (x.givenName == null && !x.attachedMonster && x.associatedIdentity == null && x.billingWeight == null) return;
      o.oextra = newoextra();
      if (x.givenName != null) { new_oname(o, x.givenName.length + 1); put_string(o.oextra.oname, x.givenName); }
      if (x.attachedMonster) {
        newomonst(o);
        importRec(o.oextra.omonst, MONSTER, x.attachedMonster, ctx);
        o.oextra.omonst.nmon = null;
      }
      o.oextra.omid = x.associatedIdentity ? num(x.associatedIdentity) : x.billingWeight ?? 0;
    },
  )],
  // a saddle's corpsenm is the monster that carried it (outside a migrating object's codes)
  ["extensions", fn(
    (o) => (objRow(o.otyp).key === "saddle" && o.corpsenm !== NON_PM && o.where !== OB.OBJ_MIGRATING ? { [SADDLE]: { formerCarrier: `monster:${o.corpsenm}` } } : {}),
    (o, _, x) => { const h = x?.[SADDLE]; if (h) o.corpsenm = num(h.formerCarrier); },
  )],
]);
/** The Object record of view o (its type fields and unmodeledState included). */
export function objectRecord(o, ctx) {
  const r = exportRec(o, OBJECT, ctx);
  const [fields, unmodeled] = stateFields(o, ctx);
  Object.assign(r, fields);
  Object.assign(unmodeled, conditionResidue(o));
  if (Object.keys(unmodeled).length) r.unmodeledState = unmodeled;
  return r;
}
/** Fill object view o from its record (after the struct holds its neutral values). */
export function setObject(o, r, ctx) {
  o.corpsenm = neutralCorpsenm(OBJ().code(r.type));
  o.otyp = OBJ().code(r.type);
  o.oclass = objects[o.otyp].oc_class;
  importRec(o, OBJECT, r, ctx);
  for (const [f, , write] of STATE_FIELDS[kindOf(o)]) if (r[f] != null) write(o, r[f], ctx);
  const u = r.unmodeledState ?? {};
  for (const k of ["spe", "otrapped", "obroken", "olocked", "bypass", "usecount", "corpsenm"]) if (u[k] !== undefined) o[k] = u[k];
}

// ---- level: flags, arrival, rooms, map (FIELDS.md 8) ------------------------------------------------------

/** LevelFlags (FIELDS.md 8.1) over level.flags. */
export const LEVEL_FLAGS = T([
  "fountainCount=nfountains sinkCount=nsinks",
  ...rows(`hasShop=has_shop hasVault=has_vault hasZoo=has_zoo hasCourt=has_court hasMorgue=has_morgue
    hasBeehive=has_beehive hasBarracks=has_barracks hasTemple=has_temple hasSwamp=has_swamp
    noTeleport=noteleport hardFloor=hardfloor noMagicMapping=nommap heroMemory=hero_memory
    shortSightedMonsters=shortsighted graveyard sokobanRules=sokoban_rules maze=is_maze_lev
    cavernous=is_cavernous_lev arboreal hasTown=has_town wizardBones=wizard_bones corridorMaze=corrmaze
    randomMonsterGeneration=rndmongen deathDrops=deathdrops noAutoSearch=noautosearch fumaroles stormy`, B),
  "temperature stasisUntilMove=stasis_until",
]);
const DEST = T([["area", BOX], ["exclusionArea", RECT("nlx", "nhx", "nly", "nhy")]]);
/** ArrivalState (FIELDS.md 8.1): the up / down arrival regions (updest, dndest). */
export const ARRIVAL = T([["upDestination", "updest", R(DEST)], ["downDestination", "dndest", R(DEST)]]);

const FILL_LEVEL_FLAGS_ONLY = 2; // needfill: FILL_NONE, FILL_NORMAL, FILL_LVFLAGS
/** Subroom i (gs.subrooms points into the rooms[] storage after the main rooms). */
export const subroom = (i) => nth(G.rooms[0].constructor, G.subrooms, i);
/** Room ids by struct address (a main room's index, a subroom's MAXNROFROOMS + 1 + index). */
export function roomIds() {
  const ids = new Map();
  for (let i = 0; i < G.nroom; i++) ids.set(G.rooms[i]._a, `room:${i}`);
  for (let i = 0; i < G.nsubroom; i++) ids.set(subroom(i)._a, `room:${MAXNROFROOMS + 1 + i}`);
  return ids;
}
/** Room (FIELDS.md 8.3) over a struct mkroom (main room or subroom). */
export const ROOM_TABLE = T([
  ["id", OUT((r, _, ctx) => ctx.roomIds.get(r._a))],
  ["bounds", BOX],
  ["type", "rtype", E("roomType")], "originalType=orig_rtype", ["lit", "rlit", B],
  ["needsFilling", "needfill", B],
  ["fillingMode", fn((r) => (r.needfill === FILL_LEVEL_FLAGS_ONLY ? "level flags only" : undefined), (r, _, m) => { if (m) r.needfill = FILL_LEVEL_FLAGS_ONLY; })],
  "needsJoining=needjoining firstDoorIndex=fdoor doorCount=doorct irregular roomNumberIndex=roomnoidx",
  ["subrooms", fn((r, _, ctx) => Array.from({ length: r.nsubrooms }, (_, i) => ctx.roomIds.get(r.sbrooms[i]._a)),
    (r, _, ids, ctx) => { r.nsubrooms = ids.length; ctx.later(() => ids.forEach((id, i) => { r.sbrooms[i] = num(id) > MAXNROFROOMS ? subroom(num(id) - MAXNROFROOMS - 1) : G.rooms[num(id)]; })); })],
  ["resident", "resident", REF("monsters")],
]);

const CELLS = COLNO * ROWNO;
const cellAt = (i) => [i % COLNO, (i / COLNO) | 0]; // row-major-yx
/** Columns with their neutral entries dropped as a whole (only columns with some state). */
function columns(cell, defaults) {
  const cols = {};
  for (let i = 0; i < CELLS; i++) {
    const s = cell(...cellAt(i));
    for (const k in s) if (s[k] !== defaults[k]) (cols[k] ??= new Array(CELLS).fill(defaults[k]))[i] = s[k];
  }
  return cols;
}
const UNEXPLORED = { kind: "unexplored" };
/**
 * Map with MapColumns and CellMemoryColumns (FIELDS.md 8.2) over levl[][] and lastseentyp[][].  A
 * MapColumns field's neutral value is the schema's column default (an absent column is all-neutral);
 * the rememberedGlyph column is dropped when every square is unexplored.
 */
export const MAP = fn(
  () => {
    const levl = G.level.locations, seen = G.lastseentyp;
    const defaults = Object.fromEntries(Object.entries(KIT.schema.$defs.mapColumns.properties).map(([k, p]) => [k, p["x-livesnap-columnDefault"]]));
    const memory = columns((x, y) => ({ rememberedGlyph: glyphRecord(levl[x][y].glyph), lastSeenTerrain: enumOf("terrain").key(chars[seen[x] + y]) }), { lastSeenTerrain: "stone" });
    const glyphs = memory.rememberedGlyph;
    if (glyphs?.every((g) => g.kind === "unexplored")) delete memory.rememberedGlyph;
    else if (glyphs) memory.rememberedGlyph = glyphs.map((g) => g ?? UNEXPLORED);
    return { width: COLNO, height: ROWNO, cellOrder: "row-major-yx", columns: columns((x, y) => squareState(levl[x][y]), defaults), memory };
  },
  (_, __, map) => {
    const levl = G.level.locations, seen = G.lastseentyp, c = map.columns, m = map.memory;
    const defaults = Object.fromEntries(Object.entries(KIT.schema.$defs.mapColumns.properties).map(([k, p]) => [k, p["x-livesnap-columnDefault"]]));
    for (let i = 0; i < CELLS; i++) {
      const [x, y] = cellAt(i), s = {};
      for (const k in defaults) s[k] = c[k] ? c[k][i] : defaults[k];
      setSquare(levl[x][y], s);
      levl[x][y].glyph = glyphNumber(m.rememberedGlyph?.[i] ?? UNEXPLORED);
      chars[seen[x] + y] = enumOf("terrain").code(m.lastSeenTerrain?.[i] ?? "stone");
    }
  },
);

// ---- level entities: traps, engravings, stairs, lights, timers (FIELDS.md 9, 10) --------------------------

const DESTINATION_TRAPS = new Set(["level teleporter", "magic portal", "trap door", "hole"]);
const trapType = (t) => enumOf("trap").key(t.ttyp);
/** A member of the trap's launch / vlaunchinfo union, present for the trap types `test` accepts. */
const LAUNCH = (test, get, set) => fn((t) => (test(trapType(t)) ? get(t) : undefined), (t, _, x) => { if (x != null) set(t, x); });
/** Trap (FIELDS.md 9.1) over a struct trap. */
export const TRAP = T([
  ["id", OUT((t) => `trap:${t.tx}:${t.ty}`)], ["position", "tx,ty", XY], ["type", "ttyp", E("trap")],
  // maketrap() makes dst and launch (-1, -1): unset
  ["destinationLevel", fn((t, _, ctx) => (DESTINATION_TRAPS.has(trapType(t)) && t.dst.dlevel > 0 ? ctx.levelId(t.dst.dnum, t.dst.dlevel) : null),
    (t, _, id, ctx) => { [t.dst.dnum, t.dst.dlevel] = id ? ctx.dlevel(id) : [-1, -1]; })],
  "seen=tseen triggeredOnce=once madeByHero=madeby_u",
  // the type-selected attributes of the launch / vlaunchinfo union
  ["destinationPosition", fn((t) => (trapType(t) === "teleportation trap" && t.launch.x >= 0 ? [t.launch.x, t.launch.y] : undefined),
    (t, _, c) => { [t.launch.x, t.launch.y] = c ?? [-1, -1]; })], // (absent: random, or unused)
  ["launchPosition", LAUNCH((k) => k === "rolling boulder trap", (t) => [t.launch.x, t.launch.y], (t, c) => { [t.launch.x, t.launch.y] = c; })],
  ["secondaryLaunchPosition", LAUNCH((k) => k === "rolling boulder trap", (t) => [t.vl.v_launch2.x, t.vl.v_launch2.y], (t, c) => { [t.vl.v_launch2.x, t.vl.v_launch2.y] = c; })],
  ["adjacentPitMask", LAUNCH((k) => /^(spiked )?pit$/.test(k), (t) => t.vl.v_conjoined, (t, m) => { t.vl.v_conjoined = m; })],
  ["noteIndex", LAUNCH((k) => k === "squeaky board", (t) => t.vl.v_tnote, (t, n) => { t.vl.v_tnote = n; })],
  EXT,
]);

/** Engraving types by engr_type: 0 (none) is null, then DUST..HEADSTONE. */
export const ENGRAVING_TYPES = () => [null, ...keysOf("type", "engraving")];
/** An engraving text state: the visible text, and the storage it is a suffix of when they differ. */
const ETEXT = (state) => OUT((e, _, ctx) => js_string(ctx.engravingText(e, state)));
const RECOVERABLE = (state) => OUT((e) => {
  const start = e._a + e.constructor.size + state * e.engr_szeach, visible = e.engr_txt[state];
  return visible !== start ? js_string(start) : undefined;
});
/** Engraving (FIELDS.md 9.2) over a struct engr and its text storage (import: index.js engraving()). */
export const ENGRAVING = T([
  ["id", OUT((e) => `engraving:${e.engr_x}:${e.engr_y}`)], ["position", "engr_x,engr_y", XY],
  ["type", "engr_type", LIST(ENGRAVING_TYPES())], ["completionMove", OUT((e, _, ctx) => String(ctx.engravingTime(e)))],
  ["actualText", ETEXT(actual_text)], ["rememberedText", ETEXT(remembered_text)], ["pristineText", ETEXT(pristine_text)],
  ["recoverableText", RECOVERABLE(actual_text)], ["recoverableRememberedText", RECOVERABLE(remembered_text)],
  "guardsObjects=guardobjects wipeproof=nowipeout read=eread revealed=erevealed",
  EXT,
]);

/** Stairway (FIELDS.md 9.3) over a stairway; import adds it with stairway_add() first (index.js). */
export const STAIRWAY = T([
  ["id", OUT((s) => `stair:${s.sx}:${s.sy}`)], ["position", "sx,sy", XY], "up ladder=isladder",
  ["destinationLevel", "tolev", DLEVEL()],
  "traversedByHero=u_traversed", EXT,
]);

/** The id of light source ls and its target (a typed reference, or the hero). */
export function lightTarget(ls) {
  if (ls.type === LS_OBJECT) return ["objects", objId(ls.id.a_obj)];
  const m = ls.id.a_monst;
  return m === G.youmonst ? ["hero", null] : ["monsters", monId(m)];
}
/** LightSource (FIELDS.md 9.4) over a light_source: attached to an object, a monster, or the hero's youmonst. */
export const LIGHT = T([
  ["id", OUT((ls) => { const [k, id] = lightTarget(ls); return k === "hero" ? "light:hero" : `light:${id}`; })],
  ["target", fn((ls, _, ctx) => { const [k, id] = lightTarget(ls); return k === "hero" ? null : ctx.ref(k, id); }, (ls, _, r, ctx) => {
    if (!r) return;
    ls.type = r.$ref.includes("/objects/") ? LS_OBJECT : LS_MONSTER;
    ctx.later((get) => { if (ls.type === LS_OBJECT) ls.id.a_obj = get(r); else ls.id.a_monst = get(r); });
  })],
  "radius=range",
  ["heroAttached", fn((ls) => lightTarget(ls)[0] === "hero", (ls, _, x) => { if (x) { ls.type = LS_MONSTER; ls.id.a_monst = G.youmonst; } })],
  EXT,
]);

/** Timer (FIELDS.md 10.1) over a struct fe: its target an object, or a level square (a_long: x << 16 | y). */
export const TIMER = T([
  ["id", "tid", ID("timer")], "deadline=timeout", ["kind", "kind", E("timerKind", "cValue")], ["action", "func_index", E("timerAction")],
  ["target", fn(
    (t, _, ctx) => (t.kind === TIMER_OBJECT ? ctx.ref("objects", objId(t.arg.a_obj)) : { level: ctx.levelHere, position: [(t.arg.a_long >>> 16) & 0xffff, t.arg.a_long & 0xffff] }),
    (t, _, r, ctx) => { if (r.level) t.arg.a_long = (r.position[0] << 16) | r.position[1]; else ctx.later((get) => { t.arg.a_obj = get(r); }); },
  )],
  EXT,
]);

// ---- level entities: regions, cemetery, shop damage, exclusions, hero track ------------------------------

const rect = (r, i) => nth(struct_nhrect, r.rects, i);
/** Region (FIELDS.md 9.7) over an NhRegion: always a gas cloud (region.c create_gas_cloud()), whose callbacks and glyph follow from its damage. */
export const REGION = T([
  ["id", OUT((_, __, ctx) => ctx.regionId)], ["kind", K("gas cloud")],
  ["rectangles", fn(
    (r) => Array.from({ length: r.nrects }, (_, i) => BOX.get(rect(r, i))),
    (r, _, list) => {
      r.nrects = list.length;
      r.rects = mem(list.length * struct_nhrect.size);
      list.forEach((q, i) => BOX.set(rect(r, i), [], q));
      const b = r.bounding_box; // the bounding box of the rectangles
      [b.lx, b.ly, b.hx, b.hy] = [Math.min(...list.map((q) => q.lowX)), Math.min(...list.map((q) => q.lowY)),
        Math.max(...list.map((q) => q.highX)), Math.max(...list.map((q) => q.highY))];
    },
  )],
  ["attachment", fn(
    (r, _, ctx) => (r.attach_2_u ? { kind: "hero" } : r.attach_2_m ? { kind: "monster", monster: ctx.ref("monsters", `monster:${r.attach_2_m}`) } : { kind: "none" }),
    (r, _, a) => { r.attach_2_u = a.kind === "hero" ? 1 : 0; r.attach_2_m = a.monster ? num(a.monster.$ref) : 0; },
  )],
  ...rows("enterMessage=enter_msg leaveMessage=leave_msg", val(cstr, heapString)),
  ["expirationMove", fn((r, _, ctx) => (r.ttl === -1 ? null : String(ctx.lastActiveMove + r.ttl)),
    (r, _, m, ctx) => { r.ttl = m == null ? -1 : +m - ctx.lastActiveMove; })],
  ["heroInside", "player_flags", BIT(REG_HERO_INSIDE)],
  ["blamedOnHero", "player_flags", NOT_BIT(REG_NOT_HEROS)],
  ["monsterRosterCapacity", fn((r, _, ctx) => (ctx.inactive ? r.n_monst : r.max_monst), (r, _, n) => { r.max_monst = n ?? 0; })],
  ["monstersInside", fn(
    (r) => Array.from({ length: r.n_monst }, (_, i) => `monster:${r.monsters[i]}`),
    (r, _, ids) => {
      r.n_monst = ids.length;
      r.max_monst = Math.max(r.max_monst, ids.length);
      r.monsters = r.max_monst ? mem(4 * r.max_monst) : 0;
      ids.forEach((id, i) => { r.monsters[i] = num(id); });
    },
  )],
  "visible",
  ["displaySymbol", OUT((r) => (r.arg.a_int > 0 ? "poison cloud" : "cloud"))],
  ["damage", fn((r) => r.arg.a_int, (r, _, d) => {
    r.arg.a_int = d;
    r.glyph = glyphNumber({ kind: "terrain", symbol: d > 0 ? "poison cloud" : "cloud" });
    r.expire_f = EXPIRE_GAS_CLOUD; r.inside_f = INSIDE_GAS_CLOUD;
    r.can_enter_f = r.enter_f = r.can_leave_f = r.leave_f = NO_CALLBACK;
  })],
  EXT,
]);
/** A boolean that is one bit of a member, negated (the bit set: false). */
function NOT_BIT(bit) {
  return fn((v, [p]) => !(rd(v, p) & bit), (v, [p], x) => wr(v, p, x ? rd(v, p) & ~bit : rd(v, p) | bit));
}

/** ShopDamage (FIELDS.md 9.8) over a struct damage. */
export const SHOP_DAMAGE = T(["createdMove=when repairCost=cost", ["position", "place.x,place.y", XY], ["originalTerrain", TERRAIN_STATE("typ", "flags")]]);
/** ExclusionZone (FIELDS.md 3.5) over a struct exclusion_zone. */
export const EXCLUSION = T([["type", "zonetype", LIST(keysOf("type", "exclusionZone"))], ["rectangle", BOX]]);

// track.c's utrack[UTSZ] ring with utcnt entries and utpnt the next slot
const UTSZ = 100;
const utrack = () => { const a = staticAddr("utrack"); return (i) => nth(struct_nhcoord, a, i); };
/** HeroTrack (FIELDS.md 9.9). */
export const HERO_TRACK = fn(
  () => {
    const slot = utrack();
    return { capacity: UTSZ, count: staticCell("utcnt", int)[0], nextIndex: staticCell("utpnt", int)[0], slots: Array.from({ length: UTSZ }, (_, i) => [slot(i).x, slot(i).y]) };
  },
  (_, __, t) => {
    const slot = utrack();
    t.slots.forEach(([x, y], i) => { slot(i).x = x; slot(i).y = y; });
    staticCell("utcnt", int)[0] = t.count;
    staticCell("utpnt", int)[0] = t.nextIndex;
  },
);

// ---- presentation (FIELDS.md 14) -----------------------------------------------------------------------------

// The shadow terminal (termcap.c nomux_putch()) does not record every symbol the tty writes:
// one with a UTF-8 form (tty_print_glyph(): g_pututf8()) and a control character (below 32 once
// g_putch() strips the high bit, such as the Rogue level's IBM hero) leave the square of the
// screen as it was.  Such a square keeps a character drawn there earlier, and a redraw after an
// import would leave it blank: it is then recorded with a glyph that the terminal shows as that
// character, in the same colour (the square's remembered glyph when that one does, else the first
// such glyph), so the imported screen shows it; later drawing of the square then leaves it as the
// original game's does.
const unrecorded = (gi) => (SYMHANDLING(H_UTF8) && (tty_procs.wincap2 & WC2_U_UTF8STR) && gi.gm.u && gi.gm.u.utf8str) || (gi.ttychar & 0x7f) < 32;
const HIGHLIGHT = MG_PET | MG_OBJPILE | MG_FEMALE | MG_DETECT | MG_BW_LAVA | MG_BW_ICE;
/** The shadow terminal's cell "ch/fg/decgfx" for a glyph drawn without highlighting, else null. */
function cellOf(gi) {
  const c = gi.gm.customcolor;
  if (unrecorded(gi) || gi.gm.glyphflags & HIGHLIGHT || (c && !(c & NH_BASIC_COLOR))) return null;
  const color = c ? COLORVAL(c) : gi.gm.sym.color, fg = G.iflags.wc_color && color !== NO_COLOR ? color : 7;
  return `${gi.ttychar & 0x7f}/${fg}/${gi.ttychar & 0x80 && SYMHANDLING(H_DEC) ? 1 : 0}`;
}
const isRecord = (g) => { try { return glyphNumber(glyphRecord(g)) === g; } catch { return false; } };
function shownLike(gi) {
  const found = new Map();
  const shows = (x, y, g) => { map_glyphinfo(x, y, g, 0, gi); return cellOf(gi); };
  return (x, y, cell) => {
    if (cell.ch === 32 || cell.ch === 0 || cell.attr) return null; // (blank after a redraw too)
    const key = `${cell.ch}/${cell.fg}/${cell.decgfx}`, memory = G.level.locations[x][y].glyph;
    if (shows(x, y, memory) === key) return memory;
    if (!found.has(key)) {
      let hit = null;
      for (let g = 0; g < MAX_GLYPH && hit === null; g++) if (shows(x, y, g) === key && isRecord(g)) hit = g;
      found.set(key, hit);
    }
    return found.get(key);
  };
}
/** The turn the status line's time field shows (botl.c stat_update_time()). */
const shownTime = () => G.blstats[G.now_or_before_idx][BL_TIME].a.a_long;
/** The presentation document of the screen at the boundary (ctx.screenRow(y): a screen row). */
export function presentation(ctx) {
  const d = globalThis.ttyDisplay, toplin = d ? d.toplin : TOPLINE_EMPTY, messageWindow = {}, lines = [];
  for (let y = 0; toplin !== TOPLINE_EMPTY && y <= msgWindow().cury; y++) lines.push(ctx.screenRow(y).replace(/ +$/, ""));
  // (a window with nothing visible, as after #prevmsg, is written empty: an acknowledgement
  // needs text, and a reader shows an empty window as blank)
  if (lines.join("")) {
    messageWindow.currentMessages = [lines.join("\n")];
    messageWindow.requiresAcknowledgement = toplin === TOPLINE_NEED_MORE;
  }
  if (chars[G.toplines]) messageWindow.stagedMessages = [js_string(G.toplines)];
  const sp = stack_frame(), drawnGlyphs = [], map = wins[G.WIN_MAP], shown = shownLike(stack_struct(struct_glyphinfo));
  for (let y = 0; y < ROWNO; y++) {
    for (let x = 1; x < COLNO; x++) {
      const gi = G.gbuf[y][x].glyphinfo;
      let g = gi.glyph;
      // (tty_curs(): map column x is screen column x - 1)
      if (unrecorded(gi)) g = shown(x, y, nomux_buf[y + map.offy][x - 1 + map.offx]) ?? g;
      if (g !== G.level.locations[x][y].glyph) drawnGlyphs.push({ x, y, glyph: glyphRecord(g) });
    }
  }
  stack_pop(sp);
  return {
    format: "nethack-livesnap-presentation-1", schemaVersion: 1, partId: "presentation",
    terminal: { columns: 80, rows: 24 }, messageWindow, mapWindow: exportRec(G.iflags, MAP_WINDOW, ctx),
    displayOptions: exportRec(G.iflags, DISPLAY_OPTIONS, ctx), drawnGlyphs, extensions: {},
    statusTimeShown: G.flags.time && shownTime() !== G.moves ? String(shownTime()) : null,
  };
}

// the presentation options (iflags; import gives the record's, the rc file the rest)
const ATTRS = ["none", "bold", "dim", "italic", "underline", "blink", null, "inverse"]; // ATR_*
/** presentation document's mapWindow (FIELDS.md 14). */
export const MAP_WINDOW = T([
  ...rows("highlightPets=wc_hilite_pet highlightObjectPiles=hilite_pile useLocationMenus=getloc_usemenu skipSimilarTerrain=getloc_moveskip", B),
  ["coordinateDisplay", "getpos_coords", INV((c) => ({ m: "map", c: "compass", f: "full compass", s: "screen" })[String.fromCharCode(c)] ?? "none", [..."nmcfs"].map((c) => c.charCodeAt(0)))],
  "locationFilter=getloc_filter", ["petHighlightAttribute", "wc2_petattr", LIST(ATTRS)],
]);
// The symbol sets and symbol overrides (symbols.c).  A set is selected by name: the boot game of
// an import loaded the rc file's, so a set is loaded again only when the record names another
// (load_symset(), or the default symbols for null); the override tables are then put in place,
// and index.js drawScreen() assigns the symbols of the level.
const sameJSON = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const setName = (i) => cstr(G.symset[i].name);
const SYMSET = (i) => fn(() => setName(i), (_v, _p, name) => {
  if (name === setName(i)) return;
  if (name) load_symset(_(name), i);
  else { clear_symsetentry(i, 1); (i === ROGUESET ? init_rogue_symbols : init_primary_symbols)(); }
});
const BOULDER = SYM_BOULDER + SYM_OFF_X;
let symbolNames = null; // slot -> S_ name, from symbols.c loadsyms[] (the SYMBOLS= names)
function symbolName(i) {
  if (!symbolNames) {
    symbolNames = new Map();
    for (let k = 0; loadsyms[k].name; k++) if (loadsyms[k].range !== SYM_CONTROL && !symbolNames.has(loadsyms[k].idx)) symbolNames.set(loadsyms[k].idx, js_string(loadsyms[k].name));
  }
  return symbolNames.get(i);
}
const symbolSlot = (name) => { symbolName(0); for (const [i, n] of symbolNames) if (n === name) return i; fail(`unknown symbol ${name}`); };
/**
 * go.ov_primary_syms / ov_rogue_syms as SymbolOverride records.  The boulder option sets
 * S_boulder in both (optfn_boulder()) and is boulderCodePoint, applied first: a table lists
 * S_boulder only where it differs from that.
 */
const boulder = () => uchars[G.ov_primary_syms + BOULDER];
const OVERRIDES = (table) => fn(
  () => {
    const t = G[table], out = [];
    for (let i = 0; i < SYM_MAX; i++) if (uchars[t + i] && !(i === BOULDER && uchars[t + i] === boulder())) out.push({ symbol: symbolName(i), codePoint: uchars[t + i] });
    return out;
  },
  (_v, _p, list) => {
    const t = G[table], b = boulder();
    for (let i = 0; i < SYM_MAX; i++) uchars[t + i] = i === BOULDER ? b : 0;
    for (const o of list) uchars[t + symbolSlot(o.symbol)] = o.codePoint;
  },
);
// status highlights (botl.c): the rule strings #saveoptions writes (all_options_statushilites());
// import compiles them again when they differ from the boot game's (the rc file's)
function highlightRules() {
  const sp = stack_frame(), sb = stack_struct(struct_strbuf);
  strbuf_init(sb);
  all_options_statushilites(sb);
  const text = sb.str ? js_string(sb.str) : "";
  strbuf_empty(sb);
  stack_pop(sp);
  return text.split("\n").filter(Boolean).map((l) => l.replace(/^OPTIONS=hilite_status: */, ""));
}
const HIGHLIGHTS = fn(highlightRules, (_v, _p, rules) => {
  if (sameJSON(rules, highlightRules())) return;
  clear_status_hilites();
  memset(G.cond_hilites, 0, BL_ATTCLR_MAX * ulong.size);
  for (const r of rules) parse_status_hl1(_(r), 1);
  reset_status_hilites();
});
const conditions = () => [...Array(CONDITION_COUNT).keys()].map((i) => condtests[i]);
const CONDITIONS = fn(
  () => conditions().filter((c) => c.enabled).map((c) => js_string(c.useroption)),
  (_v, _p, keys) => conditions().forEach((c) => { c.enabled = keys.includes(js_string(c.useroption)) ? 1 : 0; }),
);
// menu colours (coloratt.c): gm.menu_colorings holds the latest declaration first; a rule's
// colour and attribute are spelled as #saveoptions spells them (clr2colorname(), attr2attrname())
const colorSpec = (m) => js_string(clr2colorname(m.color)) + (m.attr !== ATR_NONE ? "&" + js_string(attr2attrname(m.attr)) : "");
const menuColors = () => chain(G.menu_colorings, "next").reverse().map((m) => ({ pattern: js_string(m.origstr), colorSpec: colorSpec(m) }));
const MENU_COLORS = fn(menuColors, (_v, _p, rules) => {
  if (sameJSON(rules, menuColors())) return;
  const on = G.iflags.use_menu_color; // (add_menu_coloring_parsed() turns it on)
  free_menu_coloring();
  for (const r of rules) {
    const [c, a] = r.colorSpec.split("&");
    const color = [...Array(CLR_MAX + 1).keys()].find((i) => js_string(clr2colorname(i)) === c);
    add_menu_coloring_parsed(_(r.pattern), color, a ? ATTRS.indexOf(a) : ATR_NONE);
  }
  G.iflags.use_menu_color = on;
});
// the colour enumeration of menuHeadingColor (the 16 colours, "no color" in NO_COLOR's place)
const HEADING_COLORS = (() => { const k = keysOf("menuHeadingColor", "displayOptionsPresentation").slice(0, -1); k.splice(NO_COLOR, 0, "no color"); return k; })();
/** A field written only when it differs from its schema default (the record's fields added later). */
const OR_DEFAULT = (w, path, c) => {
  const d = defaultOf("displayOptionsPresentation", w);
  return [w, path, fn((v, p, ctx) => { const x = c.get(v, p, ctx); return sameJSON(x, d) ? undefined : x; }, (v, p, x, ctx) => c.set(v, p, x ?? d, ctx))];
};
/** presentation document's displayOptions (FIELDS.md 14). */
export const DISPLAY_OPTIONS = T([
  ...rows(`useColor=wc_color useInverse=wc_inverse customColors=customcolors customSymbols=customsymbols hitPointBar=wc2_hitpointbar
    persistentInventory=perm_invent menuOverlay=menu_overlay useMenuColor=use_menu_color topScoresWindow=toptenwin`, B),
  ["primarySymbolSet", SYMSET(PRIMARYSET)], ["rogueSymbolSet", SYMSET(ROGUESET)],
  ["boulderCodePoint", fn(() => boulder() || 96, (_v, _p, c) => { uchars[G.ov_primary_syms + BOULDER] = uchars[G.ov_rogue_syms + BOULDER] = c === 96 ? 0 : c; })],
  OR_DEFAULT("primarySymbolOverrides", "", OVERRIDES("ov_primary_syms")),
  OR_DEFAULT("rogueSymbolOverrides", "", OVERRIDES("ov_rogue_syms")),
  OR_DEFAULT("warningCodePoints", "", fn(() => [...Array(WARNCOUNT).keys()].map((i) => uchars[G.warnsyms + i]), (_v, _p, l) => l.forEach((c, i) => { uchars[G.warnsyms + i] = c; }))),
  ["statusLines", "wc2_statuslines", INV((n) => (n === 3 ? "three" : "two"), [2, 3])],
  "statusHighlightTurns=hilite_delta",
  OR_DEFAULT("statusHighlightRules", "", HIGHLIGHTS),
  OR_DEFAULT("statusConditions", "", CONDITIONS),
  OR_DEFAULT("statusConditionSort", "", fn(() => (G.condmenu_sortorder ? "ranking" : "alphabetical"), (_v, _p, k) => { G.condmenu_sortorder = k === "ranking" ? 1 : 0; })),
  ["persistentInventoryMode", "perminv_mode", LIST(["none", "all except gold", "full including gold", null, null,
    "all except gold with unused letters", "full including gold with unused letters", null, "items in use"])],
  OR_DEFAULT("menuHeadingColor", "menu_headings.color", LIST(HEADING_COLORS)),
  OR_DEFAULT("menuHeadingAttribute", "menu_headings.attr", LIST(ATTRS)),
  "menuObjectSymbols=menuobjsyms",
  OR_DEFAULT("menuColorRules", "", MENU_COLORS),
]);
