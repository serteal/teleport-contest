// Livesnap (phase2/state/FIELDS.md, js/livesnap): exported records pass the kit's own schema
// validation; export -> import -> export is a fixed point under the judge's canonical form, with
// the same presentation part; a game resumed from its record shows the exporter's screen and
// plays on exactly as the uninterrupted game (screens and PRNG calls) across player options,
// symbol sets, roles, depths, pets, light sources and timers, monsters, polymorph, riding and
// shopkeepers; a record's display options are applied; the kit's example save is matched and resumed.
import "../ext/strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSession, importLivesnap } from "../../phase2-adapter.mjs";

// the kit's validator and canonical form (phase2/run-example.mjs), loaded as a module
const kitUrl = new URL("../../phase2/", import.meta.url);
const kitSource = readFileSync(new URL("run-example.mjs", kitUrl), "utf8")
  .replace(/await main\(\)[\s\S]*$/, "")
  .replace("new URL('./', import.meta.url)", JSON.stringify(kitUrl.href))
  .concat("\nexport { validateExportedSession, canonicalPortable, pickSchemaBranch };\n");
const kit = await import("data:text/javascript;base64," + Buffer.from(kitSource).toString("base64"));
const json = (p) => JSON.parse(readFileSync(new URL(p, kitUrl), "utf8"));
const schema = json("state/livesnap.schema.json"), registry = json("state/nethack-5.0.0.json");
const canon = (r) => kit.canonicalPortable(r, schema);

const keys = (s) => [...s];
const rc = (role, align = "neutral", extra = "") => [
  `OPTIONS=name:Tester,role:${role},race:human,gender:female,align:${align}`,
  "OPTIONS=playmode:debug,!tutorial,!autopickup", "OPTIONS=suppress_alert:3.4.3", extra, "",
].join("\n");
const WISH = "\x17", CREATE = "\x07", TELEPORT_LEVEL = "\x16";

// [name, seed, rc, keys before the save, keys after it]
const SCENARIOS = [
  ["first turns with a pet", 2026, rc("Valkyrie"), [" ", ...keys("...s.")], keys("ls.jjhss")],
  ["walking", 11, rc("Valkyrie", "neutral", "OPTIONS=symset:DECgraphics"), [" ", ...keys("lllljjjj")], keys("hhhhkkkk.s")],
  ["a lit lamp and an egg (light source, timers)", 13, rc("Valkyrie"),
    [" ", WISH, ...keys("oil lamp\n"), "a", "e", WISH, ...keys("egg\n")], keys("ss.ss")],
  ["three levels (inactive level files)", 15, rc("Valkyrie"),
    [" ", TELEPORT_LEVEL, ...keys("4\nsslls"), TELEPORT_LEVEL, ...keys("2\nss")], [TELEPORT_LEVEL, ...keys("4\nsjjk"), TELEPORT_LEVEL, ...keys("2\ns")]],
  ["created monsters", 16, rc("Valkyrie"), [" ", CREATE, ...keys("fog cloud\n"), CREATE, ...keys("jackal\nssss")], keys("ssssssss")],
  ["a polymorphed hero", 17, rc("Valkyrie"), [" ", ...keys("#polyself\nvampire bat\n   ")], keys("lllssss")],
  ["riding", 14, rc("Knight", "lawful"), [" ", ...keys("#ride\nhy")], keys("lllll.")],
  ["a shopkeeper", 20, rc("Valkyrie"), [" ", CREATE, ...keys("shopkeeper\nyss")], keys("ssss")],
  ["a wizard with spells", 31, rc("Wizard"), [" ", ...keys("jjjs")], keys("Za\x1bss")],
  ["a samurai two levels down", 32, rc("Samurai", "lawful"), [" ", TELEPORT_LEVEL, ...keys("3\nsss")], keys("hhhjjj")],
  ["a gas cloud (region)", 19, rc("Valkyrie"),
    [" ", WISH, ...keys("blessed scroll of stinking cloud\nre"), "\x1b", ...keys("hhhhj,")], keys("ssssss")],
  ["engulfed by a dust vortex", 22, rc("Valkyrie", "neutral", "OPTIONS=pettype:none"),
    [" ", CREATE, ...keys("dust vortex\n"), ...keys("ms".repeat(6))], keys("ms".repeat(8))],
  ["unpaid items in a shop", 304, rc("Valkyrie", "neutral", "OPTIONS=pettype:none"),
    [" ", TELEPORT_LEVEL, ...keys("6\n,h,")], keys("lllkkjjhh")],
  ["the tutorial (the real game suspended)", 5,
    "OPTIONS=name:Tester,role:Valkyrie,race:human,gender:female,align:neutral\nOPTIONS=playmode:debug,!autopickup,pettype:none\n",
    [" ", "y", ...keys("ll")], keys("llljjhhk")],
  ["the Plane of Water (bubbles)", 5, rc("Valkyrie", "neutral", "OPTIONS=pettype:none"),
    [" ", TELEPORT_LEVEL, ...keys("?\n>>K\n")], keys("ssssllhh")],
  ["key bindings, autocompletion and pickup/message rules", 3, rc("Valkyrie", "neutral",
    'BIND=^X:search\nAUTOCOMPLETE=!pray\nAUTOPICKUP_EXCEPTION="<.*gold.*"\nMSGTYPE=hide "You hear.*"'),
    [" ", "\x18", "\x18"], ["\x18", ...keys("#pr\n"), "\x1b", "\x18"]],
  ["a UTF-8 symbol set (squares the terminal keeps)", 2026, rc("Valkyrie", "neutral", "OPTIONS=symset:Enhanced2"), [" ", ...keys("llllss")], keys("hhhhss")],
  ["the Rogue level", 6, rc("Valkyrie", "neutral", "OPTIONS=symset:DECgraphics,roguesymset:RogueEpyx,pettype:none"),
    [" ", TELEPORT_LEVEL, ...keys("rogue\n"), " ", ...keys("ss")], keys("ssllss")],
  ["a fight with a sewer rat", 21, rc("Valkyrie", "neutral", "OPTIONS=pettype:none"),
    [" ", CREATE, ...keys("fog cloud\n"), ...keys("ms".repeat(8))], keys("ms".repeat(8))],
];

