// test/ext/play.mjs - Quendor played from a script, for the mechanics tests.
//
// A script is a list of keys and of steps that choose keys from the game as it is:
//   "x"                          a key
//   (ctx) => [...]               keys (or steps) chosen now
//   until(cond, keys, max)       keys again until cond(ctx) holds (at most max times)
//   look(f)                      f(ctx) noted now (played.looks), between keys
//   inCommand(f, key = "s")      f(ctx) run inside the command `key` starts (by the probe
//                                module's cmd_before listener, after Quendor's): the way a
//                                test sets up the module's own state (ctx.setState) as play would;
//                                f must give the same result if run again: the session plays
//                                a move again from its first key for each key of it
// --More-- is answered with a space as it comes, debug mode's "Die?" with n.  play() returns what the game showed: each
// key's observation and top line, the operations and hooks the module reached (host.trace),
// and the expanded keys, which replay() plays again with an undo and an undo/redo inserted at
// command boundaries and a Livesnap export and import between some, to show the game the
// same at every key of the script.
import { readFileSync, readdirSync, appendFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import "../../phase2-adapter.mjs"; // (binds the Livesnap kit)
import { openSession, openImportedSession } from "../../js/phase2/session.js";
import { InMemoryStorage } from "../../js/storage.js";

const kit = new URL("../../phase2/extensions/quendor/", import.meta.url);
const files = { "module.json": readFileSync(new URL("module.json", kit), "utf8"), "index.mjs": readFileSync(new URL("index.mjs", kit), "utf8") };
for (const f of readdirSync(new URL("levels/", kit))) files[`levels/${f}`] = readFileSync(new URL(`levels/${f}`, kit), "utf8");
export const quendor = { id: "quendor", entry: "index.mjs", files };
/** Quendor's own source, for the lines and squares a test expects. */
export const level = (name) => import(new URL(`levels/${name}.mjs`, kit));

// runs a test's function inside the next command (after Quendor's cmd_before listeners)
const probe = {
  id: "probe", entry: "index.mjs",
  files: {
    "module.json": JSON.stringify({ id: "probe", version: 1, name: "Probe", description: "", defaultEnabled: false, entry: "index.mjs" }),
    "index.mjs": `export function install(api) {
  globalThis.__play = { next: null };
  api.on("cmd_before", () => { globalThis.__play.next?.(); return true; });
}`,
  },
};

export const configOf = ({ role = "Valkyrie", align = "neutral", rc = "" } = {}) => ({
  seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, jsModules: [quendor, probe],
  nethackrc: `OPTIONS=name:Wizard,role:${role},race:human,gender:female,align:${align}\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\nOPTIONS=suppress_alert:3.4.3\nOPTIONS=mods:quendor probe\n${rc}`,
});

export const START = (letter) => [" ", "\x16", "?", "\n", ">", letter]; // ^V to branch level `letter`
export const wish = (what) => ["\x17", ...what, "\n"];
export const ext = (name) => ["#", ...name, "\n"];
export const STRONG = ext("levelchange").concat(["3", "0", "\n"]);
export const until = (cond, keys, max = 60) => ({ until: cond, keys: [].concat(keys), max });
export const inCommand = (f, key = "s") => ({ inCommand: f, key });
export const look = (f) => ({ look: f });
// ^T to (x, y): the cursor starts on the hero
export const tele = (x, y) => (c) => {
  const [hx, hy] = c.hero();
  const k = ["\x14", " ", " "];
  let dx = x - hx, dy = y - hy;
  while (Math.abs(dx) >= 8) { k.push(dx > 0 ? "L" : "H"); dx -= 8 * Math.sign(dx); }
  while (dx) { k.push(dx > 0 ? "l" : "h"); dx -= Math.sign(dx); }
  while (Math.abs(dy) >= 8) { k.push(dy > 0 ? "J" : "K"); dy -= 8 * Math.sign(dy); }
  while (dy) { k.push(dy > 0 ? "j" : "k"); dy -= Math.sign(dy); }
  return [...k, "."];
};

const text = (o) => o.screen.cells.map((r) => r.map((c) => c.ch).join("").trimEnd());
const same = (a, b) => isDeepStrictEqual([a.phase, a.turn, a.screen, a.rng, a.animationFrames], [b.phase, b.turn, b.screen, b.rng, b.animationFrames]);

/** The game's modules seen from a test: hero square, module state, the map. */
async function context(session) {
  const { u } = await import("../../js/src/decl.js");
  const { levl } = await import("../../js/src/rm.h.macros.js");
  const host = session.extensionHost;
  return {
    host,
    hero: () => [u.ux, u.uy],
    state: (k) => host.states.get("quendor", k),
    setState: (k, v) => host.states.set("quendor", k, v),
    lev: (x, y) => levl()[x][y],
    api: () => host.game.modules[0].api,
  };
}

/** Play `script` (options: role, align, rc): { obs, lines, reached, keys, ctx, session }. */
export async function play(script, options = {}) {
  const { session } = await openSession(configOf(options), new InMemoryStorage());
  const ctx = await context(session);
  const reached = new Set();
  session.extensionHost.trace = (n) => reached.add(n);
  const obs = [], lines = [], keys = [], looks = [];
  const queue = [...script];
  const step = async (key, fn) => {
    if (fn) globalThis.__play.next = () => fn(ctx);
    const o = await session.step(key);
    if (o.phase === "command") globalThis.__play.next = null; // (kept while the move goes on)
    if (session.error ?? session.extensionHost.errors[0]) throw session.error ?? session.extensionHost.errors[0];
    obs.push(o);
    lines.push(text(o)[0].trim());
    keys.push({ key, fn });
    return o;
  };
  while (queue.length) {
    const k = queue.shift();
    if (typeof k === "function") { queue.unshift(...k(ctx)); continue; }
    if (k?.look) { looks.push(k.look(ctx)); continue; }
    if (k?.until) {
      if (!k.until(ctx) && k.max-- > 0) queue.unshift(...k.keys, k);
      else if (!k.until(ctx)) throw Object.assign(new Error(`until() gave up before ${k.keys}`), { played: { obs, lines, looks, reached, keys, ctx, session } });
      continue;
    }
    const o = await step(k?.inCommand ? k.key : k, k?.inCommand);
    // answer --More-- as it comes, and keep the hero alive (debug mode asks)
    if (text(o).some((l) => l.includes("--More--"))) queue.unshift(" ");
    else if (text(o)[0].startsWith("Die? [yn]")) queue.unshift("n");
  }
  return { obs, lines, looks, reached, keys, ctx, session, saw: (re) => lines.some((l) => re.test(l)) };
}

/**
 * The keys of a played script again, with at alternate command boundaries a search taken
 * back (s, ^Z) or the last command taken back and done again (^Z, #redo), and a Livesnap
 * round trip (export, import into a fresh game) every `tripEvery` boundaries: the first key
 * whose observation differs from the straight game's, or null.
 */
export async function replay(played, options = {}, { tripEvery = 4, from = 6, undo = true, trip = true } = {}) {
  const config = configOf(options);
  let { session } = await openSession(config, new InMemoryStorage());
  let boundaries = 0, fnMove = false;
  for (let i = 0; i < played.keys.length; i++) {
    const { key, fn } = played.keys[i];
    if (fn) { const ctx = await context(session); globalThis.__play.next = () => fn(ctx); }
    const o = await session.step(key);
    if (o.phase === "command") globalThis.__play.next = null;
    const error = session.error ?? session.extensionHost.errors[0];
    if (error) return `key ${i}: ${error.stack}`;
    if (!same(o, played.obs[i])) {
      const a = text(o), b = text(played.obs[i]), row = a.findIndex((l, y) => l !== b[y]);
      return `key ${i} (${JSON.stringify(key)}), boundary ${boundaries}: row ${row} ${JSON.stringify(a[row])} / ${JSON.stringify(b[row])}; rng ${o.rng.length} / ${played.obs[i].rng.length}`;
    }
    if (fn) fnMove = true;
    if (o.phase !== "command") continue;
    // (not around a move a test set up: a redo plays it again without the test's function)
    const setUp = fnMove || played.keys[i + 1]?.fn;
    fnMove = false;
    // (nor after a prefix key, m or F, which waits for its command at the prompt)
    if (i < from || setUp || key === "m" || key === "F") continue;
    boundaries++;
    const hp = Number(/HP:(-?\d+)/.exec(text(o)[23])?.[1] ?? 99);
    if (undo && hp >= 8) {
      // the inserted search played to its end (its --More--s answered), then taken back
      const finish = async (o) => {
        for (let n = 0; n < 10 && o.phase !== "command" && text(o).some((l) => l.includes("--More--")); n++) o = await session.step(" ");
        return o;
      };
      if (boundaries % 2) {
        if ((await finish(await session.step("s"))).phase === "command") await session.step("\x1a");
      } else if ((await session.step("\x1a")).phase === "command") {
        for (const k of ["#", "r", "e", "d", "o", "\n"]) await session.step(k);
      }
    }
    if (trip && boundaries % tripEvery === 0) {
      const record = JSON.parse(JSON.stringify(await session.exportLivesnap()));
      session.close();
      ({ session } = await openImportedSession(config, new InMemoryStorage(), record));
    }
  }
  session.close();
  return null;
}

/** With COVERAGE_FILE set, the names in `reached` (host.trace's) are added to it, one a line. */
export function noteCoverage(reached) {
  if (process.env.COVERAGE_FILE) appendFileSync(process.env.COVERAGE_FILE, [...reached].map((n) => `${n}\n`).join(""));
}
