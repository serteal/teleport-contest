// test/ext/probe.mjs - a small module for tests that call the api directly: it declares three
// monster types (one walks, one flies, one swims), keeps every event it is told in a list, runs
// a test's function inside the next command (`inCommand`), and hands its api to the test
// (globalThis.__probe).  A game is opened with it on the first dungeon level, in debug mode.
import { openSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";

const index = `
export const content = { namespace: "probe", monsters: [
  { id: "probe:walker", like: "jackal" }, { id: "probe:flyer", like: "giant bat" }, { id: "probe:swimmer", like: "giant eel" }] };
export function install(api) {
  const heard = [];
  const probe = globalThis.__probe = { api, heard, onCommand: null };
  for (const event of ["hero_attack_monster", "attack_monster", "level_travel", "end_turn"]) {
    api.on(event, (payload) => { heard.push([event, payload]); });
  }
  // a test's work inside the next command (api calls between commands are not part of the game)
  api.on("cmd_before", (command) => {
    const f = probe.onCommand;
    probe.onCommand = null;
    return f ? f(command) : true;
  });
}`;

export const probeModule = {
  id: "probe", entry: "index.mjs",
  files: {
    "module.json": JSON.stringify({ id: "probe", version: 1, name: "Probe", description: "", defaultEnabled: true, entry: "index.mjs" }),
    "index.mjs": index,
  },
};

/** A game with the probe module: { session, api, heard, step(keys) }. */
export async function probeGame(rc = "") {
  const config = {
    seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, jsModules: [probeModule],
    nethackrc: `OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\n${rc}`,
  };
  const { session } = await openSession(config, new InMemoryStorage());
  let o = await session.step(" ");
  while (o.phase !== "command") o = await session.step(" ");
  const { api, heard } = globalThis.__probe;
  const step = async (keys) => {
    for (const k of keys) o = await session.step(k);
    return o;
  };
  // f(api) run by the module at the start of the command `keys` give
  const inCommand = async (f, keys = ["s"]) => {
    let out;
    globalThis.__probe.onCommand = () => ((out = f(globalThis.__probe.api)), true);
    await step(keys);
    return out;
  };
  return { session, api, heard, step, inCommand };
}
