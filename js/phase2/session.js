// phase2/session.js - one game for the judge's adapter (phase2-adapter.mjs): played key by
// key, observed after every key, with undo and redo of whole moves (phase2/UNDO.md).  It
// drives the machine of host/boot.js through the hooks of machineHooks(), and calls
// history.js (keys and points), page-image.js (heap deltas), undo-keys.js (^Z and its count),
// loop-resume.js (resume points), screen.js and rng.js (observations), js/ext/host.js
// (extension modules) and js/livesnap (saves).  The C side of undo is in the emitted engine:
// sys/c2js/nhjs_tty_api.js (nhjs_history_command(), nhjs_cut_extcmd_count(),
// nhjs_loop_top()), the allmain.c (boundaries), getline.c, cmd.c, getpos.c, wizcmds.c,
// wintty.c and insight.c patches.
//
// How a key is played (step()):
//   1. snapshot - `live` (host/snapshot.js) holds the game as it was at the last command
//      point of moveloop_core() it passed, where it is about to read a command (or the top
//      of an iteration that reads none): heap, file-system journal mark, runtime marks,
//      signal table and the extension host's state.  atBoundary() takes it there, copying
//      only the heap pages that changed in the ranges that can hold state (heapRanges()).
//   2. rewind   - runOnce() restores it (those ranges of the heap).
//   3. replay   - nhjs_session_run() (sys/c2js/nhjs_tty_api.c) enters the move loop again
//      (its phase, in the restored heap, says where: at a command point it calls rhack() at
//      once; nothing of a JS call stack is kept or needed),
//      and keyRead() hands the game history.keys from the move's first key on: the game being
//      deterministic, the keys typed before give the same results again, and only what
//      follows the previous observation is reported (frames once key `newFrom` is reached,
//      RNG log bytes past `rngFrom`).  At the first key not typed yet keyRead() answers -1,
//      nhjs_tgetch() longjmps out of the game, and observe() reads the screen.
//   A move that reads many keys in one loop (getpos()'s cursor, a line of text, a menu) would
//   replay every earlier iteration for each key: there loop-resume.js jumps to the latest
//   iteration reached.
//
// History (history.js holds keys and points; the session decides what a point holds).  The
// first time the game's parse() reads a command's first key after a boundary, record() adds
// a history point (pointAt()): the key's index, the screen, cursor and turn shown, the RNG
// log's length, the runtime's, signals' and extension host's state of the boundary, and two
// ways back to the point before it:
//   - back:     page deltas of the heap (page-image.js): `image` is the heap at the newest
//               point; advanceImage() moves it forward and keeps the 4 KiB pages that
//               changed with their old contents;
//   - journals: the file-system journals (host/vfs.js) of the boundaries passed since the
//               point before, each one able to roll back its stretch of file changes.
// restore() takes the game back: it rolls back the journals and rewinds the pages of every
// undone point, newest first, copies the image into the heap, restores the runtime, signals
// and extension host state, and takes `live` there again.  The heap is then at the command
// point, about to read the next command: `parked` until the next run.
// Everything of the game's state is in what that puts back: the PRNG streams (rnd.c's
// rnglist[]), the undo conduct and every other C global are heap bytes; the RNG log and the
// game's files are file-system nodes; api.state is in the extension host's state.  An undo
// thus runs no game code: its cost is the undone points' page writes and two heap-sized
// copies (the image into the heap, live.take()).
// Redo (redo()) restores the current point, types the waiting moves' keys again and replays
// them in one run with nothing reported; the boundary where each ends becomes a point again.
//
// UNDO.md -> code:
//   Moves              record() at the first parse() key after a boundary (keyRead())
//   Retention          History.add() keeps historyLimit points behind the current one;
//                      History.undo() and redo() go as far as they can: with nothing to
//                      undo, undo(n) is undo(0), the current point shown again
//   ^Z                 undoKeyCount() (undo-keys.js), before the key reaches the game: the
//                      session sees every key first, so neither ^Z nor its count is ever
//                      a key of a move; anywhere but a command boundary it is the game's
//   #undo, #redo       getline.c and cmd.c patches -> nhjs_history_command() -> hook
//                      `history` -> `request`, answered by answer() once the move ends (the
//                      command itself is an ordinary extended command, so prompting,
//                      cancelling and "unknown extended command" are NetHack's own)
//   What undo shows    pointObservation(): the point's own screen and turn, no rng, no frames
//                      (an undo runs no game code; a redo's replay reports neither: newFrom
//                      Infinity, rngFrom then moved past its calls)
//   Redo, branching    History.add() drops `tail` for a move that is not a redone one
//   Undo conduct       History.type() marks the first key of a branching move
//                      (conductKeys); keyRead() raises u.uconduct.reserved1 before the game
//                      reads it; the heap carries it through undo; insight.c patch prints it
//   Cancelling         getline.c and cmd.c patches -> nhjs_extcmd_cancelled() -> answer():
//                      undo(0) when moves wait, else amend()
//   terminal           step() repeats the last screen once the game has ended
//   `undo` option      iflags.undo (the reference build's option, nethack-c/patches/007), off:
//                      undoKeyCount() lets ^Z through (NetHack's suspend command);
//                      nhjs_history_command() sends count 0: undo(0) or redo(0), which
//                      shows the current point again (the screen before the '#');
//                      the getline.c patch cuts no count, so "#undo 2" is unknown
//   Livesnap           index.js importRecord() sets iflags.undo from settings.historyEnabled;
//                      the conduct is the hero's conduct.reserved1 (livesnap/tables.js)
//
// Limits: historyLimit points (each about 20 to 40 heap pages, a screen copy, the journals);
// the keys of the current line of play and of the waiting moves; up to 4 heap-sized byte
// arrays (`spare`) reused by the next sessions.
//
// Extension modules (js/ext): the extension host's state is part of every snapshot (`extra`)
// and every point (`ext`), so undo rolls api.state back with the heap.  Enabling modules
// imports their code asynchronously: the game stops with NeedImport and runs again once it
// is imported (run()), which is why step() can return a Promise.  A loop resume point sets
// the extension host's state back too (loop-resume.js).
//
// Livesnap (js/livesnap): exportLivesnap() only at phase 'command'; after an undo or a redo
// the parked game is first run on to its prompt.  openImportedSession() boots a game that
// the record replaces at its first boundary (`importer`); history starts there.  Every game
// tracks the move of each message (trackMessageMoves()), which the tty does not keep and a
// record needs.