// a key, then a space for each --More-- it brings up
const more = (o) => o.phase === "prompt" && o.screen.cells.some((r) => r.map((c) => c.ch).join("").includes("--More--"));
async function step(session, k) {
  const out = [await session.step(k)];
  while (more(out.at(-1))) out.push(await session.step(" "));
  return out;
}
async function play(config, ks) {
  const { session, observation } = await createSession(config);
  const obs = [observation];
  for (const k of ks) obs.push(...(await step(session, k)));
  return { session, obs };
}
const same = (a, b) => JSON.stringify(a.screen) === JSON.stringify(b.screen) && JSON.stringify(a.rng) === JSON.stringify(b.rng) && a.turn === b.turn;

for (const [name, seed, nethackrc, before, after] of SCENARIOS) {
  test(`livesnap round trip: ${name}`, async () => {
    const config = { seed, datetime: "20260115120000", nethackrc };
    const { session, obs } = await play(config, before);
    const at = obs.at(-1);
    assert.equal(at.phase, "command");
    const record = await session.exportLivesnap();
    kit.validateExportedSession(record, schema, registry);
    const continued = [];
    for (const k of after) continued.push(...(await step(session, k)));
    await session.close();

    const resumed = await importLivesnap(structuredClone(record), config, {});
    assert.equal(resumed.observation.phase, "command");
    assert.deepEqual(resumed.observation.rng, []);
    assert.deepEqual(resumed.observation.animationFrames, []);
    assert.deepEqual(resumed.observation.screen, at.screen, "the resumed game shows the exporter's screen");
    const again = await resumed.session.exportLivesnap();
    assert.deepEqual(canon(again), canon(record), "export -> import -> export");
    assert.deepEqual(again.game.parts.presentation, record.game.parts.presentation, "the same presentation");
    const replayed = [];
    for (const k of after) replayed.push(...(await step(resumed.session, k)));
    assert.equal(replayed.length, continued.length);
    replayed.forEach((o, i) => assert.ok(same(o, continued[i]), `observation ${i} after the save plays as in the original game`));
    await resumed.session.close();
  });
}

