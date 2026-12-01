// phase2-adapter.mjs - the Phase II judge's entry points (phase2/README.md, "Detailed
// specification").  The game behind them is js/phase2/session.js:
//
//   createSession(config, context)       launchConfig() checks config; openSession() boots a
//                                        game and plays it to its first wait for a key
//   importLivesnap(record, config, ctx)  the envelope is checked here; openImportedSession()
//                                        refuses a record whose config differs and rebuilds its
//                                        game (js/livesnap/index.js, "Import")
//   session.step(key)                    Session.step(): undo key, #undo/#redo, else one more key
//   session.exportLivesnap()             Session.exportLivesnap() -> js/livesnap/index.js
//                                        exportLivesnap(); only at phase 'command'
//   session.close()                      Session.close(): the game's files go to context.storage
//
// Every call returns or throws promptly in any state: after the game ends step() repeats the
// last screen, export throws, close() may be called again.
//
// Where each Phase II feature lives (every file opens with a section index and a list of facts):
//
//   Base (the engine at the new C reference)
//     js/src, js/win/tty, js/sys, js/dat   emitted from the C by tools/nh2js; a changed C line is
//                                          a changed JS line in the function of the same name
//     tools/c2js/patches/*.mjs             every place the C is changed for this port, with why
//   Undo and redo (phase2/UNDO.md)
//     js/phase2/session.js                 Session: step(), undo(), redo(), history points,
//                                          observations; what a move is and when one is recorded
//     js/phase2/history.js                 keys, history points and the redo list
//     js/phase2/page-image.js              the heap image and its 4 KiB page deltas per point
//     js/phase2/undo-keys.js               ^Z (or ^Y) and the count typed before it
//     js/phase2/loop-resume.js             long prompts resumed at their loop, not replayed
//     js/phase2/screen.js, rng.js          the screen and PRNG calls of an observation
//   Extensions (phase2/extensions/API.md)
//     js/ext/loader.js                     module listing and selection, declaration checks,
//                                          refusals, hook dispatch rules, api.state
//     js/ext/content.js                    module object/monster/artifact types, branch, levels
//     js/ext/api.js                        the 64 api operations, each beside its engine call
//     js/ext/host.js                       ExtensionHost and every ext_* hook entry point, with
//                                          the C site that calls it and what its answer means
//     tools/c2js/patches/ext/*.mjs         the hook call sites added to the C
//   Livesnap (phase2/state/FIELDS.md)
//     js/livesnap/index.js                 exportLivesnap(), importRecord(): the session record,
//                                          what is refused, the order of import
//     js/livesnap/tables.js                every record as rows `wire name = C member`, run in
//                                          both directions
//     js/livesnap/codec.js                 the codecs the rows name; glyphs and map squares
//     js/livesnap/kit.js                   the kit's registry and schema, bound below

import { openImportedSession, openSession } from "./js/phase2/session.js";
import { InMemoryStorage } from "./js/storage.js";
import { useKit } from "./js/livesnap/kit.js";
import registry from "./phase2/state/nethack-5.0.0.json" with { type: "json" };
import schema from "./phase2/state/livesnap.schema.json" with { type: "json" };

// Livesnap's enumerations and schema defaults come from the kit (phase2/state), bound once per
// process before any game: js/livesnap/codec.js reads them when first loaded, which the first
// createSession() does once the engine is loaded.  js/ itself names no path into the kit.
useKit(registry, schema);

/** A new game: { session, observation }. */
export async function createSession(config, context = {}) {
  const { session, observation } = await openSession(launchConfig(config), context.storage ?? new InMemoryStorage());
  return { session: judgeSession(session), observation };
}

/** A game resumed from a Livesnap record, with context.storage its fresh store: { session, observation }. */
export async function importLivesnap(record, config = record?.config, context = {}) {
  if (record?.format !== "mazes-phase2-session-3" || record.game?.format !== "nethack-livesnap-bundle-1") {
    throw new Error("importLivesnap: not a mazes-phase2-session-3 Livesnap record");
  }
  const { session, observation } = await openImportedSession(launchConfig(config), context.storage ?? new InMemoryStorage(), record);
  return { session: judgeSession(session), observation };
}

// The judge awaits each call before the next; a call made while another is pending (a step
// waiting for extension modules to be imported) runs after it, on the game it leaves.
function judgeSession(session) {
  let last = null;
  const queued = (call) => (last = Promise.allSettled([last]).then(call));
  return {
    step: (key) => queued(() => session.step(String(key))),
    exportLivesnap: () => queued(() => session.exportLivesnap()),
    close: () => queued(() => session.close()),
  };
}

// config: { seed, datetime, tzOffset, nethackrc, jsModules?, unix_username?, configfile_path?,
// historyLimit? }, with tzOffset 0 and historyLimit 100 when omitted.
function launchConfig(config) {
  const c = { ...config, tzOffset: config.tzOffset ?? 0, historyLimit: config.historyLimit ?? 100 };
  const fail = (what) => {
    throw new TypeError(`config.${what}`);
  };
  if (!Number.isSafeInteger(c.seed)) fail("seed must be a safe integer");
  if (typeof c.datetime !== "string" || !/^[0-9]{14}$/.test(c.datetime)) fail("datetime must be YYYYMMDDhhmmss");
  if (!Number.isInteger(c.tzOffset)) fail("tzOffset must be an integer");
  if (typeof c.nethackrc !== "string") fail("nethackrc must be a string");
  if (!Number.isInteger(c.historyLimit) || c.historyLimit < 1 || c.historyLimit > 250) fail("historyLimit must be 1..250");
  for (const key of ["unix_username", "configfile_path"]) {
    if (c[key] !== undefined && typeof c[key] !== "string") fail(`${key} must be a string`);
  }
  if (c.jsModules !== undefined && !Array.isArray(c.jsModules)) fail("jsModules must be an array");
  return c;
}
