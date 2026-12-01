// The host's state in the shape a save holds it (exportState, exportLevels) put back into
// another game at the same point (selectSaved, importState, importLevels): the game then
// plays on exactly as the one it came from, on each Quendor level.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { openSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";

const kit = new URL("../../phase2/extensions/quendor/", import.meta.url);
const files = { "module.json": readFileSync(new URL("module.json", kit), "utf8"), "index.mjs": readFileSync(new URL("index.mjs", kit), "utf8") };
for (const f of readdirSync(new URL("levels/", kit))) files[`levels/${f}`] = readFileSync(new URL(`levels/${f}`, kit), "utf8");
const config = {
  seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100,
  nethackrc: "OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\nOPTIONS=mods:quendor\n",
  jsModules: [{ id: "quendor", entry: "index.mjs", files }],
};
const TELEPORT = ["\x14", " ", " "];
const WALK = ["s", "h", "h", "j", "l", "k", "k", "y", "u", "b", "n", "s", "s"];
const VISITS = {
  F: [[...TELEPORT, "H", "H", "H", "H", "H", "H", "h", "k", "."], ["l", "y", "s", "s", "h", "h"]],
  E: [["s", "h"], WALK],
  D: [["s"], WALK],
  C: [["s", "h"], WALK],
  B: [[...TELEPORT, "L", "L", "l", "l", "l", "j", "j", ".", " "], ["#", "o", "p", "e", "n", "\n", "l", "s", "s"]],
};

async function play(keys) {
  const { session } = await openSession(config, new InMemoryStorage());
  for (const k of keys) await session.step(k);
  return session;
}

for (const [letter, [before, after]] of Object.entries(VISITS)) {
  test(`state round trip on level ${letter}`, async () => {
    const keys = [" ", "\x16", "?", "\n", ">", letter, ...before];
    // one game at a time: sessions share the machine
    const a = await play(keys);
    const saved = JSON.parse(JSON.stringify(a.extensionHost.exportState()));
    const levels = JSON.parse(JSON.stringify(a.extensionHost.exportLevels()));
    assert.equal(saved.moduleState.quendor.__host_enabled, true);
    assert.ok(Object.keys(levels).length >= 1);
    const want = [];
    for (const k of after) want.push(await a.step(k));
    assert.equal(a.error, undefined);
    a.close();
    const b = await play(keys);
    // b's module state and descriptions lost, then put back from the save
    b.extensionHost.states.importEntry("quendor", { __host_enabled: true });
    b.extensionHost.world.descriptions.clear();
    await b.extensionHost.selectSaved(saved);
    b.extensionHost.importState(saved);
    b.extensionHost.importLevels(levels);
    b.live.values.ext = b.extensionHost.save(); // the boundary the next key plays from
    assert.deepEqual(b.extensionHost.exportState(), saved);
    assert.deepEqual(b.extensionHost.exportLevels(), levels);
    for (const [i, k] of after.entries()) {
      const o = await b.step(k);
      assert.deepEqual(o.screen, want[i].screen, `screen after ${JSON.stringify(k)}`);
      assert.deepEqual(o.rng, want[i].rng);
    }
    assert.equal(b.error, undefined);
    b.close();
  });
}

test("a save of other modules, versions or types is refused", async () => {
  const a = await play([" "]);
  const saved = a.extensionHost.exportState();
  await assert.rejects(a.extensionHost.selectSaved({ ...saved, modules: [{ id: "other", version: 1, namespace: null }] }), /not configured/);
  await assert.rejects(a.extensionHost.selectSaved({ ...saved, modules: [{ ...saved.modules[0], version: 4 }] }), /version 5, the save's 4/);
  assert.throws(() => a.extensionHost.importState({ ...saved, objectTypes: [] }), /module types/);
  assert.throws(() => a.extensionHost.importState({ ...saved, moduleState: { quendor: { __host_enabled: true, schema_version: 4 } } }), /schema_version 4/);
});
