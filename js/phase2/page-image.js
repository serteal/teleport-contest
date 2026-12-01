// phase2/page-image.js - the heap as it was at the newest history point, kept as one image,
// and the page deltas that take it back to older points: a history point's `back`
// (phase2/session.js advanceImage(), restore()).
//
// Moving the image forward to a newer heap image visits the 4 KiB pages the caller names
// (those the live snapshot's take() copied since: host/snapshot.js) and returns the ones that
// changed with their old contents: undoing that move is writing those pages back.  A move
// changes 20 to 40 pages; only those are copied and kept.

import { PAGE, pageComparer } from "../host/snapshot.js";

export class PageImage {
  constructor(spare) { // spare: a byte array to reuse
    this.bytes = null;
    this.spare = spare;
  }

  /**
   * Make the image equal to `now` (bytes of a heap image, zero past its top) at `pages`
   * (page numbers; elsewhere they are equal already).  Returns the pages that changed, page
   * number -> old contents, added to `back` (pages `back` already holds keep their older
   * contents).  The first call copies all of `now` and returns null.
   */
  advance(now, pages, back = new Map()) {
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
    for (const page of pages) {
      const at = page * PAGE;
      if (!differs(at)) continue;
      if (!back.has(page)) back.set(page, this.bytes.slice(at, at + PAGE));
      this.bytes.set(now.subarray(at, at + PAGE), at);
    }
    return back;
  }

  /** Write back the old pages of one delta returned by advance(). */
  rewind(back) {
    for (const [page, old] of back) this.bytes.set(old, page * PAGE);
  }
}
