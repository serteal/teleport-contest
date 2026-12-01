// Quendor's scenarios reached by wizard-mode shortcuts (wishes, ^T): the egg, its thief and
// its lock, a fight to the death, the raft's plumbing, the white house's window; each asserts
// the module's or NetHack's own lines and the hooks and operations reached.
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
const config = {
  seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100,
  nethackrc: "OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\nOPTIONS=mods:quendor\n",
  jsModules: [{ id: "quendor", entry: "index.mjs", files }],
};
const wish = (what) => ["\x17", ...what, "\n"];
const ext = (name) => ["#", ...name, "\n"];

async function scenario(letter, keys) {
  const { session } = await openSession(config, new InMemoryStorage());
  const reached = new Set();
  traced.push(reached);
  session.extensionHost.trace = (n) => reached.add(n);
  const lines = [];
  for (const k of [" ", "\x16", "?", "\n", ">", letter, ...keys]) lines.push((await session.step(k)).screen.cells[0].map((c) => c.ch).join("").trim());
  assert.equal(session.error ?? session.extensionHost.errors[0], undefined, String((session.error ?? session.extensionHost.errors[0])?.stack));
  session.close();
  return { lines, reached, saw: (re) => assert.ok(lines.some((l) => re.test(l)), String(re)) };
}
const has = (reached, names) => names.forEach((n) => assert.ok(reached.has(n), `reached ${n}`));

test("the egg: wished for by its artifact name; #invoke; the stranger comes for it", async () => {
  const s = await scenario("B", [...wish("The Jewel-Encrusted Egg"), ...ext("apply"), "e", " ", " ", ...ext("invoke"), "e", " ", " ", " ", "s", "s"]);
  s.saw(/^e - the (un)?locked Jewel-Encrusted Egg\.$/);
  s.saw(/A masked stranger in black enters the room\./);
  has(s.reached, ["on:object_used", "monster.create", "monster.inventory", "monster.stow", "on:monster_action", "step"]);
});

test("a module type wished for by its name; the egg's lock refuses a lock pick", async () => {
  const s = await scenario("B", [...wish("jeweled egg"), ...wish("The Jewel-Encrusted Egg"), ...wish("lock pick"), "d", "f", ...ext("apply"), "g", ".", "y"]);
  s.saw(/^e - a jeweled egg\.$/);
  s.saw(/^There is the (un)?locked Jewel-Encrusted Egg here; (lock it|pick its lock)\? \[ynq\] \(q\)$/);
  has(s.reached, ["on:pick_lock"]);
});

test("a fight: the giant bat dies (monster_lifesave asked, monster_killed told)", async () => {
  const s = await scenario("F", ["\x14", " ", " ", "m", "h", ".", ...Array(8).fill(["F", "l"]).flat()]);
  s.saw(/You kill the giant bat!/);
  has(s.reached, ["on:hero_attack_monster", "on:monster_lifesave", "on:monster_killed"]);
});

test("the raft has no plumbing to connect to away from the reservoir", async () => {
  const s = await scenario("D", [...wish("folded pile of plastic with a valve"), ...ext("apply"), "e"]);
  s.saw(/^There is no plumbing here to connect to the raft\.$/);
  has(s.reached, ["on:object_used", "pline"]);
});

test("the white house's window opens in Zork's words (door_message)", async () => {
  const s = await scenario("B", ["\x14", " ", " ", "L", "L", "l", "l", "l", "j", "j", ".", " ", ...ext("open"), "l"]);
  s.saw(/^With great effort, you open the window far enough to allow egress\.$/);
  has(s.reached, ["on:door_message", "map.setDescription"]);
});

test("the trophy case: looted, it becomes the stash, disclosed after the possessions", async () => {
  const { session } = await openSession(config, new InMemoryStorage());
  const reached = new Set();
  traced.push(reached);
  session.extensionHost.trace = (n) => reached.add(n);
  const rows = [];
  const keys = [" ", "\x16", "?", "\n", ">", "B", "n", "n", "n", "n", "j", ...ext("loot"), "i", "a", "\n", "a", "\n", " ", " ",
    ...ext("quit"), "y", "n", "y", " "];
  for (const k of keys) rows.push((await session.step(k)).screen.cells.map((r) => r.map((c) => c.ch).join("").trim()));
  assert.ok(rows.some((r) => r[0] === "You put a +1 spear into the trophy case."));
  assert.ok(rows.at(-1).includes("Contents of the trophy case:"));
  assert.ok(reached.has("on:object_used")); // the loot
  assert.equal(session.error ?? session.extensionHost.errors[0], undefined);
  session.close();
});
