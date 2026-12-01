// What refuses a module: an operation outside the interface, a bad definition or content.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../js/jsmain.js";
import { loadMachine } from "../../js/host/game.js";
import { HOOK_EVENTS, SURFACE, checkApiUse, listingsOf } from "../../js/ext/loader.js";

// the operations use the game's modules: they load once the machine is up
await loadMachine();
const { Branch, checkContent } = await import("../../js/ext/content.js");

const listing = (code, json = {}) => listingsOf([{ id: "demo", entry: "index.mjs", files: {
  "module.json": JSON.stringify({ id: "demo", version: 1, name: "Demo", description: "", defaultEnabled: false, entry: "index.mjs", ...json }),
  "index.mjs": code,
} }])[0];

test("the interface has 64 operations and 19 hook events", () => {
  const ops = Object.values(SURFACE).reduce((n, list) => n + list.length, 0);
  assert.equal(ops, 64);
  assert.equal(HOOK_EVENTS.length, 19);
});

test("a module naming an operation the host does not provide is refused", () => {
  checkApiUse(listing("export function install(api) { api.pline('x'); api.map.getmap(1, 1); }"));
  assert.throws(() => checkApiUse(listing("export function install(api) { api.fly(); }")), /uses api\.fly/);
  assert.throws(() => checkApiUse(listing("export function install(api) { api.map.paint(); }")), /uses api\.map\.paint/);
});

test("a definition breaking the rules is refused", () => {
  const l = listing("", { replaces: "sokoban" });
  const level = { id: "one", completionState: "done", build() {} };
  const def = { id: "demo", displayName: "Demo", nativeRole: "sokoban", direction: "up", levels: [level] };
  assert.equal(Branch.check(l, def), def);
  assert.throws(() => Branch.check(l, { ...def, direction: "down" }), /direction/);
  assert.throws(() => Branch.check(l, { ...def, levels: [] }), /one to five/);
  assert.throws(() => Branch.check(l, { ...def, levels: [level, level] }), /level id one is used twice/);
  assert.throws(() => Branch.check(l, { ...def, colour: 1 }), /field colour/);
  assert.throws(() => Branch.check(l, { ...def, levels: [{ ...level, completionState: "Bad" }] }), /completionState/);
  assert.throws(() => Branch.check(listing(""), { ...def, nativeRole: "mines" }), /nativeRole/);
});

test("the dungeon entry of a replacement branch", () => {
  const levels = ["a1", "b2", "c3"].map((id) => ({ id }));
  const text = new Branch({ definition: { levels } }).dungeonEntry();
  assert.match(text, /name = "Sokoban",\s*base = 3,/);
  assert.match(text, /\{ name = "a1", base = 3 \},\s*\{ name = "b2", base = 2 \},\s*\{ name = "c3", base = 1 \}/);
  assert.match(text, /entry = -1/);
});

test("content breaking a row of its table is refused, naming the field", () => {
  const l = listing("");
  const ok = { namespace: "demo", objects: [{ id: "demo:box", like: "large box", weight: 10 }], monsters: [{ id: "demo:imp", like: "imp", speed: 12 }] };
  assert.equal(checkContent(l, ok).namespace, "demo");
  const bad = [
    [{ ...ok, namespace: "Demo" }, /namespace must match/],
    [{ ...ok, objects: [{ id: "demo:box", like: "large box", weight: -1 }] }, /demo:box weight must be 0\.\.30000/],
    [{ ...ok, objects: [{ id: "demo:box", like: "large box", colour: "red" }] }, /demo:box has a field colour/],
    [{ ...ok, objects: [{ id: "other:box", like: "large box" }] }, /must be "demo:"/],
    [{ ...ok, monsters: [{ id: "demo:imp", like: "imp", diet: "rocks" }] }, /demo:imp diet must be one of/],
    [{ ...ok, monsters: [{ id: "demo:imp", like: "imp", resistances: ["fire", "fire"] }] }, /distinct resistance names/],
    [{ ...ok, monsters: [{ id: "demo:imp", like: "imp", attacks: [{ type: "claw", dice: 1 }] }] }, /attacks must be at most/],
    [{ ...ok, monsters: [{ id: "demo:imp", like: "imp", killer: "a:b" }] }, /killer must be 1 to 40 plain characters without ':'/],
  ];
  for (const [c, rule] of bad) assert.throws(() => checkContent(l, c), (e) => e instanceof TypeError && /extension 'demo': content/.test(e.message) && rule.test(e.message), String(rule));
});
