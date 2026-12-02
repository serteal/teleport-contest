// phase2/loop-resume.js - resume points: a move that reads many keys in one loop (getpos()'s
// cursor, a line of text typed, a menu's picks) does not run its earlier iterations again for
// each key.
//
// Each key runs the move again from the live snapshot (phase2/session.js).  A loop with a
// resume point calls nhjs_loop_top(id, v) at the top of every iteration (port patches):
//   1 getpos()                  getpos.c    the cursor
//   2 wiz_telekinesis()         wizcmds.c   monster after monster
//   3 wiz_smell()               wizcmds.c   monster after monster
//   4 hooked_tty_getlin()       getline.c   getlin() and the # prompt, key after key
//   5 process_menu_window()     wintty.c    a menu, key after key
//   6 xwaitforspace()           getline.c   a --More-- turning down keys
// Its host callback is the session's `resume` hook, reached() here.  v is an int array on the
// C stack, zero when the loop starts: v[0] counts the iterations (the host does) and v[1..]
// receive, just before the call, the function's locals that one iteration hands the next;
// when the call returns 1 they are read back (a long goes through a long array of its own,
// a pointer as an offset or as what it is made from).  Everything else the loop and the
// functions below it on the call stack keep across a loop top is in the heap (the C stack's
// arrays included) or does not change while the loop runs (those functions, C or JS, are
// suspended in the call).
//
//   1. record: each run notes the loop tops it passes, in order: the loop, its C stack
//      pointer, the iteration, the key read position, and (but for a first iteration) the
//      heap pages that differ from the live snapshot, with what lives outside the heap;
//   2. match: the game being deterministic, a run with one more key passes the same tops;
//   3. jump: at the first top of a loop that, in the runs before, went on to later tops
//      reached before key newFrom was read, the heap is set to the latest of them (jump()) and
//      the loop goes on from there; the iterations skipped read only keys whose
//      observations were reported before.
// What is not in the heap goes along: the runtime's literals and statics made in between
// are made again (rt_state_redo), the extension host's state is set back (all its
// save() holds, as at a command boundary: api.state, a pending transfer, reflection
// overlays, map descriptions; and the World fields of one command), the session's cursor and
// command state too.  Module code keeps no state of its own; a listener that asks (api.yn, a
// menu) waits in the call as a C caller does.  The file system and the signal table must not
// have changed in between (state(): the file system's count of changes and the signals'
// settings are compared).
//
// The tops of a loop entered anew (iteration 0) or left belong to another instance of it;
// a jump only goes along one instance.  The tops are dropped at every new command boundary
// and with any undo or redo; a redo's run, which ends at a boundary, records none.

import { rt_state_redo, rt_state_since } from "../rt/heap.js";
import { PAGE, pageComparer } from "../host/snapshot.js";

/** on false: every key runs its whole move again; strict: a run that does not pass the tops of the run before throws. */
export const loopResume = { on: true, strict: false };

export class LoopResume {
  constructor(session) {
    this.s = session;
    this.clear();
  }

  /** Forget the tops (the live snapshot changed). */
  clear() {
    this.tops = [];
    this.held = new Set(); // the tops that keep their heap pages
    this.at = 0;
  }

  /** A run from the live snapshot starts: it passes the tops from the first one. */
  rerun() {
    this.at = 0;
  }

  /** The top of loop `id`, its array at heap address `vars`, `key` the key read position: 1 when the game went on to a later top of the loop. */
  reached(id, vars, key) {
    const s = this.s;
    const { clib } = s.machine;
    const iter = clib.HEAP32[vars >> 2]++;
    // none in an import's boot game, nor in a redo's run (it ends at a boundary, which drops them)
    if (!loopResume.on || s.importer || s.redoing) return 0;
    const top = { id, iter, sp: clib.stackSave(), key, state: this.state() };
    const tops = this.tops;
    if (this.at < tops.length) {
      const t = tops[this.at];
      if (t.id === id && t.iter === iter && t.sp === top.sp && t.key === top.key && sameState(t.state, top.state)) {
        const to = this.latest(t);
        this.at = (to ?? t).index + 1;
        if (!to) return 0;
        this.jump(to);
        return 1;
      }
      if (loopResume.strict) throw new Error(`loop-resume: top ${this.at} differs`);
      for (const h of this.held) if (h.index >= this.at) this.release(h);
      tops.length = this.at;
    }
    this.add(top);
    this.at++;
    return 0;
  }

