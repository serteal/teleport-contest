// The kit's worked example (phase2/example), played whole as phase2/run-example.mjs plays it
// through the adapter (the adapter's defaults, tzOffset 0 and historyLimit 100, given here): every random call and every screen (animation frames
// included) of its four games is the reference's.  It is the only recording of the reference
// with Quendor in it, so what it reaches of the extension interface (host.trace: the operations
// with their arguments, the hook events with their payloads) is pinned by it; this test also
// asserts that it still reaches each of them, so a change that stops it doing so is named.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import "../../phase2-adapter.mjs"; // (binds the Livesnap kit)
import { openSession, openImportedSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";
import { noteCoverage } from "./play.mjs";

const kit = new URL("../../phase2/", import.meta.url);
// the kit's own screen comparison (phase2/run-example.mjs, which lets a #version line's build
// details differ), loaded as a module
const runner = await import("data:text/javascript;base64," + Buffer.from(readFileSync(new URL("run-example.mjs", kit), "utf8")
  .replace(/await main\(\)[\s\S]*$/, "").replace("new URL('./', import.meta.url)", JSON.stringify(kit.href))
  .concat("\nexport { screensEqual };\n")).toString("base64"));
const example = JSON.parse(readFileSync(new URL("example/session.json", kit), "utf8"));
const record = (name) => JSON.parse(readFileSync(new URL(`example/${name}`, kit), "utf8"));
function moduleOf({ id, entry, source }) {
  const files = {};
  const walk = (dir, prefix) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(new URL(`${e.name}/`, dir), `${prefix}${e.name}/`);
      else if (e.name.endsWith(".mjs") || `${prefix}${e.name}` === "module.json") files[`${prefix}${e.name}`] = readFileSync(new URL(e.name, dir), "utf8");
    }
  };
  walk(new URL(source, kit), "");
  return { id, entry, files };
}

const reached = new Map(); // name -> the shapes of its arguments (an operation) or payload (an event)
const shape = (v) => (v === null ? "null" : Array.isArray(v) ? `[${v.map(shape)}]` : typeof v === "object"
  ? `{${Object.keys(v).sort().map((k) => `${k}:${shape(v[k])}`)}}` : typeof v === "function" ? "fn" : typeof v);
after(() => noteCoverage(new Set(reached.keys())));

test("the worked example: the reference's random calls and screens, start to end", async () => {
  const storage = new InMemoryStorage(), rng = [], screens = [];
  for (const segment of example.segments) {
    const saved = segment.load && record(segment.load.record);
    const config = segment.config ?? saved.config;
    const launch = { tzOffset: 0, historyLimit: 100, ...config, ...(config.jsModules && { jsModules: config.jsModules.map((m) => (m.files ? m : moduleOf(m))) }) };
    const { session, observation } = saved
      ? await openImportedSession(launch, new InMemoryStorage(), saved)
      : await openSession(launch, storage);
    if (session.extensionHost) session.extensionHost.trace = (name, args) => {
      if (!reached.has(name)) reached.set(name, new Set());
      reached.get(name).add(shape(args));
    };
    for (let o = observation, k = 0; ; o = await session.step(segment.keys[k++])) {
      rng.push(...o.rng);
      screens.push(...o.animationFrames, o.screen);
      if (k === segment.keys.length) break;
    }
    session.close();
  }
  assert.deepEqual(rng, example.reference.rng);
  assert.equal(screens.length, example.reference.screens.length);
  screens.forEach((s, i) => assert.ok(runner.screensEqual(s, example.reference.screens[i]), `screen ${i}`));
  // what of the interface it reaches once the game is open (the trace is set then): its Mirror
  // Box level built, a lever pulled (the box's slide), a Guardian's throw (hurtle), the box
  // shoving a monster aside
  for (const n of ["on", "state.get", "state.set", "rn2", "hero", "pline", "yn", "step", "shove", "hurtle", "monsterAt",
    "objects_at", "monster.current", "map.getmap", "map.reflect", "map.unreflect", "map.permuteRectangles", "selection.area",
    "des.level_init", "des.level_flags", "des.map", "des.map_description", "des.region", "des.door", "des.stair",
    "des.teleport_region", "des.levregion", "des.exclusion", "des.monster", "des.object", "des.non_diggable", "des.non_passwall",
    "on:cmd_before", "on:hero_step", "on:end_turn", "on:level_leave", "on:level_travel"]) assert.ok(reached.has(n), n);
  // with the arguments and payloads the reference saw
  const all = (n, re) => assert.ok([...reached.get(n)].every((s) => re.test(s)), `${n}: ${[...reached.get(n)]}`);
  const RECT = "\\{height:number,width:number,x:number,y:number\\}";
  all("map.permuteRectangles", new RegExp(`^\\[\\[${RECT}(,${RECT})+\\],\\[number(,number)+\\],\\{(animationWeights:\\[number,number,number,number,number\\]|animationStep:number)\\}\\]$`));
  all("on:hero_step", /^\{from:\{x:number,y:number\},level:string,to:\{x:number,y:number\}\}$/);
  all("on:end_turn", /^\{timeSpent:boolean\}$/);
  all("on:level_travel", /^\{from:\{dlevel:number,dnum:number\},new_level:boolean,to:\{dlevel:number,dnum:number,x:number,y:number\}\}$/);
  for (const n of ["shove", "step", "hurtle", "map.reflect", "map.unreflect", "map.getmap", "monsterAt", "objects_at"]) all(n, /^\[number(,number)*\]$/);
});
