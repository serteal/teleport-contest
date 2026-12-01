// phase2/page-image.js - the heap as it was at the newest history point, kept as one image,
// and the page deltas that take it back to older points: a history point's `back`
// (phase2/session.js advanceImage(), restore()).  loop-resume.js uses pageComparer() too.
//
// Moving the image forward to a newer heap image compares the two, 4 KiB page by page, over
// the address ranges that can differ (the caller names them: statics, the C library's data,
// the live C stack, malloc's heap) and returns the changed pages with their old contents:
// undoing that move is writing those pages back.  Comparing is a scan of about 1.6 MB per
// move; only the 20 to 40 pages a move changes are copied and kept.

export const PAGE = 4096;

// Node's Buffer compares natively (memcmp), twice as fast as the loop (in browsers)
const NativeBuffer = globalThis.Buffer;

// (at) => do the pages of byte arrays a and b at byte offset `at` differ?
export function pageComparer(a, b) {
  if (NativeBuffer) {
    const x = NativeBuffer.from(a.buffer, a.byteOffset, a.length);
    const y = NativeBuffer.from(b.buffer, b.byteOffset, b.length);
    return (at) => x.compare(y, at, at + PAGE, at, at + PAGE) !== 0;
  }
  const x = new Int32Array(a.buffer, a.byteOffset, a.length >> 2);
  const y = new Int32Array(b.buffer, b.byteOffset, b.length >> 2);
  return (at) => {
    for (let i = at >> 2, end = (at + PAGE) >> 2; i < end; i++) if (x[i] !== y[i]) return true;
    return false;
  };
}

export class PageImage {
  constructor(spare) { // spare: a byte array to reuse
    this.bytes = null;
    this.spare = spare;
  }

  /**
   * Make the image equal to `now` (bytes of a heap image, zero past its top) over `ranges`
   * ([from, to) byte offsets).  Returns the pages that changed, page number -> old contents,
   * added to `back` (pages `back` already holds keep their older contents).  The first call
   * copies all of `now` and returns null.
   */
  advance(now, ranges, back = new Map()) {
    if (!this.bytes) {
      const b = this.spare?.length >= now.length ? this.spare.fill(0) : new Uint8Array(now.length);
      this.bytes = b;
      this.spare = null;
      b.set(now);
      return null;
    }
    if (this.bytes.length < now.length) {
      const bigger = new Uint8Array(now.length);
      bigger.set(this.bytes);
      this.bytes = bigger;
    }
    const differs = pageComparer(this.bytes, now);
    for (const [from, to] of ranges) {
      for (let page = Math.floor(from / PAGE); page * PAGE < to; page++) {
        const at = page * PAGE;
        if (!differs(at)) continue;
        if (!back.has(page)) back.set(page, this.bytes.slice(at, at + PAGE));
        this.bytes.set(now.subarray(at, at + PAGE), at);
      }
    }
    return back;
  }

  /** Write back the old pages of one delta returned by advance(). */
  rewind(back) {
    for (const [page, old] of back) this.bytes.set(old, page * PAGE);
  }
}