import "../jsmain.js"; // the game's entry module for host/game.js loadMachine()
import { loadMachine } from "../host/game.js";
import { MachineSnapshot } from "../host/snapshot.js";
import { keyBytes } from "../host/capture.js";
import { RNG_LOG_PATH, playerNameFromRc } from "../host/env.js";
import { isGameEnd } from "../host/endgame.js";
import { utf8Bytes } from "../host/utf8.js";
import { isFile } from "../host/vfs.js";
import { restorePersistentVfs, snapshotPersistentVfs } from "../persistence.js";
import { rt_state_restore, rt_state_save } from "../rt/heap.js";
import { addr_of } from "../rt/struct.js";
import { History } from "./history.js";
import { LoopResume } from "./loop-resume.js";
import { PageImage } from "./page-image.js";
import { rngCalls, rngLogBytes } from "./rng.js";
import { SCREEN_BYTES, screenOf } from "./screen.js";
import { undoCount, undoKey } from "./undo-keys.js";

const DEFAULT_RC_PATH = "/home/rodney/.nethackrc";

// the game's globals the session reads, from the emitted modules the machine has loaded
let engine = null;
async function loadEngine() {
  const machine = await loadMachine();
  if (!engine) {
    const [decl, hack, termcap, ext, moves] = await Promise.all([
      import("../src/decl.js"),
      import("../src/hack.h.js"),
      import("../win/tty/termcap.js"),
      import("../ext/host.js"), // the extension host (it imports the game's modules too)
      import("../livesnap/codec.js"), // Livesnap's message moves are tracked in every game
    ]);
    const { iflags, program_state, svm, gc, gm, go, u } = decl;
    const { ExtensionHost, NeedImport } = ext;
    engine = { machine, iflags, program_state, svm, gc, gm, go, u, commandInp: hack.commandInp, screenAt: addr_of(termcap.nomux_buf),
      ExtensionHost, NeedImport, trackMessageMoves: moves.trackMessageMoves };
  }
  return engine;
}

