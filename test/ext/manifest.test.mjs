// The listing of configured modules before any of their code runs (js/ext/loader.js).
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { acceptSelection, defaultSelection, listingsOf, parseMods, reportedMods } from "../../js/ext/loader.js";

const record = (id, json = {}, files = {}) => ({
  id,
  entry: "index.mjs",
  files: {
    "module.json": JSON.stringify({ id, version: 1, name: id.toUpperCase(), description: "", defaultEnabled: false, entry: "index.mjs", ...json }),
    "index.mjs": "export function install() {}",
    ...files,
  },
});

test("a record and its module.json must follow the rules", () => {
  assert.equal(listingsOf([record("alpha")])[0].name, "ALPHA");
  const bad = [
    [{ ...record("alpha"), extra: 1 }, /a config.jsModules record has a field extra/],
    [{ ...record("alpha"), files: [] }, /files must be an object/],
    [record("alpha", { id: "beta" }), /differs from the record/],
    [record("alpha", { version: 0 }), /version/],
    [record("alpha", { colour: "red" }), /module.json has a field colour/],
    [record("alpha", { name: "" }), /name must be 1 to 60 printable ASCII characters/],
    [record("alpha", { defaultEnabled: undefined }), /defaultEnabled must be true or false/],
    [record("alpha", { replaces: "sokoban", adds: "unconnected" }), /not both/],
    [record("alpha", { replaces: "mines" }), /cannot replace the mines branch/],
    [record("alpha", { replaces: "moon" }), /no replaceable branch/],
    [record("alpha", { adds: "unconnected" }), /cannot add an unconnected branch/],
    [record("alpha", {}, { "../up.mjs": "" }), /module-tree path/],
    [{ ...record("alpha"), files: { "index.mjs": "" } }, /module.json is missing/],
    [{ ...record("alpha"), files: { "module.json": "{", "index.mjs": "" } }, /not JSON/],
  ];
  for (const [r, rule] of bad) assert.throws(() => listingsOf([r]), (e) => e instanceof TypeError && /extension 'alpha'/.test(e.message) && rule.test(e.message));
});

test("the mods option: spaces or +, any case, none, unknown names, one module per branch", () => {
  const ls = listingsOf([record("quendor", { replaces: "sokoban" }), record("frobozz", { replaces: "sokoban" }), record("extra")]);
  assert.deepEqual(parseMods(ls, "Quendor + extra").enabled, [true, false, true]);
  assert.deepEqual(parseMods(ls, "NONE").enabled, [false, false, false]);
  assert.deepEqual(parseMods(ls, "foo quendor").errors, ["mods: no extension named 'foo'"]);
  const both = parseMods(ls, "frobozz quendor");
  assert.deepEqual(both.enabled, [false, true, false]);
  assert.deepEqual(both.errors, ["mods: 'quendor' replaces the same branch as 'frobozz'"]);
  assert.equal(reportedMods(ls, both.enabled), "frobozz");
  assert.equal(reportedMods(ls, [false, false, false]), "none");
});

test("defaults and the selector keep one module per branch", () => {
  const ls = listingsOf([record("a1", { replaces: "sokoban", defaultEnabled: true }), record("a2", { replaces: "sokoban", defaultEnabled: true })]);
  assert.deepEqual(defaultSelection(ls), [true, false]);
  // the newly selected one wins over the one already on
  assert.deepEqual(acceptSelection(ls, [true, false], [true, true]), [false, true]);
});

// #saveoptions writes `mods` when the rc file set it (options.c's own record of the options an
// rc file set), as the ids enabled in the game
test("#saveoptions writes the mods option only when the rc file set it", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const { openSession } = await import("../../js/phase2/session.js");
  const { InMemoryStorage } = await import("../../js/storage.js");
  const kit = new URL("../../phase2/extensions/quendor/", import.meta.url);
  const files = { "module.json": readFileSync(new URL("module.json", kit), "utf8"), "index.mjs": readFileSync(new URL("index.mjs", kit), "utf8") };
  for (const f of readdirSync(new URL("levels/", kit))) files[`levels/${f}`] = readFileSync(new URL(`levels/${f}`, kit), "utf8");
  const saved = async (rc) => {
    const { session } = await openSession({
      seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, jsModules: [{ id: "quendor", entry: "index.mjs", files }],
      nethackrc: `OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral,!autopickup\n${rc}`,
    }, new InMemoryStorage());
    const { all_options_strbuf } = await import("../../js/src/options.js");
    const { struct_strbuf } = await import("../../js/src/hack.h.js");
    const { strbuf_empty } = await import("../../js/src/strutil.js");
    const { stack_struct } = await import("../../js/rt/locals.js");
    const { stack_frame, stack_pop } = await import("../../js/rt/heap.js");
    const { js_string } = await import("../../js/rt/strings.js");
    const frame = stack_frame();
    const buf = stack_struct(struct_strbuf);
    all_options_strbuf(buf);
    const text = js_string(buf.str);
    strbuf_empty(buf);
    stack_pop(frame);
    session.close();
    return text.split("\n").filter((l) => /^OPTIONS=mods/.test(l));
  };
  assert.deepEqual(await saved("OPTIONS=mods:Quendor\n"), ["OPTIONS=mods:quendor"]);
  assert.deepEqual(await saved("OPTIONS=mods:none\n"), ["OPTIONS=mods:none"]);
  assert.deepEqual(await saved(""), []);
});
