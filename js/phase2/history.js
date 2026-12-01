// phase2/history.js - the moves of a game: the keys typed, the command boundaries between
// them (history points), and the undone moves waiting to be redone (phase2/UNDO.md).  Only
// phase2/session.js uses it; nothing here touches the game.
//
// keys[] holds every input byte of the current line of play; a point's keyIndex is the
// position of the first key read at its command boundary, so move k is
// keys[points[k-1].keyIndex .. points[k].keyIndex).  What a point holds besides keyIndex
// is up to the session (phase2/session.js); `back` and `journals` there take the game from
// that point to the one before it, so the oldest kept point needs neither.
//
// Undone moves wait in `tail`, next to redo first, as their keys and whether their first
// key raised the undo conduct (a move that discarded a tail of its own).  Such keys are
// in `conductKeys`: replaying the move raises the conduct again.

export class History {
  constructor(limit) {
    this.limit = limit;
    this.keys = [];
    this.points = [];
    this.tail = [];
    this.conductKeys = new Set();
  }

  get current() {
    return this.points.at(-1) ?? null;
  }

  /** The keys typed since the current point (there is one). */
  typedSinceBoundary() {
    return this.keys.slice(this.current.keyIndex);
  }

  /** One more key's bytes.  The first key of a move while moves wait to be redone raises the conduct. */
  type(bytes) {
    if (this.tail.length && this.keys.length === this.current.keyIndex) this.conductKeys.add(this.keys.length);
    this.keys.push(...bytes);
  }

  truncate(length) {
    this.keys.length = length;
    for (const k of this.conductKeys) if (k >= length) this.conductKeys.delete(k);
  }

  /** A new point; a new move (not a redone one) discards the moves waiting to be redone. */
  add(point, redoing) {
    if (!redoing) this.tail = [];
    this.points.push(point);
    // the current point and `limit` moves behind it (UNDO.md, "Retention")
    if (this.points.length > this.limit + 1) {
      this.points.shift();
      this.points[0].back = this.points[0].journals = null;
    }
  }

  /** Undo up to n moves: returns the points taken off the history (newest first); the current point is then the one reached. */
  undo(n) {
    // never past the oldest point: the first of a game or an import, or the oldest kept
    const first = this.points.length - Math.min(n, this.points.length - 1);
    for (let k = this.points.length - 1; k >= first; k--) {
      const start = this.points[k - 1].keyIndex;
      this.tail.unshift({ keys: this.keys.slice(start, this.points[k].keyIndex), conduct: this.conductKeys.has(start) });
    }
    const undone = this.points.splice(first).reverse();
    this.truncate(this.current.keyIndex); // the keys typed since go too
    return undone;
  }

  /** Type the keys of up to n waiting moves again; returns where each of them ends. */
  redo(n) {
    return this.tail.splice(0, n).map((m) => {
      if (m.conduct) this.conductKeys.add(this.keys.length);
      this.keys.push(...m.keys);
      return this.keys.length;
    });
  }
}