// What of the heap can differ between two boundaries a and b ({ arena, sp, top }): the
// statics in use, the C library's data, the live C stack and malloc's heap (host/boot.js).
// Below the stack pointer the stack is dead: the game's frames are zeroed when made there
// (rt/heap.js stack_alloc()).
function heapRanges(layout, a, b) {
  return [
    [0, Math.max(a.arena, b.arena)],
    [layout.globalBase, layout.stackEnd],
    [Math.min(a.sp, b.sp), Math.max(a.top, b.top)],
  ];
}

const pointObservation = (p) => ({
  phase: "command",
  turn: p.turn,
  screen: screenOf(p.screen, p.cursor),
  rng: [],
  animationFrames: [],
});

/** Start a game: { session, observation } (config as phase2-adapter.mjs checks it). */
export async function openSession(config, storage) {
  const session = new Session(config, storage, await loadEngine());
  return { session, observation: await session.start() };
}

/**
 * Resume a Livesnap record (js/livesnap): a fresh game is booted with the record's options
 * (anything it asks before its first turn answered with Enter) and, at its first move-loop
 * boundary, replaced by the record's game; play resumes at that command boundary.
 */
export async function openImportedSession(config, storage, record) {
  const engine = await loadEngine();
  const { importRecord, bootRc, checkConfig, beforeBoot } = await import("../livesnap/index.js");
  checkConfig(record, config);
  const session = new Session(config, storage, engine);
  session.bootRc = bootRc(record);
  await beforeBoot(session, record);
  session.importer = () => importRecord(session, record);
  const observation = await session.start();
  // a record the game cannot be rebuilt from stops it with an error: the import throws
  if (session.ended) {
    session.close();
    throw session.error ?? new Error("importLivesnap: the imported game ended");
  }
  return { session, observation: { ...observation, rng: [], animationFrames: [] } };
}

// heap-sized byte arrays of closed sessions (allocating them anew for each game grows the
// process: they are outside the JS heap)
const spare = [];

class Session {
  // play
  vfs; // the game's file system (host/vfs.js), made by start()
  hooks; // machineHooks(): machine.current while this session plays
  live = new MachineSnapshot(spare.pop()); // the last boundary passed (overview, step 1)
  liveLimits = null; // { arena, sp, top } at that boundary (heapRanges())
  liveWhere = null; // where live was taken: atBoundary()'s `where`, null by start()
  // a top of moveloop_core() is passed without a snapshot unless an action of several turns
  // goes on; when the game then waits for a key before its command point (a --More-- of the
  // monsters' moves, a wish, the questions of a death), the next run takes one at that top,
  // so that the keys after it do not play the command before it again: topsPassed counts the
  // tops a run passes, lastWhere is the last boundary it passed, wantTop the top (by count)
  // the next run takes, takeTopAt the one this run takes (0: none)
  topsPassed = 0; lastWhere = null; wantTop = 0; takeTopAt = 0;
  loops = new LoopResume(this); // the loop tops of the move being played
  waitingAt = 0; // the key the game waits for
  rngFrom = 0; // RNG log bytes reported so far
  cursor = { col: 0, row: 0 }; // the last capture's
  last = null; // the last observation
  ended = false; // the game ended (or the session closed)
  persisted = false; // the game's files went to storage (persist())
  rcPath; // where the rc file is (config.configfile_path or DEFAULT_RC_PATH)
  persistSkip; // the paths persist() leaves out: data files, sysconf, rc files, RNG log
  // reset by each run (runOnce()):
  //   newFrom          the first key whose animation frames are reported (null: all; RNG
  //                    calls are reported by log position, rngFrom)
  //   replaying        true until key newFrom is read
  //   resuming         true until the run is back at the boundary `live` was taken at
  //   frames           the animation frames reported
  //   awaitingCommand  from a boundary to parse()'s first key; commandAt that key's index
  // and besides: parked while the heap is a restored point's (restore(), until the next run);
  // importing the Promise of a NeedImport; error the JS error (not a game end) that stopped
  // the game
  newFrom; replaying; resuming; frames; awaitingCommand; commandAt; parked; importing; error;
  // history
  image = new PageImage(spare.pop()); // the heap at the current point's boundary
  unsaved = new Set(); // the pages live's takes copied since the image was last advanced
  journals = []; // file-system journals of the boundaries passed since the current point
  request = null; // #undo, #redo or a cancelled # prompt, answered once the move ends
  redoing = null; // while redone moves replay: the key indices where they end
  // an import (openImportedSession()): the boot game's rc file (livesnap/index.js bootRc()),
  // and what applies the record at its first moveloop_core(), then null; set by
  // importRecord(): the record's game id, kept in later exports, and a call at each command
  // boundary (the imported game's resume() at its first)
  bootRc; importer; gameId; atCommand;

