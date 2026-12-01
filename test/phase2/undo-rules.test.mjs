// The rules of phase2/UNDO.md, one test each, played through the judge's interface
// (phase2-adapter.mjs) with the keys a player types.
import "../ext/strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, importLivesnap } from "../../phase2-adapter.mjs";

const UNDO = "\x1a";
const ESC = "\x1b";
const rc = (...extra) =>
  [
    "OPTIONS=name:Explorer,role:Valkyrie,race:human,gender:female,align:neutral",
    "OPTIONS=playmode:debug,!tutorial,!autopickup",
    "OPTIONS=suppress_alert:3.4.3",
    "OPTIONS=symset:DECgraphics",
    ...extra,
    "",
  ].join("\n");
// the full options menu, its fifth page, the `undo` line
const TOGGLE_UNDO = ["#optionsfull\n", ">>>>", "g\n"];

// A game: `at(n)` is the observation after the nth step (0: the launch).
async function start(nethackrc = rc(), historyLimit) {
  const { session, observation } = await createSession({ seed: 2026, datetime: "20260115120000", tzOffset: 0, nethackrc, historyLimit });
  const observations = [observation];
  return {
    session,
    observations,
    at: (n) => observations[n],
    last: () => observations.at(-1),
    // types strings key by key (a string of several characters is several keys)
    async type(...keys) {
      for (const key of keys.join("")) observations.push(await session.step(key));
      return observations.at(-1);
    },
  };
}

const shown = (o) => ({ phase: o.phase, turn: o.turn, screen: o.screen });
const text = (o) => o.screen.cells.map((row) => row.map((c) => c.ch).join("").trimEnd()).join("\n");
const topLine = (o) => text(o).split("\n")[0];

// Undo and redo show a boundary as it was first shown, and run no gameplay.
function assertShows(o, boundary) {
  assert.deepEqual(shown(o), shown(boundary));
  assert.deepEqual([o.rng, o.animationFrames], [[], []]);
}

test("A B C D E F, undo 5, B C G plays as A B C G, the conduct aside", async () => {
  const moves = { A: "s", B: "2s", C: "tbl", D: "\x163\n", E: "i" + ESC, F: "\x12", G: "k" };
  const branch = await start();
  await branch.type(" ", moves.A);
  const afterA = branch.last();
  await branch.type(moves.B, moves.C, moves.D, moves.E, moves.F);
  assertShows(await branch.type("5", UNDO), afterA);
  const from = branch.observations.length;
  await branch.type(moves.B, moves.C, moves.G, "#conduct\n");

  const straight = await start();
  await straight.type(" ", moves.A);
  const at = straight.observations.length;
  await straight.type(moves.B, moves.C, moves.G, "#conduct\n");

  const played = branch.observations.slice(from);
  const reference = straight.observations.slice(at);
  assert.deepEqual(played.slice(0, -1), reference.slice(0, -1));
  // #conduct: the same list, with the undo line last
  const lines = (o) => text(o).split("\n").map((line) => line.trim()).filter(Boolean);
  const undoLine = "You have used undo once.";
  assert.ok(lines(played.at(-1)).includes(undoLine));
  assert.deepEqual(lines(played.at(-1)).filter((line) => line !== undoLine), lines(reference.at(-1)));
});

test("every command that returns to the prompt is a move", async () => {
  // an inventory, a redraw, message history, ^A with nothing to repeat, an unknown key, an
  // unknown extended command, a prompt cancelled with "Never mind.", an options change
  for (const move of ["i" + ESC, "\x12", "\x10", "\x01", "\x1d", "#foo\n", "t" + ESC, ["O", "c", ESC]]) {
    const game = await start();
    const before = await game.type(" ");
    const after = await game.type(...[move].flat());
    assert.equal(after.phase, "command", JSON.stringify(move));
    assertShows(await game.type(UNDO), before);
    assertShows(await game.type("#redo\n"), after);
  }
});

