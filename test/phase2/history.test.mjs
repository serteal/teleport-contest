// Undo and redo (phase2/UNDO.md) on the session (js/phase2/session.js): undo to a point
// leaves the game's memory and files exactly as if the undone moves had never been played,
// ^Z and its counts, the retained window, redo and the moves that discard it, the undo
// conduct.  test/phase2/undo-rules.test.mjs plays the rules through the adapter.
import "../ext/strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { openSession } from "../../js/phase2/session.js";
import { arena_range, arena_used } from "../../js/rt/heap.js";
import { isFile } from "../../js/host/vfs.js";
import { InMemoryStorage } from "../../js/storage.js";

const UNDO = "\x1a";
const rc = (extra = "") =>
  [
    "OPTIONS=name:Explorer,role:Valkyrie,race:human,gender:female,align:neutral",
    "OPTIONS=playmode:debug,!tutorial,!autopickup",
    "OPTIONS=suppress_alert:3.4.3",
    "OPTIONS=symset:DECgraphics",
    extra,
  ].join("\n");
const config = (extra, historyLimit = 100) => ({ seed: 2026, datetime: "20260115120000", tzOffset: 0, nethackrc: rc(extra), historyLimit });

// moves of one or more keys; " " dismisses the opening message (history starts after it)
const A = ["s"], B = ["2", "s"], C = ["t", "b", "l"], D = ["\x16", "3", "\n"], E = ["i", "\x1b"], F = ["\x12"], G = ["k"];

async function start(extra, limit) {
  const { session, observation } = await openSession(config(extra, limit), new InMemoryStorage());
  return { session, observations: [observation] };
}

function type(game, ...moves) {
  for (const key of moves.flat()) game.observations.push(game.session.step(key));
  return game.observations.at(-1);
}

// The game's memory (statics, the C library's data, malloc's heap) and files, with the undo
// conduct read out of it.
function gameState({ session }) {
  const { clib } = session.machine;
  const heap = clib.HEAPU8;
  const layout = clib.layout;
  const conduct = session.engine.u.uconduct.reserved1;
  session.engine.u.uconduct.reserved1 = 0;
  const memory = [
    heap.slice(0, arena_range()[0] + arena_used()),
    heap.slice(layout.globalBase, layout.stackEnd),
    heap.slice(layout.heapBase, clib.sbrk(0) >>> 0),
  ];
  session.engine.u.uconduct.reserved1 = conduct;
  const files = [];
  for (const [path, node] of session.vfs.walk("/")) {
    if (isFile(node.mode)) files.push([path, node.contents.slice(0, node.usedBytes)]);
  }
  return { conduct, memory, files };
}

const shown = (o) => ({ screen: o.screen, turn: o.turn, phase: o.phase });

test("A B C D E F, undo 5, B C G plays as A B C G", async () => {
  const branch = await start();
  type(branch, [" "], A, B, C, D, E, F);
  const undone = type(branch, ["5", UNDO]);
  assert.deepEqual(shown(undone), shown(branch.observations[2]));
  assert.deepEqual([undone.rng, undone.animationFrames], [[], []]);
  const from = branch.observations.length;
  type(branch, B, C, G);
  const tail = branch.observations.slice(from);
  const branchState = gameState(branch);
  branch.session.close();

  const straight = await start();
  type(straight, [" "], A);
  const at = straight.observations.length;
  type(straight, B, C, G);
  assert.deepEqual(tail, straight.observations.slice(at));
  const straightState = gameState(straight);
  straight.session.close();

  assert.equal(branchState.conduct, 1);
  assert.equal(straightState.conduct, 0);
  assert.deepEqual(branchState.memory, straightState.memory);
  assert.deepEqual(branchState.files, straightState.files);
});

test("^Z counts: digits first; 0 and an edited count go to the game", async () => {
  const game = await start();
  type(game, [" "], A, B, C);
  const after = (n) => game.observations[n];
  assert.deepEqual(shown(type(game, ["2", UNDO])), shown(after(2)));
  assert.equal(type(game, ["0", UNDO]).phase, "command"); // a move of its own: ^Z with no count
  assert.deepEqual(shown(type(game, [UNDO])), shown(after(2)));
  type(game, ["5", "\b", UNDO]); // the count was edited: ^Z goes to the game, a move again
  assert.deepEqual(shown(type(game, ["0", "0", "7", UNDO])), shown(after(1)));
  game.session.close();
});

test("number_pad: the count follows n; number_pad:-1 undoes with ^Y", async () => {
  const pad = await start("OPTIONS=number_pad:1\n");
  type(pad, [" "], ["2"], ["s"], ["4"]);
  assert.deepEqual(shown(type(pad, ["n", "2", UNDO])), shown(pad.observations[2]));
  assert.deepEqual(shown(type(pad, ["n", UNDO])), shown(pad.observations[1]));
  pad.session.close();

  const qwertz = await start("OPTIONS=number_pad:-1\n");
  type(qwertz, [" "], A, A);
  assert.deepEqual(shown(type(qwertz, ["\x19"])), shown(qwertz.observations[2]));
  qwertz.session.close();
});

test("history keeps historyLimit moves", async () => {
  const game = await start("", 3);
  type(game, [" "], A, A, A, A, A);
  assert.deepEqual(shown(type(game, ["9", UNDO])), shown(game.observations[3]));
  assert.deepEqual(shown(type(game, [UNDO])), shown(game.observations[3]));
  game.session.close();
});

test("redo replays undone moves; a new move discards them", async () => {
  const game = await start();
  type(game, [" "], A, D, C);
  const after = game.observations.slice();
  type(game, ["3", UNDO]);
  for (const [n, k] of [[1, 2], [5, 8]]) {
    const o = game.session.redo(n);
    assert.deepEqual([shown(o), o.rng, o.animationFrames], [shown(after[k]), [], []]);
  }
  type(game, ["2", UNDO]);
  const g = type(game, G);
  assert.deepEqual(shown(game.session.redo(1)), shown(g));
  game.session.close();
});

test("the undo conduct: raised by the move after an undo, undone with it, kept by redo", async () => {
  const game = await start();
  const conduct = () => game.session.engine.u.uconduct.reserved1;
  type(game, [" "], A, A);
  type(game, [UNDO]);
  assert.equal(conduct(), 0);
  type(game, G);
  assert.equal(conduct(), 1);
  type(game, [UNDO]);
  assert.equal(conduct(), 0);
  game.session.redo(1);
  assert.equal(conduct(), 1);
  type(game, A, [UNDO], A);
  assert.equal(conduct(), 2);
  game.session.close();
});