  constructor(config, storage, engine) {
    this.config = config;
    this.storage = storage;
    this.engine = engine;
    this.machine = engine.machine;
    this.history = new History(config.historyLimit);
    // the extension modules of config.jsModules (refused here, before the game starts, when
    // one breaks the rules); `extra` is the JS state host/snapshot.js keeps with the heap
    this.extensionHost = new engine.ExtensionHost(config.jsModules ?? [], { vfs: () => this.vfs });
    this.extra = { ext: this.extensionHost };
  }

  start() {
    const m = this.machine;
    this.vfs = m.newGame({ datetime: this.config.datetime, tzOffset: this.config.tzOffset });
    this.hooks = this.machineHooks();
    m.current = this.hooks;
    this.install();
    this.live.take(m, this.extra);
    const finish = () => (this.last = this.observe());
    const importing = this.run(null);
    return importing ? importing.then(finish) : finish();
  }

  /**
   * The observation after one more key (a string of one or more UTF-16 units); a Promise of
   * it when the key makes the game import extension modules.
   */
  step(key) {
    if (this.ended) return { ...this.last, rng: [], animationFrames: [] };
    this.checkMachine("step");
    const bytes = [];
    for (let i = 0; i < key.length; i++) bytes.push(...keyBytes(key.charCodeAt(i)));
    const count = this.undoKeyCount(bytes);
    if (count) return (this.last = this.undo(count));
    this.history.type(bytes);
    const finish = () => (this.last = this.request ? this.answer(this.request) : this.observe());
    const importing = this.run(this.waitingAt);
    return importing ? importing.then(finish) : finish();
  }

  /** The Livesnap record of the game at this command boundary (js/livesnap). */
  async exportLivesnap() {
    // only a command boundary can be saved (README, "phase"): refused at once otherwise (an
    // ended game has freed its windows, which the export would walk)
    const why = !this.live ? "the session is closed" : this.ended ? "the game has ended" : this.last.phase !== "command" && "not at a command boundary";
    if (why) throw new Error(`exportLivesnap: ${why}`);
    this.checkMachine("exportLivesnap");
    const { exportLivesnap } = await import("../livesnap/index.js");
    // after an undo or a redo the heap is the boundary's: the game is first run on to the
    // command prompt (the keys since are none, so nothing is played)
    if (this.parked) this.run(this.waitingAt);
    return exportLivesnap(this);
  }

  /** Screen row y as text (the message window rows of a Livesnap presentation). */
  screenRow(y) {
    const b = this.screenBytes();
    let s = "";
    for (let x = 0; x < 80; x++) s += String.fromCharCode(b[(y * 80 + x) * 4] || 32);
    return s;
  }

