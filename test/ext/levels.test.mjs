// Scripted wizard-mode visits of the five Quendor levels: each level is built by its module and
// played a few commands with no exception and no operation refused; the operations and hooks
// each visit reached are checked, and the spec's own lines where one is printed.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test, after } from "node:test";
import { noteCoverage } from "./play.mjs";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { openSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";

const traced = []; // every game's reached operations and events (COVERAGE_FILE)
after(() => noteCoverage(new Set(traced.flatMap((r) => [...r]))));
const kit = new URL("../../phase2/extensions/quendor/", import.meta.url);
const files = { "module.json": readFileSync(new URL("module.json", kit), "utf8"), "index.mjs": readFileSync(new URL("index.mjs", kit), "utf8") };
for (const f of readdirSync(new URL("levels/", kit))) files[`levels/${f}`] = readFileSync(new URL(`levels/${f}`, kit), "utf8");
const nethackrc = [
  "OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral",
  "OPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none",
  "OPTIONS=suppress_alert:3.4.3",
  "OPTIONS=mods:quendor",
].join("\n");
const TELEPORT = ["\x14", " ", " "]; // ^T and its two --More--s, then the cursor keys and "."
const chat = (dir) => ["#", "c", "h", "a", "t", "\n", dir];

// Level-teleport to the branch level of menu letter `letter` (B house .. F colossal-cave),
// then play `keys`: the lines shown and the operations and hooks reached.
async function visit(letter, keys) {
  const config = { seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, nethackrc, jsModules: [{ id: "quendor", entry: "index.mjs", files }] };
  const { session } = await openSession(config, new InMemoryStorage());
  const reached = new Set();
  traced.push(reached);
  session.extensionHost.trace = (name) => reached.add(name);
  const lines = [];
  for (const k of [" ", "\x16", "?", "\n", ">", letter, ...keys]) {
    const o = await session.step(k);
    lines.push(o.screen.cells[0].map((c) => c.ch).join("").trim());
  }
  assert.equal(session.error ?? session.extensionHost.errors[0], undefined, String((session.error ?? session.extensionHost.errors[0])?.stack));
  assert.ok(!session.ended);
  session.close();
  return { lines, reached };
}

const has = (reached, names) => names.forEach((n) => assert.ok(reached.has(n), `reached ${n}`));
// what every level's build reaches
const BUILD = ["des.level_flags", "des.map", "des.non_diggable", "des.non_passwall", "des.stair", "des.teleport_region",
  "des.monster", "des.object", "des.door", "des.region", "state.set", "state.get", "rn2", "hero", "on:level_travel", "on:level_leave"];

test("colossal-cave: the Mirror Box lever slides the box; chat, kick and melee reach the hooks", async () => {
  const pull = await visit("F", [...TELEPORT, "H", "H", "H", "H", "H", "H", "h", "k", ".", "l", "y"]);
  assert.ok(pull.lines.includes("There is a long lever here. Pull it? [yn] (n)"));
  has(pull.reached, [...BUILD, "des.level_init", "selection.area", "des.levregion", "des.exclusion", "des.map_description", "map.permuteRectangles", "map.getmap",
    "map.reflect", "map.unreflect", "yn", "pline", "monster.current", "monsterAt", "objects_at", "step", "hero",
    "on:cmd_before", "on:end_turn", "on:hero_step"]);
  const fight = await visit("F", [...TELEPORT, "m", "h", ".", ...chat("l"), "\x04", "l", "F", "l"]);
  has(fight.reached, ["on:chat", "on:hero_kick", "on:hero_attack_monster"]);
  const guardians = await visit("F", [...TELEPORT, "H", "h", "j", "j", "j", ".", " ", " ", " "]);
  assert.ok(guardians.lines.some((l) => l.startsWith("A stone Guardian snatches you up and sends you flying!")));
  has(guardians.reached, ["hurtle"]);
});

test("quarry: its deep water is the river (waterNames)", async () => {
  const { lines, reached } = await visit("E", ["s", "h", "h", "j", "l", "k", "k", "y", "u", "b", "n"]);
  assert.ok(lines.some((l) => l.startsWith("You avoid stepping into the river.")));
  has(reached, [...BUILD, "des.level_init", "selection.area", "des.ladder", "des.terrain", "des.trap", "des.exclusion", "des.map_description", "map.getmap", "on:hero_step", "on:end_turn", "on:cmd_before"]);
});

test("flood-dam-3: the dark grue chamber; module monsters take their turns", async () => {
  const { reached } = await visit("D", ["s", "h", "h", "j", "l", "k", "k", "y", "u", "b", "n"]);
  has(reached, [...BUILD, "des.level_init", "selection.area", "des.ladder", "des.terrain", "des.feature", "des.engraving", "map.isLit", "on:monster_action", "on:hero_step"]);
});

test("twisty-maze: the sliding maze and the troll room are built", async () => {
  const { reached } = await visit("C", ["s", "h", "h", "j", "l", "k", "k", "y", "u", "b", "n"]);
  has(reached, [...BUILD, "des.level_init", "des.terrain", "des.map_description", "on:hero_step", "on:hero_bump", "on:end_turn"]);
});

test("white-house: a fixture refuses to be picked up with its own line", async () => {
  const { lines, reached } = await visit("B", [...TELEPORT, "o", "o", "o", ".", ","]);
  assert.ok(lines.at(-2).includes("You see here a mailbox."));
  assert.ok(lines.at(-1).startsWith("It is securely anchored."));
  has(reached, [...BUILD, "selection.area", "des.exclusion", "map.setDescription", "map.getmap", "moves", "on:end_turn", "on:cmd_before"]);
});

test("the help menu lists the notices; #conduct names the branch's rules and conducts", async () => {
  const config = { seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, nethackrc, jsModules: [{ id: "quendor", entry: "index.mjs", files }] };
  const { session } = await openSession(config, new InMemoryStorage());
  const rows = (o) => o.screen.cells.map((r) => r.map((c) => c.ch).join("").trim());
  await session.step(" ");
  const help = rows(await session.step("?"));
  const at = help.indexOf("n - The NetHack license.");
  assert.deepEqual(help.slice(at + 1, at + 4), ["o - The Zork license (MIT).", "p - The Adventure license (BSD 2-Clause).", "q - Support information."]);
  assert.ok(rows(await session.step("o")).includes("MIT License"));
  for (const k of [" ", " ", " ", "\x1b", "\x16", "?", "\n", ">", "F", "#", "c", "o", "n", "d", "u", "c", "t"]) await session.step(k);
  const conduct = rows(await session.step("\n"));
  assert.ok(conduct.some((l) => l.endsWith("You haven't violated any Quendor rules.")));
  assert.ok(conduct.some((l) => l.endsWith("You have been xyzzyless (no egg flight, no mirror return).")));
  assert.equal(session.error ?? session.extensionHost.errors[0], undefined);
  session.close();
});