test("importLivesnap refuses a record whose settings differ, or no record", async () => {
  const config = { seed: 2026, datetime: "20260115120000", nethackrc: rc("Valkyrie") };
  const { session } = await play(config, [" "]);
  const record = await session.exportLivesnap();
  await session.close();
  await assert.rejects(importLivesnap(record, { ...config, seed: 7 }), /seed/);
  await assert.rejects(importLivesnap(record, { ...config, nethackrc: rc("Wizard") }), /nethackrc/);
  await assert.rejects(importLivesnap({ format: "mazes-phase2-session-3", config }, config), /record/);
  // what this game cannot resume as saved (FIELDS.md 2): another ruleset, schema revision
  // or profile, a capability it does not know
  const changed = (f) => { const r = structuredClone(record); f(r.game); return r; };
  const refused = [
    [(g) => { g.manifest.ruleset.version = "5.0.1"; }, /ruleset.version/],
    [(g) => { g.parts["level:1"].ruleset.variant = "other"; }, /ruleset.variant/],
    [(g) => { g.manifest.schemaVersion = 2; }, /manifest.schemaVersion/],
    [(g) => { g.manifest.profile = "c-load"; }, /manifest.profile/],
    [(g) => { g.parts.global.format = "nethack-livesnap-global-2"; }, /globalDocument.format/],
    [(g) => { g.manifest.requirements = ["example.other.v1"]; }, /requires example.other.v1/],
  ];
  for (const [f, why] of refused) await assert.rejects(importLivesnap(changed(f), config), why);
  // a mode this game does not have is left out, not refused: the record's streams are installed
  const reseeding = changed((g) => { g.parts.global.rng.boundaryReseeding = { derivation: "level-streams-v1", masterSeed: "1", levels: [] }; });
  const { session: seeded } = await importLivesnap(reseeding, config);
  assert.deepEqual(canon(await seeded.exportLivesnap()), canon(record));
  await seeded.close();
  const { session: resumed } = await importLivesnap(structuredClone(record), config);
  await resumed.close();
});

// The kit's example (phase2/example): its Base save at boundary 6, and the game resumed from it.
const example = json("example/session.json"), baseSave = json("example/base.livesnap.json");
function differences(a, b, path = "", out = []) {
  if (JSON.stringify(a) === JSON.stringify(b)) return out;
  if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b) && !(Array.isArray(a) && a.length !== b.length)) {
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) differences(a[k], b[k], path ? `${path}.${k}` : k, out);
  } else out.push(path);
  return out;
}

test("the example's Base save: exported at its boundary, and resumed", async () => {
  const segment = example.segments[0];
  const { session } = await play(segment.config, segment.keys);
  const record = await session.exportLivesnap();
  await session.close();
  kit.validateExportedSession(record, schema, registry);
  record.config = baseSave.config;
  assert.deepEqual(differences(canon(record), canon(baseSave)), []);

  const resumed = await importLivesnap(structuredClone(baseSave), baseSave.config, {});
  let at = 1 + segment.keys.length; // the example's screens: segment 1 has no animation frames
  assert.deepEqual(resumed.observation.screen, example.reference.screens[at]);
  for (const k of example.segments[1].keys) assert.deepEqual((await resumed.session.step(k)).screen, example.reference.screens[++at]);
  await resumed.session.close();
});

// A record as another writer may put it on the wire: every member equal to its schema default left
// out (FIELDS.md 1), and the members of every map in another order (map order means nothing).
function elided(x, node) {
  const s = kit.pickSchemaBranch(x, node, schema);
  if (Array.isArray(x)) return s?.items ? x.map((y) => elided(y, s.items)) : x;
  if (!x || typeof x !== "object") return x;
  const out = {}, props = s?.properties ?? {}, more = typeof s?.additionalProperties === "object" ? s.additionalProperties : null;
  for (const k of Object.keys(x).reverse()) {
    const p = props[k] ?? more;
    if (p?.["x-livesnap-default"] && JSON.stringify(x[k]) === JSON.stringify(p.default)) continue;
    out[k] = p ? elided(x[k], p) : x[k];
  }
  return out;
}

// The kit's reference saves (their maps sorted by key, their defaults left out) and a record of
// our own in that form are imported as written: exported again at once, each is itself.
test("a record in another writer's form is imported as written", async () => {
  for (const name of ["base", "quendor"]) {
    const save = json(`example/${name}.livesnap.json`);
    const { session } = await importLivesnap(structuredClone(save), save.config, {});
    assert.deepEqual(differences(canon(await session.exportLivesnap()), canon(save)), [], name);
    await session.close();
  }
  // a lit oil lamp (light origin), an egg and a statue: their type fields at defaults
  const config = { seed: 13, datetime: "20260115120000", nethackrc: rc("Valkyrie") };
  const { session } = await play(config, [" ", WISH, ...keys("oil lamp\n"), "a", "e", WISH, ...keys("egg\n"), WISH, ...keys("statue\n")]);
  const record = await session.exportLivesnap();
  await session.close();
  const other = { ...record, game: elided(record.game, schema.$defs.bundle) };
  const resumed = await importLivesnap(other, config, {});
  assert.deepEqual(differences(canon(await resumed.session.exportLivesnap()), canon(record)), []);
  await resumed.session.close();
});