  close() {
    if (this.machine.current === this.hooks) {
      this.persist();
      this.machine.current = null;
    }
    // what only play needs goes (a closed session's step() repeats its last screen); the
    // heap images serve the next game
    if (this.live) spare.push(this.live.bytes, this.image.bytes ?? this.image.spare);
    spare.splice(0, spare.length - 4);
    this.ended = true;
    this.live = this.image = this.history = this.journals = this.loops = null;
  }

  // Sessions share the one machine and are played one after the other (README): once another
  // session has started, this one refuses to go on, rather than play on a heap and JS state
  // (rt/struct.js views, the tty's) that are no longer its game's.
  checkMachine(call) {
    if (this.machine.current !== this.hooks) throw new Error(`${call}: another session has started since this one; sessions are played one at a time`);
  }

  // ---- running the game --------------------------------------------------------------------

  // The callbacks of the game's C code, bound by host/boot.js while this session is
  // machine.current.  The C callers are in sys/c2js/nhjs_tty_api.c unless named.
  machineHooks() {
    const entry = this.machine.entry;
    const vfs = this.vfs;
    const fileMode = 0o666 & ~vfs.umask; // as fopen(path, "wb") creates them
    return {
      // nhjs_js_key(i) from nhjs_tgetch(): key byte i, or -1 when it is not typed yet
      key: (i) => (this.importer ? this.bootKey(i) : this.keyRead(i)),
      // the ext_* functions the extension patches call (include/extern.h; js/ext/host.js
      // makeEntryPoints() and events.js)
      ext: this.extensionHost.entryPoints,
      // nhjs_js_capture() from nhjs_tty_capture_boundary(), at each NOMUX capture marker
      // (win/tty/termcap.c): anim 1 for a delay_output() frame, 0 before a key is read
      capture: (anim, seq, animId, col, row) => this.captured(anim, col, row),
      // nhjs_js_resume() from nhjs_loop_top(), the loop tops (loop-resume.js)
      resume: (id, vars, key) => this.loops.reached(id, vars, key),
      // nhjs_js_boundary(where): 0 once before moveloop_start(), 1 at the top of every
      // moveloop_core() (nhjs_moveloop_boundary()), 2 where it is about to read a command
      // (nhjs_command_boundary(), allmain.c patches)
      boundary: (where) => {
        const replace = where === 1 && this.importer;
        if (replace) { // the first moveloop_core(): the record replaces the boot game
          this.importer = null;
          replace();
        }
        this.atBoundary(where, replace);
      },
      // nhjs_install_data_files() from nhjs_install_data(): the game's data files (js/dat)
      installData: () => {
        for (const [path, data] of entry.dataFiles()) vfs.writeFile(path, data, fileMode);
      },
      // nhjs_js_history(what, count): what 1 #undo N and 2 #redo N, from doundo() / doredo()
      // (cmd.c patch, nhjs_history_command(); count 0: a bare one with the undo option off),
      // what 0 the extended-command prompt cancelled (getline.c and cmd.c patches,
      // nhjs_extcmd_cancelled()).  A redone move that cancelled one has its keys joined to
      // the move before (amend()): no request then.
      history: (what, count) => {
        if (!this.redoing) this.request = { kind: ["cancel", "undo", "redo"][what], count };
      },
    };
  }

