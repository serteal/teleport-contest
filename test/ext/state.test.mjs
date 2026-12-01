// api.state: deep JSON clones, what a save cannot hold, snapshots (js/ext/loader.js).
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { ModuleStates } from "../../js/ext/loader.js";

test("get returns a fresh clone of what set stored", () => {
  const s = new ModuleStates();
  const v = { a: [1, NaN, undefined], b: { c: "x" }, d: undefined };
  s.set("m", "k", v);
  const got = s.get("m", "k");
  assert.deepEqual(got, { a: [1, null, null], b: { c: "x" } });
  got.b.c = "changed";
  assert.equal(s.get("m", "k").b.c, "x");
  s.set("m", "u", undefined);
  assert.equal(s.get("m", "u"), null);
  assert.equal(s.get("m", "absent"), undefined);
});

test("values a save cannot hold are refused, storing nothing", () => {
  const s = new ModuleStates();
  const cycle = {};
  cycle.self = cycle;
  assert.throws(() => s.set("m", "k", cycle), TypeError);
  assert.throws(() => s.set("m", "k", 1n), TypeError);
  assert.throws(() => s.set("m", "k", () => 1), SyntaxError);
  assert.throws(() => s.set("m", "k", JSON.parse('{"__proto__": 1}')), TypeError);
  assert.throws(() => s.set("m", "k", { constructor: { prototype: 1 } }), TypeError);
  let deep = 0;
  for (let i = 0; i < 300; i++) deep = [deep];
  assert.throws(() => s.set("m", "k", deep), TypeError);
  assert.equal(s.get("m", "k"), undefined);
});

test("save/restore roll a map back; export/import replace it whole", () => {
  const s = new ModuleStates();
  s.set("m", "box_slot", 1);
  const saved = s.save();
  s.set("m", "box_slot", 2);
  s.set("m", "new", true);
  s.restore(saved);
  assert.deepEqual(s.exportEntry("m"), { box_slot: 1 });
  s.importEntry("m", { other: null });
  assert.deepEqual(s.exportEntry("m"), { other: null });
});
