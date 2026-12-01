// phase2/undo-keys.js - the undo key at a command boundary and the count typed before it
// (phase2/UNDO.md, "^Z"), for phase2/session.js undoKeyCount().

/** The undo key: ^Z, or ^Y when number_pad:-1 swaps y and z. */
export function undoKey(swapYZ) {
  return swapYZ ? 0x19 : 0x1a;
}

/**
 * How many moves the undo key undoes when `typed` (the bytes typed since the command
 * boundary) came before it, or 0 when it is no undo and goes to the game.  A count is
 * decimal digits, after `n` when the number pad is on; no count means 1, and an all-zero
 * count, or anything else typed (a Backspace included), is no undo.
 */
export function undoCount(typed, numPad) {
  let text = String.fromCharCode(...typed);
  if (numPad && text !== "") {
    if (text[0] !== "n") return 0;
    text = text.slice(1);
  }
  if (!/^[0-9]*$/.test(text)) return 0;
  return text === "" ? 1 : Number(text);
}