  // The session's parameters, the game data, the C driver's files, then the files earlier
  // games left in storage (as host/game.js does, with the Phase II configuration).
  install() {
    const { clib, entry } = this.machine;
    const c = this.config;
    const vfs = this.vfs;
    const cString = (text) => {
      const bytes = utf8Bytes(text);
      const p = clib.fn.malloc(bytes.length + 1);
      clib.HEAPU8.set(bytes, p);
      clib.HEAPU8[p + bytes.length] = 0;
      return p;
    };
    const setenv = (name, value) => clib.call("setenv", name, value, 1);
    this.engine.trackMessageMoves();
    const rc = this.bootRc ?? c.nethackrc;
    entry.nhjs_session_init(cString(String(c.seed)), cString(c.datetime), cString(rc), cString(playerNameFromRc(rc)));
    entry.nhjs_install_data();
    this.persistSkip = new Set(Array.from(vfs.walk("/"), ([path]) => path));
    entry.nhjs_install_files();
    setenv("NHJS_UNBOUNDED_CAPTURE", "1"); // every capture holds the whole screen, as recorded
    setenv("NHJS_TZ_OFFSET", String(c.tzOffset)); // the clock's fixed offset (src/calendar.c)
    clib.call("unsetenv", "NETHACK_RNGLOG_DISP"); // display-only PRNG calls are not reported
    const rcPath = c.configfile_path ?? DEFAULT_RC_PATH;
    vfs.writeFile(rcPath, utf8Bytes(rc));
    this.rcPath = rcPath;
    if (rcPath.endsWith("/.nethackrc")) setenv("HOME", rcPath.slice(0, -"/.nethackrc".length) || "/");
    else setenv("NETHACKOPTIONS", `@${rcPath}`);
    if (c.unix_username !== undefined) {
      setenv("USER", c.unix_username);
      setenv("LOGNAME", c.unix_username);
    }
    restorePersistentVfs(vfs, this.storage);
    for (const path of ["/sysconf", RNG_LOG_PATH, rcPath]) this.persistSkip.add(path);
    for (const [path, node] of vfs.walk("/")) {
      if (path.endsWith("/.nethackrc") && isFile(node.mode)) this.persistSkip.add(path);
    }
  }

  // Run from the live snapshot until the game waits for a key not typed yet, or ends.
  // Animation frames count once the game asks for key `newFrom` (null: from the start).
  // When it stops to import extension modules, it runs again once they are imported: then
  // run() returns a Promise of that.
  run(newFrom) {
    if (!this.runOnce(newFrom)) return null;
    return (async () => {
      do await this.importing;
      while (this.runOnce(newFrom));
    })();
  }

  // One run (steps 2 and 3 of the overview); true when the game stopped to import modules.
  runOnce(newFrom) {
    const { clib, entry } = this.machine;
    // what the run before may have changed: past live's arena only what it made (rt_state_save())
    const limits = this.liveLimits;
    this.live.restore(this.machine, limits ? heapRanges(clib.layout, limits, { ...limits, arena: rt_state_save().next }) : undefined);
    this.loops.rerun();
    this.topsPassed = 0;
    this.lastWhere = null;
    this.takeTopAt = this.wantTop;
    this.wantTop = 0;
    this.resuming = this.liveWhere === 0 || this.liveWhere === 1;
    this.newFrom = newFrom;
    this.replaying = newFrom !== null;
    this.frames = [];
    // a run from a command point is at its boundary: parse()'s first key is the command's, as
    // when the run passed the point (keyRead(): the point's record, an import's atCommand)
    this.awaitingCommand = this.liveWhere === 2;
    this.commandAt = -1;
    this.request = null;
    this.parked = false;
    const sp = clib.stackSave();
    try {
      entry.nhjs_session_run();
    } catch (error) {
      clib.stackRestore(sp); // the C stack as before the run, whatever the throw left
      if (error instanceof this.engine.NeedImport) {
        this.importing = error.promise;
        return true;
      }
      this.ended = true;
      if (!isGameEnd(error)) this.error = error;
      this.persist();
    }
  }

