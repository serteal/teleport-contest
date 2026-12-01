// The dispatch rules of api.on (js/ext/loader.js).
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { Hooks } from "../../js/ext/loader.js";

const a = { id: "a" }, b = { id: "b" };

test("admission stops at the first false (cmd_before also at handled)", () => {
  const h = new Hooks();
  const seen = [];
  h.register(a, "cmd_before", (c) => (seen.push(["a", c]), "handled"));
  h.register(b, "cmd_before", (c) => (seen.push(["b", c]), false));
  assert.equal(h.dispatch("cmd_before", "search"), "handled");
  assert.deepEqual(seen, [["a", "search"]]);
});

test("first true stops; false passes on; used_up stops object_used", () => {
  const h = new Hooks();
  const seen = [];
  h.register(a, "monster_lifesave", () => (seen.push("a"), false));
  h.register(b, "monster_lifesave", () => (seen.push("b"), true));
  assert.equal(h.dispatch("monster_lifesave", {}), true);
  assert.deepEqual(seen, ["a", "b"]);
  h.register(a, "object_used", () => "used_up");
  assert.equal(h.dispatch("object_used", { how: "apply" }), "used_up");
  assert.equal(h.dispatch("object_used", { how: "loot" }), undefined); // loot only observes
});

test("each listener gets its own copy; observers all run; a Promise is refused", () => {
  const h = new Hooks();
  const seen = [];
  h.register(a, "end_turn", (e) => { e.timeSpent = "changed"; seen.push("a"); return false; });
  h.register(b, "end_turn", (e) => seen.push(e.timeSpent));
  assert.equal(h.dispatch("end_turn", { timeSpent: true }), undefined);
  assert.deepEqual(seen, ["a", true]);
  h.register(a, "chat", async () => true);
  assert.throws(() => h.dispatch("chat", {}), /Promise/);
  assert.throws(() => h.register(a, "no_such_event", () => 0), /no event/);
});
