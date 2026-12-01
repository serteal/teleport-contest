// Host paths the level visits do not reach: a module artifact wished for where no artifact
// exists yet, getmap's lava, applying a module novel, the trophy case looked at and left alone,
// and the stash of a level the hero has left (disclosed at the end all the same).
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
const wish = (what) => ["\x17", ...what, "\n"];
const ext = (name) => ["#", ...name, "\n"];
const levelport = (letter) => ["\x16", "?", "\n", ">", letter];

// plays `keys` from Quendor's level `letter`, each --More-- answered; the screens' rows
async function play(letter, keys, check) {
  const { session } = await openSession(config, new InMemoryStorage());
  const screens = [];
  const queue = [" ", ...levelport(letter), ...keys];
  while (queue.length) {
    const o = await session.step(queue.shift());
    const rows = o.screen.cells.map((r) => r.map((c) => c.ch).join("").trim());
    screens.push(rows);
    if (rows.some((r) => r.endsWith("--More--"))) queue.unshift(" ");
  }
  assert.equal(session.error ?? session.extensionHost.errors[0], undefined, String((session.error ?? session.extensionHost.errors[0])?.stack));
  check?.(session);
  session.close();
  return { tops: screens.map((r) => r[0]), seen: (text) => screens.some((rows) => rows.some((r) => r.includes(text))) };
}

test("the egg wished for where no artifact exists: counted by nartifact_exist (no rn2(0))", async () => {
  const s = await play("C", wish("locked The Jewel-Encrusted Egg"));
  assert.ok(s.tops.some((l) => /^e - the locked Jewel-Encrusted Egg\.$/.test(l)));
  assert.ok(!s.seen("rn2(0)"));
});

test("getmap names lava 'L' (the fireplace), as nhlua.c does", async () => {
  await play("B", [], (session) => assert.equal(session.extensionHost.game.modules[0].api.map.getmap(36, 6).mapchr, "L"));
});

test("applying a module novel no listener takes: Sorry, I don't know how to use that.", async () => {
  const s = await play("C", [...wish("leaflet"), ...ext("apply"), "e"]);
  assert.equal(s.tops.at(-1), "Sorry, I don't know how to use that.");
});

const quit = [...ext("quit"), "y", "n", "y", " ", " ", " ", " "];
test("the trophy case looked at and left alone is no stash", async () => {
  const s = await play("B", ["n", "n", "n", "n", "j", ...ext("loot"), "q", ...quit]);
  assert.ok(!s.seen("Contents of the trophy case:"));
});

test("the stash of a level left behind is disclosed at the end", async () => {
  const s = await play("B", ["n", "n", "n", "n", "j", ...ext("loot"), "i", "a", "\n", "a", "\n", ...levelport("D"), ...quit]);
  assert.ok(s.seen("Contents of the trophy case:"));
  assert.ok(s.seen("a +1 spear"));
});