  keyRead(i) {
    const { iflags, program_state, u } = this.engine;
    if (this.replaying && i >= this.newFrom) this.replaying = false;
    // the first key parse() reads since the boundary: the game is at a command boundary
    if (this.awaitingCommand && iflags.in_parse && program_state.input_state === this.engine.commandInp) {
      this.awaitingCommand = false;
      this.commandAt = i;
      const first = i > (this.history.current?.keyIndex ?? -1); // not reached before
      this.atCommand?.(i);
      // no point after #undo, #redo or a cancelled # (answer() decides), nor, in a redo, at
      // a boundary inside a redone move (one that cancelled a # prompt)
      if (first && !this.request && (!this.redoing || this.redoing.has(i))) this.record(i);
    }
    // the first key of a move that discarded undone moves: the undo conduct goes up (on
    // every run that reads the key: each starts from a heap from before it)
    if (this.history.conductKeys.has(i)) u.uconduct.reserved1 += 1;
    const keys = this.history.keys;
    if (i < keys.length) return keys[i];
    this.waitingAt = i;
    // waiting between a top and the command point: the next run keeps that top (topsPassed)
    this.wantTop = this.lastWhere === 1 ? this.topsPassed : 0;
    return -1;
  }

  // a key the boot game of an import reads before its first turn (an rc error to acknowledge,
  // a --More--): Enter
  bootKey(i) {
    if (i > 100) throw new Error("importLivesnap: the boot game keeps asking questions");
    return 10;
  }

  captured(anim, col, row) {
    this.cursor = { col, row };
    if (anim && !this.replaying) this.frames.push(screenOf(this.screenBytes(), this.cursor));
  }

  // Where play can be resumed: the top of moveloop_core() (where 1, or 0 before the loop) or
  // its command point (where 2: the game is about to read a command, rhack()).  The live
  // snapshot is taken at the command point; at a top only while an action of several turns
  // goes on (gm.multi, go.occupation: no command is read in between), and after an import.
  // A run from the command point does not play the turn's monster moves and once-per-turn
  // work again, which the top's iteration does before it.
  atBoundary(where, imported) {
    if (where === 2) this.awaitingCommand = true;
    this.lastWhere = where;
    if (where === 1) this.topsPassed++;
    // a run from a snapshot at a top first comes back to the top it was taken at
    if (this.resuming) {
      this.resuming = false;
      return;
    }
    const { gm, go } = this.engine;
    if (where === 1 && !imported && !gm.multi && !go.occupation && this.topsPassed !== this.takeTopAt) return;
    this.takeTopAt = 0;
    const { clib } = this.machine;
    this.journals.push(this.vfs.journal); // the file changes since the last take (its mark())
    const limits = { arena: rt_state_save().next, sp: clib.stackSave(), top: clib.sbrk(0) >>> 0 };
    for (const page of this.live.take(this.machine, this.extra, this.liveLimits && heapRanges(clib.layout, limits, limits))) this.unsaved.add(page);
    this.loops.clear();
    this.liveWhere = where;
    this.liveLimits = limits;
  }

  screenBytes() {
    const at = this.engine.screenAt;
    return this.machine.clib.HEAPU8.subarray(at, at + SCREEN_BYTES);
  }

  observe() {
    const log = rngLogBytes(this.vfs);
    const observation = {
      phase: this.ended ? "terminal" : this.commandAt === this.waitingAt ? "command" : "prompt",
      turn: Number(this.engine.svm.moves),
      screen: screenOf(this.screenBytes(), this.cursor),
      rng: rngCalls(log, this.rngFrom),
      animationFrames: this.frames,
    };
    this.rngFrom = log.length;
    return observation;
  }

  persist() {
    if (this.persisted) return;
    snapshotPersistentVfs(this.vfs, this.storage, this.persistSkip);
    this.persisted = true;
  }

  // ---- history -----------------------------------------------------------------------------

  // What a point keeps of the game at its command boundary; the live snapshot is the
  // boundary play resumes from.
  pointAt(keyIndex, back, journals) {
    const live = this.live;
    return {
      keyIndex,
      back,
      journals,
      top: live.top,
      limits: this.liveLimits,
      rt: live.rt,
      signals: live.signals,
      ext: live.values.ext,
      screen: this.screenBytes().slice(),
      cursor: this.cursor,
      turn: Number(this.engine.svm.moves),
      rngEnd: rngLogBytes(this.vfs).length,
    };
  }