test("exactly historyLimit moves are kept; asking for more goes as far as possible", async () => {
  const game = await start(rc(), 3);
  await game.type(" ", "sssss");
  assertShows(await game.type("9", UNDO), game.at(3));
  assertShows(await game.type(UNDO), game.at(3));
  assertShows(await game.type("#redo 99\n"), game.at(6));
  assertShows(await game.type("#undo 99\n"), game.at(3));
});

test("^Z takes a decimal count, leading zeros allowed; the count's display goes too", async () => {
  const game = await start();
  await game.type(" ", "ssssssssss");
  assert.equal(topLine(await game.type("8", "8")), "Count: 88");
  assertShows(await game.type(UNDO), game.at(1));
  assertShows(await game.type("#redo 10\n"), game.at(11));
  assertShows(await game.type("0", "0", "7", UNDO), game.at(4));
});

test("an all-zero or edited count and a prefix send ^Z to the game", async () => {
  const game = await start();
  await game.type(" ", "s");
  assert.equal(topLine(await game.type("0", UNDO)), "Suspend command not available.");
  await game.type("s");
  await game.type("5", "\b", UNDO);
  assert.equal(topLine(await game.type("F", UNDO)), "The 'F' prefix should be followed by a movement command.");
  // each of them was a move: four undos are back after the first search
  assertShows(await game.type("4", UNDO), game.at(2));
});

test("number_pad: the count follows n, a bare n^Z undoes one, n0^Z goes to the game", async () => {
  const game = await start(rc("OPTIONS=number_pad:1"));
  await game.type(" ", "s", "s", "s");
  assertShows(await game.type("n", "2", UNDO), game.at(2));
  assertShows(await game.type("n", UNDO), game.at(1));
  assert.equal(topLine(await game.type("n", "0", UNDO)), "Suspend command not available.");
});

test("number_pad:-1 undoes with ^Y; ^Z keeps its rush meaning", async () => {
  const game = await start(rc("OPTIONS=number_pad:-1"));
  await game.type(" ", "s", "s");
  assertShows(await game.type("\x19"), game.at(2));
  const rush = await game.type(UNDO);
  assert.equal(rush.phase, "command");
  assert.notDeepEqual(shown(rush), shown(game.at(1))); // not a second undo
});

test("before the first command prompt, ^Z is a key of the startup prompts", async () => {
  const nethackrc = rc().replace("role:Valkyrie,race:human,gender:female,align:neutral", "role:Valkyrie");
  const plain = await start(nethackrc);
  assert.equal(plain.last().phase, "prompt");
  await plain.type("y");
  const game = await start(nethackrc);
  assert.equal((await game.type(UNDO)).phase, "prompt");
  await game.type("y");
  assert.deepEqual(shown(game.last()), shown(plain.last()));
});

test("#undo and #redo are never autocompleted", async () => {
  const game = await start();
  await game.type(" ");
  assert.equal(topLine(await game.type("#", "u")), "# untrap");
  assert.equal(topLine(await game.type(ESC, ESC, "#", "r")), "# r");
});

test("#undo N, #redo N: bare means 1, spaces collapse, a count before # is ignored", async () => {
  const game = await start();
  await game.type(" ", "sssss");
  assertShows(await game.type("#undo\n"), game.at(5));
  assertShows(await game.type("#undo  2\n"), game.at(3));
  assertShows(await game.type("#redo\n"), game.at(4));
  assertShows(await game.type("3#undo\n"), game.at(3));
  assertShows(await game.type("#redo 3\n"), game.at(6));
});

test("#undo N, #redo N: the command name in any case takes the count", async () => {
  const game = await start();
  await game.type(" ", "sssss");
  assertShows(await game.type("#Undo 2\n"), game.at(4));
  assertShows(await game.type("#UNDO 2\n"), game.at(2));
  assertShows(await game.type("#REDO 3\n"), game.at(5));
  assertShows(await game.type("#rEdO\n"), game.at(6));
});

