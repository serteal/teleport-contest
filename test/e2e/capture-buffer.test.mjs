// The capture of win/tty/termcap.c (nomux_capture_screen): every 24x80 screen is captured
// whole, however many colour changes it has, and the cursor is the window's.
import { test } from "node:test";
import assert from "node:assert/strict";

await import("../../js/jsmain.js"); // sets the game's entry module
const { loadMachine } = await import("../../js/host/game.js");
const m = await loadMachine(); // loads the game's modules on the machine's heap
const T = await import("../../js/win/tty/termcap.js");

// One fresh process: pristine statics, captures collected.
function freshGame() {
  m.newGame({ datetime: "" });
  const got = [];
  m.current = {
    key: () => -1,
    capture: (anim, seq, animId, cx, cy, screen) => got.push({ anim, seq, animId, cursor: [cx, cy], screen }),
    boundary: () => {},
    installData: () => {},
  };
  T.nomux_clear_screen();
  return got;
}

// `coloured` cells of alternating red/green from the top left: a coloured cell serializes
// to 6 bytes.
function paint(coloured) {
  T.nomux_clear_screen();
  for (let k = 0; k < coloured; k++) {
    const cell = T.nomux_buf[Math.floor(k / 80)][k % 80];
    cell.ch = 0x41 + (k % 26);
    cell.fg = k % 2 ? 1 : 2;
  }
}

// The text a capture of the current shadow buffer should be: each row's cells, a colour
// sequence before every cell (the colour alternates), the colour reset at the end of the row.
function expected(coloured) {
  const rows = [];
  for (let r = 0; r < 24; r++) {
    let row = "";
    for (let c = 0; c < 80 && r * 80 + c < coloured; c++) {
      const k = r * 80 + c;
      row += `\x1b[3${k % 2 ? 1 : 2}m` + String.fromCharCode(0x41 + (k % 26));
    }
    rows.push(row + (row ? "\x1b[39m" : ""));
  }
  return rows.join("\n");
}

for (const coloured of [100, 1100, 24 * 80]) {
  test(`a screen of ${coloured} coloured cells is captured whole`, () => {
    const got = freshGame();
    paint(coloured);
    T.nomux_capture_write_input_boundary();
    T.nomux_capture_write_input_boundary();
    assert.equal(got.length, 2);
    for (const g of got) {
      assert.deepEqual(g.cursor, [0, 0]);
      assert.equal(g.screen, expected(coloured));
    }
  });
}
