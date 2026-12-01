// host/snapshot.js - rewind a game to the last command boundary.
//
// Interactive play (browser, playability check) takes a snapshot at the top of every
// moveloop_core() iteration, the Phase II session (phase2/session.js) where the game is about
// to read a command; a new key restores it and runs again
// with the key appended, so keys typed earlier in an unfinished command are
// consumed again (the game is fully synchronous: no async code, no replay
// from the start).  What a snapshot holds:
//   - the heap below the allocator's break (statics, C library data, the C
//     stack, malloc's heap: every byte of C-visible state, the Lua VM too);
//   - the file system, by its journal (host/vfs.js mark/rollback);
//   - JS-side state: js/rt's (arena, literals, statics) when it exports
//     rt_state_save/rt_state_restore, the capture counters (passed as
//     `extra` by host/game.js) and the signal table of host/libc.js.
// A caller that knows which address ranges can hold state (phase2/session.js heapRanges())
// passes them: take() then copies only the 4 KiB pages there that changed, and restore() only
// those ranges; the bytes elsewhere keep what an earlier take() copied.

import * as rtHeap from "../rt/heap.js";

export const PAGE = 4096;

// Node's Buffer compares natively (memcmp), twice as fast as the loop (in browsers)
const NativeBuffer = globalThis.Buffer;

// (at, n = PAGE) => do the n bytes of byte arrays a and b at byte offset `at` differ?
export function pageComparer(a, b) {
  if (NativeBuffer) {
    const x = NativeBuffer.from(a.buffer, a.byteOffset, a.length);
    const y = NativeBuffer.from(b.buffer, b.byteOffset, b.length);
    return (at, n = PAGE) => x.compare(y, at, at + n, at, at + n) !== 0;
  }
  const x = new Int32Array(a.buffer, a.byteOffset, a.length >> 2);
  const y = new Int32Array(b.buffer, b.byteOffset, b.length >> 2);
  return (at, n = PAGE) => {
    for (let i = at >> 2, end = (at + n) >> 2; i < end; i++) if (x[i] !== y[i]) return true;
    return false;
  };
}

export class MachineSnapshot {
  constructor(bytes) { // bytes: a byte array to reuse (a closed Phase II session's)
    this.bytes = bytes?.fill(0) ?? new Uint8Array(0);
    this.top = 0;
    this.taken = false;
  }

  /**
   * extra: { name: {save(), restore(v)} } JS state that belongs to the snapshot.  With
   * `ranges` ([from, to) byte offsets) only their changed pages are copied: returns the
   * numbers of those pages.
   */
  take(machine, extra = {}, ranges = null) {
    const clib = machine.clib;
    const heap = clib.HEAPU8;
    const top = clib.sbrk(0) >>> 0;
    if (this.bytes.length < top) {
      const bigger = new Uint8Array(top + (top >>> 3) + (1 << 20));
      bigger.set(this.bytes);
      this.bytes = bigger;
    }
    const changed = [];
    if (ranges) {
      const differs = pageComparer(heap, this.bytes);
      // zero past the top, as memory is: phase2/session.js compares whole pages of snapshots
      for (const [from, to] of [...ranges, [top, this.top]]) {
        for (let page = Math.floor(from / PAGE); page * PAGE < to; page++) {
          const at = page * PAGE;
          // most pages are unchanged: 16 of them compared at once
          if (!(page & 15) && at + 16 * PAGE <= to && !differs(at, 16 * PAGE)) {
            page += 15;
            continue;
          }
          if (!differs(at)) continue;
          this.bytes.set(heap.subarray(at, at + PAGE), at);
          changed.push(page);
        }
      }
    } else {
      this.bytes.set(heap.subarray(0, top));
      if (this.top > top) this.bytes.fill(0, top, this.top);
    }
    this.top = top;
    machine.vfs.mark();
    this.rt = typeof rtHeap.rt_state_save === "function" ? rtHeap.rt_state_save() : null;
    this.signals = new Map(machine.signals);
    this.extra = extra;
    this.values = Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, v.save()]));
    this.taken = true;
    return changed;
  }

  /** Put the game back; with `ranges`, only the heap's bytes there (and zeros past the top). */
  restore(machine, ranges = [[0, this.top]]) {
    if (!this.taken) throw new Error("snapshot: nothing taken");
    const clib = machine.clib;
    const now = clib.sbrk(0) >>> 0;
    for (const [from, to] of ranges) clib.HEAPU8.set(this.bytes.subarray(from, Math.min(to, this.top)), from);
    if (now > this.top) clib.HEAPU8.fill(0, this.top, now);
    machine.vfs.rollback();
    if (this.rt) rtHeap.rt_state_restore(this.rt);
    machine.signals.clear();
    for (const [k, v] of this.signals) machine.signals.set(k, v);
    for (const [k, v] of Object.entries(this.extra)) v.restore(this.values[k]);
  }
}
