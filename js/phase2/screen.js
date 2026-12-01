// phase2/screen.js - the screen of an observation, read from the game's shadow terminal.
//
// The tty code keeps the 24x80 terminal image in nomux_buf (win/tty/termcap.c): one
// 4-byte cell per position, { ch, fg, attr, decgfx }.  A screen is kept as a copy of those
// bytes (SCREEN_BYTES) and turned into the judge's closed { ch, color, attr } cells on demand.

import { DEC_TO_UNICODE } from "../host/capture.js";

const ROWS = 24;
const COLS = 80;
export const SCREEN_BYTES = ROWS * COLS * 4;

// fg 7 (and 0, unset) is the terminal's default colour, as the capture writes it (SGR 39)
const DEFAULT_FG = 7;

function cell(ch, fg, attr, decgfx) {
  const c = String.fromCharCode(ch || 32);
  return {
    ch: decgfx ? DEC_TO_UNICODE[c] || c : c,
    color: fg === 0 || fg === DEFAULT_FG ? "default" : fg,
    attr: attr & 7, // 1 inverse, 2 bold, 4 underline
  };
}

// A recording keeps a screen as text in which five or more spaces in a row, drawn alike, are
// one cursor movement (compressAnsiLine() of scripts/record-session.mjs): such spaces are
// recorded as blank cells, whatever their colour or attributes.
const isSpace = (bytes, i) => bytes[i] === 0 || bytes[i] === 32;
const drawnAlike = (bytes, i, j) =>
  (bytes[i + 1] || DEFAULT_FG) === (bytes[j + 1] || DEFAULT_FG) && bytes[i + 2] === bytes[j + 2] && bytes[i + 3] === bytes[j + 3];

/** { cells, cursor } of screen bytes and a capture's cursor { col, row }. */
export function screenOf(bytes, cursor) {
  const cells = [];
  for (let r = 0; r < ROWS; r++) {
    const at = (c) => (r * COLS + c) * 4;
    const row = new Array(COLS);
    for (let c = 0, i = at(0); c < COLS; c++, i += 4) row[c] = cell(bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]);
    for (let c = 0, end = 1; c < COLS; c = end++) {
      while (end < COLS && isSpace(bytes, at(c)) && isSpace(bytes, at(end)) && drawnAlike(bytes, at(c), at(end))) end++;
      if (end - c >= 5) for (let k = c; k < end; k++) row[k] = cell(32, 0, 0, 0);
    }
    cells.push(row);
  }
  return { cells, cursor: { row: cursor.row, col: cursor.col, visible: true } };
}
