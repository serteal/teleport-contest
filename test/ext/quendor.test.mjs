// Quendor through the adapter, with the worked example's game 2 keys (phase2/example):
// the selector, #version, the replaced branch in the wizard's level menu, the Mirror Box
// level built by its module, a lever pull moving the box, and undo rolling the module's
// state back with the game.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { createSession } from "../../phase2-adapter.mjs";
import { openSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";

const kit = new URL("../../phase2/", import.meta.url);
const example = JSON.parse(readFileSync(new URL("example/session.json", kit), "utf8"));
const game2 = example.segments[2];

function moduleFiles(dir) {
  const files = {};
  const walk = (rel) => {
    for (const e of readdirSync(new URL(rel, dir), { withFileTypes: true })) {
      if (e.isDirectory()) walk(`${rel}${e.name}/`);
      else files[`${rel}${e.name}`] = readFileSync(new URL(`${rel}${e.name}`, dir), "utf8");
    }
  };
  walk("");
  return files;
}
const quendor = { id: "quendor", entry: "index.mjs", files: moduleFiles(new URL("extensions/quendor/", kit)) };
const text = (o) => o.screen.cells.map((r) => r.map((c) => c.ch).join("").trimEnd());

test("a Quendor game: selector, #version, the branch, the Mirror Box, undo", async () => {
  const config = { tzOffset: 0, historyLimit: 100, ...game2.config, jsModules: [quendor] };
  const { session, observation } = await openSession(config, new InMemoryStorage());
  const keys = game2.keys;
  const obs = [observation];
  const rng = [...observation.rng];
  let beforePull = null;
  for (const [i, k] of keys.slice(0, 59).entries()) {
    if (i === 57) beforePull = session.extensionHost.exportState();
    const o = await session.step(k);
    obs.push(o);
    rng.push(...o.rng);
  }
  // the selector, a page of its own, then the startup screen again
  assert.match(text(obs[0])[0], /^Shall I pick your human Valkyrie's alignment for you\? \[ynaq\]$/);
  assert.equal(text(obs[1])[0].trim(), "Enable which game extensions?");
  assert.ok(text(obs[1]).some((l) => l.trim() === "a * Quendor"));
  assert.ok(text(obs[1]).includes("              Explore the Colossal Cave and the mechanical wonders of Quendor."));
  assert.deepEqual(text(obs[2]), text(obs[0]));
  // the game's set-up draws what the reference's does, the replaced branch included
  const start = example.reference.rng.findIndex((c, i) => i > 0 && example.reference.rng.slice(i, i + 40).every((r, j) => r === rng[j]));
  assert.ok(start > 0);
  assert.deepEqual(rng.slice(0, 2246), example.reference.rng.slice(start, start + 2246));
  // #version names the module below the version banner
  const version = text(obs[15]);
  const banner = version.findIndex((l) => /NetHack Version/.test(l));
  assert.ok(version.slice(banner + 1, banner + 3).includes("Extensions: Quendor 5"));
  // the wizard's level menu: the branch and its levels by their display names
  const menu = text(obs[21]);
  assert.ok(menu.includes(" Quendor: levels 5 to 9, entrance from below"));
  assert.ok(menu.includes(" B -   house: 5") && menu.includes(" F -   colossal-cave: 9"));
  // the Mirror Box level: the groove drawn as its description says, the stone Guardians
  const level = text(obs[22]);
  assert.match(level[11], /│#{42}····@<··│$/);
  assert.equal(level[8][64], "H"); // (65, 7): row y + 1, column x - 1
  assert.equal(level[14][64], "H");
  // farlook of the groove (^T's autodescribe) gives its description
  assert.equal(text(obs[49])[0], "a worn groove in the floor");
  // the lever (its role is shuffled with the game's random numbers): the reference's slides
  // the box in five frames; whatever it did, undo takes the game and the module's state back
  assert.equal(text(obs[58])[0], "There is a long lever here. Pull it? [yn] (n)");
  const state = beforePull.moduleState.quendor;
  assert.equal(state.__host_enabled, true);
  assert.equal(state.box_slot, 1);
  if (obs[59].animationFrames.length) assert.equal(text(obs[59])[0], "Click! With a grinding of stone, the box slides toward the Guardians.");
  const undone = await session.step("\x1a");
  assert.deepEqual(text(undone), text(obs[57])); // back to before the pull
  assert.deepEqual(session.extensionHost.exportState(), beforePull);
  assert.deepEqual(beforePull.objectTypes.map((t) => t.key), ["mod:quendor:jeweled_egg", "mod:quendor:folded_raft", "mod:quendor:visitor_guide", "mod:quendor:leaflet", "mod:quendor:trophy_case", "mod:quendor:mailbox"]);
  session.close();
});

test("a module breaking the rules is refused before the game starts", async () => {
  const bad = { ...quendor, files: { ...quendor.files, "module.json": quendor.files["module.json"].replace('"version": 5', '"version": 0') } };
  await assert.rejects(createSession({ ...game2.config, jsModules: [bad] }), /extension 'quendor': module.json version/);
});
