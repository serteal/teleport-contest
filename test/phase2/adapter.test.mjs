// The judge's interface (phase2-adapter.mjs): launch config, observations, sessions one
// after the other in one process, the example's opening screens.
import "../ext/strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createSession, importLivesnap } from "../../phase2-adapter.mjs";
import { InMemoryStorage } from "../../js/storage.js";

const RNG_CALL = /^(?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)=-?\d+$/;
const rc = [
  "OPTIONS=name:Explorer,role:Valkyrie,race:human,gender:female,align:neutral",
  "OPTIONS=playmode:debug,!tutorial,!autopickup",
  "OPTIONS=suppress_alert:3.4.3",
  "OPTIONS=symset:DECgraphics",
  "",
].join("\n");
const config = { seed: 2026, datetime: "20260115120000", tzOffset: 0, nethackrc: rc };

function assertScreen(screen) {
  assert.deepEqual(Object.keys(screen), ["cells", "cursor"]);
  assert.equal(screen.cells.length, 24);
  for (const row of screen.cells) {
    assert.equal(row.length, 80);
    for (const cell of row) {
      assert.deepEqual(Object.keys(cell), ["ch", "color", "attr"]);
      assert.equal([...cell.ch].length, 1);
      assert.ok(cell.color === "default" || (Number.isInteger(cell.color) && cell.color >= 0 && cell.color <= 15));
      assert.ok(Number.isInteger(cell.attr) && cell.attr >= 0 && cell.attr <= 7);
    }
  }
  assert.deepEqual(Object.keys(screen.cursor), ["row", "col", "visible"]);
  assert.equal(screen.cursor.visible, true);
}

function assertObservation(o) {
  assert.deepEqual(Object.keys(o).sort(), ["animationFrames", "phase", "rng", "screen", "turn"]);
  assert.ok(["command", "prompt", "terminal"].includes(o.phase));
  assert.ok(Number.isInteger(o.turn) && o.turn >= 0);
  assert.ok(o.rng.every((call) => RNG_CALL.test(call)));
  assertScreen(o.screen);
  o.animationFrames.forEach(assertScreen);
}

async function play(keys, cfg = config, storage = new InMemoryStorage()) {
  const { session, observation } = await createSession(cfg, { storage });
  const observations = [observation];
  for (const key of keys) observations.push(await session.step(key));
  await session.close();
  return observations;
}

test("observations are closed objects; the launch lists the startup PRNG calls", async () => {
  const obs = await play([" ", "s", "2", "0", "s", "i", "\x1b"]);
  obs.forEach(assertObservation);
  assert.ok(obs[0].rng.length > 1000);
  assert.deepEqual(obs.map((o) => o.phase), ["prompt", "command", "command", "prompt", "prompt", "command", "prompt", "command"]);
  assert.equal(obs[5].turn - obs[2].turn, 20);
});

test("games one after the other in one process start from the same state", async () => {
  const keys = [" ", "l", "s", "j"];
  assert.deepEqual(await play(keys), await play(keys));
});

test("the example's first game opens on the reference screens", async () => {
  const example = JSON.parse(readFileSync(new URL("../../phase2/example/session.json", import.meta.url), "utf8"));
  const { config: cfg, keys } = example.segments[0];
  const obs = await play(keys, cfg);
  const screens = obs.flatMap((o) => [...o.animationFrames, o.screen]);
  assert.deepEqual(screens, example.reference.screens.slice(0, screens.length));
  const rng = obs.flatMap((o) => o.rng);
  assert.deepEqual(rng, example.reference.rng.slice(0, rng.length));
});

test("the options file is read from configfile_path", async () => {
  const bad = "OPTIONS=nosuchoption\n";
  const [home] = await play([], { ...config, nethackrc: bad });
  const [other] = await play([], { ...config, nethackrc: bad, configfile_path: "/home/zork/.nethackrc" });
  const text = (o) => o.screen.cells.map((r) => r.map((c) => c.ch).join("")).join("\n");
  assert.match(text(home), /\/home\/rodney\/\.nethackrc/);
  assert.match(text(other), /\/home\/zork\/\.nethackrc/);
});

test("datetime is local time in the zone tzOffset gives", async () => {
  // 00:30 on Friday, February 13, 2026, whatever the offset (New York time would make it Thursday)
  const friday = { ...config, datetime: "20260213003000", nethackrc: rc.replace("!autopickup", "!autopickup,!legacy") };
  for (const tzOffset of [-600, 300, 600]) {
    const [, o] = await play([" "], { ...friday, tzOffset });
    assert.match(o.screen.cells[0].map((c) => c.ch).join(""), /Friday the 13th/);
  }
});

test("launch config is checked; an import needs a Livesnap record", async () => {
  await assert.rejects(createSession({ ...config, historyLimit: 0 }), /historyLimit/);
  await assert.rejects(createSession({ ...config, datetime: "2026" }), /datetime/);
  await assert.rejects(importLivesnap({ format: "mazes-phase2-session-3", config }, config), /Livesnap record/);
});

test("export only at a command boundary; calls after the end or close return at once", async () => {
  const { session } = await createSession(config, { storage: new InMemoryStorage() });
  await session.step(" ");
  assert.equal((await session.step("t")).phase, "prompt");
  await assert.rejects(session.exportLivesnap(), /not at a command boundary/);
  await session.step("\x1b");
  const record = await session.exportLivesnap();
  assert.deepEqual(await session.exportLivesnap(), record);
  await session.step("S");
  assert.equal((await session.step("y")).phase, "terminal");
  await assert.rejects(session.exportLivesnap(), /the game has ended/);
  assert.equal((await session.step("s")).phase, "terminal");
  await session.close();
  await session.close();
  await assert.rejects(session.exportLivesnap(), /the session is closed/);
  const imported = await importLivesnap(record, config, { storage: new InMemoryStorage() });
  assert.deepEqual((await imported.session.exportLivesnap()).game.parts.global, record.game.parts.global);
  await imported.session.close();
  await (await importLivesnap(record, config, { storage: new InMemoryStorage() })).session.close();
  const broken = structuredClone(record);
  delete broken.game.parts["level:1"];
  await assert.rejects(importLivesnap(broken, config, { storage: new InMemoryStorage() }));
});

test("calls made before the previous one settles run after it", async () => {
  const keys = [" ", "s", "i", "\x1b"];
  const expected = await play(keys);
  const { session, observation } = await createSession(config, { storage: new InMemoryStorage() });
  const pending = keys.map((k) => session.step(k));
  const record = session.exportLivesnap();
  const closed = session.close();
  assert.deepEqual([observation, ...(await Promise.all(pending))], expected);
  assert.equal((await record).format, "mazes-phase2-session-3");
  await closed;
});

test("a session refuses to go on once another has started; the new one plays as if alone", async () => {
  const keys = [" ", "s", "i", "\x1b"];
  const alone = await play(keys);
  const A = await createSession(config, { storage: new InMemoryStorage() });
  await A.session.step(" ");
  const B = await createSession(config, { storage: new InMemoryStorage() });
  await assert.rejects(A.session.step("s"), /another session has started/);
  await assert.rejects(A.session.exportLivesnap(), /another session has started/);
  const obs = [B.observation];
  for (const key of keys) obs.push(await B.session.step(key));
  assert.deepEqual(obs, alone);
  await A.session.close();
  await B.session.close();
  await assert.rejects(A.session.exportLivesnap(), /the session is closed/);
});