test("#undo 0 and #undo x are unknown commands, and moves", async () => {
  const game = await start();
  await game.type(" ", "ss");
  const before = game.last();
  assert.equal(topLine(await game.type("#undo 0\n")), "#undo 0: unknown extended command.");
  assertShows(await game.type(UNDO), before);
  assert.equal(topLine(await game.type("#undo x\n")), "#undo x: unknown extended command.");
  assertShows(await game.type(UNDO), before);
});

test("with nothing to undo or redo, the screen is as it was before the #", async () => {
  const game = await start();
  const first = await game.type(" ");
  assertShows(await game.type("#undo\n"), first);
  assertShows(await game.type("#redo\n"), first);
  assertShows(await game.type(UNDO), first);
});

test("undo shows the boundary reached exactly as first shown, top line included", async () => {
  const game = await start();
  const first = await game.type(" ");
  assert.match(topLine(first), /^Velkommen/);
  await game.type("ss");
  assertShows(await game.type("2", UNDO), first);
});

test("redo replays; undo, redo and a cancelled # prompt keep the waiting moves; a new move discards them", async () => {
  const game = await start();
  await game.type(" ", "s", "2s", "tbl");
  const after = game.observations.slice();
  await game.type("3", UNDO);
  assertShows(await game.type("#redo\n"), after[2]);
  await game.type(UNDO, "#", ESC, "#\n");
  assertShows(await game.type("#redo 5\n"), after.at(-1));
  await game.type("2", UNDO);
  const moved = await game.type("s");
  assertShows(await game.type("#redo\n"), moved);
});

test("the undo conduct: once per resumed play, undone with its move, kept by redo", async () => {
  const game = await start();
  // #conduct and the list dismissed: one move
  const conduct = async () => {
    const list = await game.type("#conduct\n");
    await game.type(ESC);
    return text(list).match(/You have used undo (\w+)\./)?.[1] ?? null;
  };
  assert.equal(await conduct(), null);
  await game.type(" ", "s", UNDO, "s");
  assert.equal(await conduct(), "once");
  // undoing the search that raised it lowers it again: resuming raises it to once, not twice
  await game.type("2", UNDO);
  assert.equal(await conduct(), "once");
  // that #conduct raised it; undone and redone, it keeps its mark without raising it again
  await game.type(UNDO, "#redo\n", "s", UNDO, "s");
  assert.equal(await conduct(), "twice");
});

test("the end-of-game disclosure says it in the past tense", async () => {
  const game = await start();
  await game.type(" ", "s", UNDO, "s");
  const list = await game.type("#quit\n", "y", "n", "n", "n", "y");
  assert.match(text(list), /You used undo once\./);
});

test("Esc erases text at the # prompt first; Esc or Enter on an empty line is no move", async () => {
  for (const cancel of [["#", "ab", ESC, ESC], ["#", "\n"], ["#", "?", ESC, ESC]]) {
    const game = await start();
    await game.type(" ", "s");
    const afterS = game.last();
    await game.type("s");
    if (cancel[2] === ESC) assert.equal(topLine(await game.type(...cancel.slice(0, 3))), "#");
    const cancelled = await game.type(...cancel.slice(cancel[2] === ESC ? 3 : 0));
    assert.equal(cancelled.phase, "command");
    // the keys joined the second search: undo goes back before it, redo ends on the cancel
    assertShows(await game.type(UNDO), afterS);
    assertShows(await game.type("#redo\n"), cancelled);
  }
});

test("cancelling while moves wait restores the screen before the #; the first boundary takes the cancel", async () => {
  const game = await start();
  const first = await game.type(" ");
  const cancelled = await game.type("#", ESC);
  assert.notDeepEqual(cancelled.screen, first.screen); // the welcome message is erased
  await game.type("s", "s", UNDO);
  const waiting = game.last();
  assertShows(await game.type("#", ESC), waiting);
  assertShows(await game.type("#redo\n"), game.at(5));
  assertShows(await game.type("9", UNDO), cancelled);
});