// Each field of a reference save is installed as written: one field at a time changed to another
// legal value, the record exported again at once shows exactly that change.
test("a reference save's fields are each imported as written", async () => {
  const changes = [
    (g) => { g.parts.global.hero.luck.base = 3; },
    (g) => { g.parts.global.hero.attributes.strength.exercise = 4; },
    (g) => { g.parts.global.hero.health.current = 9; },
    (g) => { g.parts.global.hero.conduct.food = 2; },
    (g) => { g.parts.global.gameplayFlags.showExperience = true; },
    (g) => { g.parts.global.commandContext.lastHitPosition = [5, 5]; },
    (g) => { g.parts.global.history.repeatSuppressionMessage = "You hear a door open."; },
    (g) => { g.parts.global.knowledge.eggKnowledge.kitten = true; },
    (g) => { g.parts.global.progress.monsterVitality.newt.died = 2; },
    (g) => { g.parts["level:1"].entities.objects["object:5"].blessed = true; },
    (g) => { g.parts["level:1"].entities.objects["object:9"].historic = true; },
    (g) => { g.parts["level:1"].entities.monsters["monster:46"].extra.pet.abuse = 1; },
    (g) => { g.parts["level:1"].entities.monsters["monster:14"].fleeTurns = 7; },
  ];
  for (const change of changes) {
    const record = structuredClone(baseSave);
    change(record.game);
    const { session } = await importLivesnap(structuredClone(record), record.config, {});
    assert.deepEqual(differences(canon(await session.exportLivesnap()), canon(record)), [], String(change));
    await session.close();
  }
});

// The presentation's display options are applied on import (FIELDS.md 14): a record whose options
// differ from its rc file's (changed in game) is drawn and exported again with the record's.
test("display options of a record are applied on import", async () => {
  const record = structuredClone(baseSave), options = {
    primarySymbolSet: null, rogueSymbolSet: "RogueEpyx", boulderCodePoint: 48,
    primarySymbolOverrides: [{ symbol: "S_sink", codePoint: 35 }], rogueSymbolOverrides: [{ symbol: "S_boulder", codePoint: 79 }],
    warningCodePoints: [48, 49, 50, 51, 52, 33], statusHighlightRules: ["hitpoints/<50%/red", "condition/Blind+Stun/red&bold"],
    statusConditions: ["blind", "conf", "stun"], statusConditionSort: "ranking", menuHeadingColor: "red", menuHeadingAttribute: "bold",
    useMenuColor: true, menuColorRules: [{ pattern: "cursed", colorSpec: "red&bold" }, { pattern: "blessed", colorSpec: "green" }],
  };
  Object.assign(record.game.parts.presentation.displayOptions, options);
  const resumed = await importLivesnap(record, record.config, {});
  const shown = (await resumed.session.exportLivesnap()).game.parts.presentation.displayOptions;
  for (const [k, v] of Object.entries(options)) assert.deepEqual(shown[k], v, k);
  // no symbol set: the room's walls are drawn in plain characters, not DECgraphics
  assert.ok(resumed.observation.screen.cells.some((r) => r.map((c) => c.ch).join("").includes("|.......?...|")));
  await resumed.session.close();
});

// Rules and bindings of a record, not of its rc file: message patterns are kept exactly (a '"'
// included, which an rc MSGTYPE line cannot hold) and the command table is rebuilt from the
// defaults before the record's bindings (FIELDS.md 4.6): an rc BIND the record lacks is gone.
test("message rules and key bindings of a record are applied as saved", async () => {
  const config = { seed: 3, datetime: "20260115120000", nethackrc: rc("Valkyrie", "neutral", 'BIND=^X:search\nMSGTYPE=hide "You hear.*"') };
  const { session } = await play(config, [" "]);
  const record = await session.exportLivesnap();
  await session.close();
  const flags = record.game.parts.global.gameplayFlags;
  assert.deepEqual(flags.commandBindings, [{ key: "^X", command: "search" }]);
  flags.commandBindings = [{ key: "^D", command: "pray" }];
  flags.messageRules = [{ pattern: 'says "hi"', action: "hide" }, { pattern: "You hear.*", action: "suppress repeats" }];
  const menuColorRules = [{ pattern: '"named".*', colorSpec: "red" }];
  record.game.parts.presentation.displayOptions.menuColorRules = menuColorRules;
  const resumed = await importLivesnap(record, config, {});
  const again = await resumed.session.exportLivesnap();
  const shown = again.game.parts.global.gameplayFlags;
  assert.deepEqual(shown.commandBindings, flags.commandBindings);
  assert.deepEqual(shown.messageRules, flags.messageRules);
  assert.deepEqual(again.game.parts.presentation.displayOptions.menuColorRules, menuColorRules);
  await resumed.session.close();
});