  // The heap image moves to the live snapshot; returns the old pages (added to `back`).
  advanceImage(back) {
    const changed = this.image.advance(this.live.bytes, this.unsaved, back);
    this.unsaved.clear();
    return changed;
  }

  record(keyIndex) {
    this.history.add(this.pointAt(keyIndex, this.advanceImage(), this.journals), this.redoing);
    this.journals = [];
  }

  // The keys of a cancelled extended command join the move before: the current point
  // becomes the boundary reached now (UNDO.md, "Cancelling").  Its way back grows by what
  // changed since; the oldest point has none (null) and keeps none.
  amend(keyIndex) {
    const p = this.history.current;
    const back = this.advanceImage(p.back ?? new Map());
    Object.assign(p, this.pointAt(keyIndex, p.back && back, p.journals && p.journals.concat(this.journals)));
    this.journals = [];
  }

  // ^Z (^Y with number_pad:-1) at a command boundary, after a count or not: how many moves
  // it undoes, or 0 when it goes to the game.  "At a command boundary" is undoCount()'s test
  // that everything typed since the current point is a count: any other key started a command.
  undoKeyCount(bytes) {
    const { gc, iflags } = this.engine;
    // with the `undo` option (iflags.undo) off, ^Z goes to the game
    if (!this.history.current || !iflags.undo || bytes.length !== 1 || bytes[0] !== undoKey(gc.Cmd.swap_yz)) return 0;
    return undoCount(this.history.typedSinceBoundary(), gc.Cmd.num_pad);
  }

  /** Undo up to n moves (0: back to the current point, dropping what was typed since). */
  undo(n) {
    return this.restore(this.history.undo(n));
  }

  /** Redo up to n undone moves (they never import modules: that happens before the first move). */
  redo(n) {
    const back = this.undo(0);
    const ends = this.history.redo(n);
    if (!ends.length) return back;
    // the redone moves end where they ended (a move that cancelled a # prompt passed a
    // command boundary before its end); newFrom Infinity: no frame or RNG call is reported
    this.redoing = new Set(ends);
    this.run(Infinity);
    this.redoing = null;
    this.rngFrom = this.history.current.rngEnd;
    return pointObservation(this.history.current);
  }

  // Put the game back at the current point, `undone` (newest first) having just left the
  // history: the file changes and the heap pages since it are written back.
  restore(undone) {
    const m = this.machine;
    const vfs = this.vfs;
    const target = this.history.current;
    vfs.rollback(); // the changes since the last boundary, then each boundary's, newest first
    for (const journals of [this.journals, ...undone.map((p) => p.journals)]) {
      for (let k = journals.length - 1; k >= 0; k--) {
        vfs.journal = journals[k];
        vfs.rollback();
      }
    }
    this.journals = [];
    for (const p of undone) this.image.rewind(p.back);
    const heap = m.clib.HEAPU8;
    const top = m.clib.sbrk(0) >>> 0;
    heap.set(this.image.bytes.subarray(0, target.top));
    if (top > target.top) heap.fill(0, target.top, top);
    rt_state_restore(target.rt); // the literals and statics the runtime made since go
    m.signals.clear();
    for (const [k, v] of target.signals) m.signals.set(k, v);
    this.extensionHost.restore(target.ext);
    this.live.take(m, this.extra); // all of it: live, heap and image are the same bytes again
    this.unsaved.clear();
    this.loops.clear();
    this.liveWhere = 2;
    this.liveLimits = target.limits;
    this.wantTop = 0;
    this.waitingAt = target.keyIndex;
    this.rngFrom = target.rngEnd;
    this.parked = true;
    return pointObservation(target);
  }

  // The move just played was #undo, #redo or a cancelled extended-command prompt.
  answer({ kind, count }) {
    if (kind === "undo") return this.undo(count);
    if (kind === "redo") return this.redo(count);
    if (this.history.tail.length) return this.undo(0); // moves wait: back to before the '#'
    this.amend(this.waitingAt);
    return this.observe();
  }
}