test("extmenu: the menu lists neither #undo nor #redo, and cancelling it is no move", async () => {
  const game = await start(rc("OPTIONS=extmenu"));
  await game.type(" ", "s");
  const afterS = game.last();
  await game.type("s");
  let page = await game.type("#");
  const pages = [text(page)];
  for (let next = await game.type(">"); text(next) !== pages.at(-1); next = await game.type(">")) pages.push(text(next));
  assert.ok(pages.length > 1);
  assert.doesNotMatch(pages.join("\n"), /\b(undo|redo)\b/);
  page = await game.type(ESC);
  assert.equal(page.phase, "command");
  assertShows(await game.type(UNDO), afterS);
});

test("once the game has ended, undo and redo are no longer available", async () => {
  const game = await start();
  await game.type(" ", "s", "#quit\n", "y", "n", "q");
  const end = game.last();
  assert.equal(end.phase, "terminal");
  const after = await game.type(UNDO);
  assert.deepEqual(shown(after), shown(end));
});

test("!undo: ^Z suspends (not repeated), bare #undo and #redo do nothing, counted ones are unknown", async () => {
  const game = await start(rc("OPTIONS=!undo"));
  await game.type(" ", "s", "s");
  assert.equal(topLine(await game.type(UNDO)), "Suspend command not available.");
  assert.equal(topLine(await game.type(UNDO)), "");
  const before = game.last();
  assertShows(await game.type("#undo\n"), before);
  assertShows(await game.type("#redo\n"), before);
  assert.equal(topLine(await game.type("#undo 2\n")), "#undo 2: unknown extended command.");
});

test("the undo option: toggling it is a move, and history is kept while it is off", async () => {
  const game = await start();
  await game.type(" ", "s", "s");
  const afterSearches = game.last();
  assert.equal(topLine(await game.type(...TOGGLE_UNDO)), "'undo' option toggled off.");
  assert.equal(topLine(await game.type(UNDO)), "Suspend command not available.");
  await game.type("s");
  assert.equal(topLine(await game.type(...TOGGLE_UNDO)), "'undo' option toggled on.");
  // the first ^Z takes back turning it on: undo is off again, and ^Z suspends (a move; the
  // message is not repeated)
  const undone = await game.type(UNDO);
  assert.deepEqual((await game.type(UNDO)).screen, undone.screen);
  await game.type(...TOGGLE_UNDO);
  // the toggle off, the ^Z suspend, the search, the second ^Z suspend, the toggle on
  assertShows(await game.type("5", UNDO), afterSearches);
});

test("an imported game's history starts at its load point; a new move there discards the waiting ones", async () => {
  const played = await start();
  await played.type(" ", "ss");
  const record = await played.session.exportLivesnap();
  await played.session.close();
  const { session, observation } = await importLivesnap(record);
  const game = {
    observations: [observation],
    async type(...keys) {
      for (const key of keys.join("")) this.observations.push(await session.step(key));
      return this.observations.at(-1);
    },
  };
  // nothing to undo right after the import: the load point as it was shown
  assertShows(await game.type(UNDO), observation);
  assertShows(await game.type("#undo\n"), observation);
  const one = await game.type("s");
  const two = await game.type("s");
  // never past the load point
  assertShows(await game.type("5", UNDO), observation);
  assertShows(await game.type("#redo\n"), one);
  assertShows(await game.type(UNDO), observation);
  // a branch: the waiting moves are gone, redo does nothing
  const branched = await game.type("i", ESC);
  assert.notDeepEqual(shown(branched), shown(two));
  assertShows(await game.type("#redo\n"), branched);
  assertShows(await game.type(UNDO), observation);
  assertShows(await game.type("#redo\n"), branched);
  await session.close();
});