  // what outside the heap must not change from one top to the other
  state() {
    const { machine, vfs } = this.s;
    return { changes: vfs.changes, cwd: vfs.cwdPath, umask: vfs.umask, signals: [...machine.signals] };
  }

  // the latest top of t's loop instance with t's state, taken when the keys read were typed before
  latest(t) {
    let to = null;
    for (const h of this.held) {
      if (h.instance === t.instance && h.index > t.index && h.key <= this.s.newFrom && sameState(h.state, t.state)) {
        if (!to || h.index > to.index) to = h;
      }
    }
    return to;
  }

  add(top) {
    const tops = this.tops;
    top.index = tops.length;
    top.instance = top.index;
    if (top.iter) {
      for (let k = tops.length - 1; k >= 0; k--) {
        const t = tops[k];
        if (t.id !== top.id || t.sp !== top.sp) continue;
        if (t.iter === top.iter - 1) top.instance = t.instance;
        break;
      }
    }
    tops.push(top);
    // a held top is no jump target any more once this one supersedes it in its instance (in
    // the same state; latest() wants a top in the state it jumps from), or once its loop has
    // been left: this top is of another instance at the same C stack depth or an outer one
    // (h.sp <= top.sp: the stack grows down).  E.g. a menu loop (sp 1000) calling getpos()
    // (sp 900): tops A0 A1 (menu), G0 G1 G2 (getpos).  G2 drops G1 (superseded) and keeps A1
    // (sp 1000: an outer loop); once getpos() has returned, the menu's A2 drops A1 (superseded)
    // and G2 (sp 900: left).
    for (const h of this.held) {
      if (h.instance === top.instance ? sameState(h.state, top.state) : h.sp <= top.sp) this.release(h);
    }
    if (!top.iter) return;
    const s = this.s;
    const ext = s.extensionHost;
    top.rt = rt_state_since(s.live.rt);
    top.pages = heapPages(s.machine.clib, s.live, top.rt.next);
    top.ext = ext.save();
    top.world = { door: ext.world.door, handled: ext.world.handled, building: ext.world.building };
    top.fields = { cursor: s.cursor, request: s.request, awaitingCommand: s.awaitingCommand, commandAt: s.commandAt };
    this.held.add(top);
  }

  // a top that is no jump target any more lets go of its copy of the game (its pages: a
  // --More-- or menu turning down thousands of keys keeps one top per key)
  release(h) {
    this.held.delete(h);
    h.pages = h.rt = h.ext = h.world = h.fields = null;
  }

  // The game as it was at top `to`: the live snapshot's heap with to's pages.
  jump(to) {
    const s = this.s;
    const { clib } = s.machine;
    const heap = clib.HEAPU8;
    const live = s.live;
    const now = clib.sbrk(0) >>> 0;
    rt_state_redo(live.rt, to.rt);
    heap.set(live.bytes.subarray(0, live.top));
    if (now > live.top) heap.fill(0, live.top, now);
    for (const [page, bytes] of to.pages) heap.set(bytes, page * PAGE);
    s.extensionHost.restore(to.ext);
    Object.assign(s.extensionHost.world, to.world);
    Object.assign(s, to.fields);
  }
}

function sameState(a, b) {
  if (a.changes !== b.changes || a.cwd !== b.cwd || a.umask !== b.umask || a.signals.length !== b.signals.length) return false;
  return a.signals.every(([k, v], i) => b.signals[i][0] === k && sameValue(b.signals[i][1], v));
}

// a signal's handler, or its sigaction bytes (host/libc.js: a copy made by each run that sets it)
const sameValue = (v, w) => v === w || (v instanceof Uint8Array && w instanceof Uint8Array && v.length === w.length && v.every((x, i) => x === w[i]));

// The heap pages (page number -> copy) that differ from the live snapshot `live`: of the
// runtime's arena in use (up to `arena`), the C library's data, the C stack in use and malloc's heap.
function heapPages(clib, live, arena) {
  const heap = clib.HEAPU8;
  const differs = pageComparer(heap, live.bytes);
  const pages = new Map();
  const last = Math.floor(live.bytes.length / PAGE); // pages past the image's array differ
  const { globalBase, stackEnd } = clib.layout;
  for (const [from, to] of [[0, arena], [globalBase, stackEnd], [clib.stackSave(), clib.sbrk(0) >>> 0]]) {
    for (let page = Math.floor(from / PAGE); page * PAGE < to; page++) {
      if (page < last && !differs(page * PAGE)) continue;
      pages.set(page, heap.slice(page * PAGE, page * PAGE + PAGE));
    }
  }
  return pages;
}
