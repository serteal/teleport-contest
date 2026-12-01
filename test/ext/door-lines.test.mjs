// door_message's lines, checked against NetHack's own source: every message line printed at a
// door site API.md's door_message cites (lock.c, dokick.c, dig.c, zap.c, monmove.c, and
// b_trapped() in trap.c) is read from the C source, its format filled in with each value its
// arguments can take there, and must be recognised by ext/host.js DOOR_LINES, with
// the action it reports.  The C sources are nethack-c/upstream, the reference checkpoint the
// spec's line numbers name.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import "../../js/jsmain.js";
import { loadMachine } from "../../js/host/game.js";

// ext/host.js reads the game's tables when it loads: the machine first
await loadMachine();
const { DOOR_LINES: ACTIONS } = await import("../../js/ext/host.js");

const root = new URL("../../", import.meta.url);
const src = new URL("nethack-c/upstream/src/", root);
const api = readFileSync(new URL("phase2/extensions/API.md", root), "utf8");

// the cited sites: [file, first line, last line] from the door_message paragraph's links, up
// to its "Not hooked" list
function citedSites() {
  const start = api.indexOf("**`door_message`**");
  const para = api.slice(start, api.indexOf("Not hooked", start));
  const sites = [];
  for (const m of para.matchAll(/\]\([^)]*src\/([a-z_]+\.c)#L(\d+)(?:-L(\d+))?\)/g)) sites.push([m[1], +m[2], +(m[3] ?? m[2])]);
  return sites;
}

// message functions and what they put before their format
const PREFIX = { pline: "", pline1: "", pline_mon: "", You: "You ", You1: "You ", Your: "Your ", You_hear: "You hear ",
  You_hear1: "You hear ", You_see: "You see ", You_feel: "You feel ", You_cant: "You can't ", pline_The: "The " };
const CALL = new RegExp(`\\b(${Object.keys(PREFIX).join("|")})\\(`, "g");

// the argument list of the call whose "(" is at text[open]: top-level arguments as source text
function argsAt(text, open) {
  const args = [];
  let depth = 0, from = open + 1, inStr = false;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (inStr) { if (c === "\\") i++; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "(") depth++;
    else if (c === "/" && text[i + 1] === "*") i = text.indexOf("*/", i) + 1; // a comment, kept out below
    else if (c === ")" && --depth === 0) { args.push(uncomment(text.slice(from, i))); args.close = i; return args; }
    else if (c === "," && depth === 1) { args.push(uncomment(text.slice(from, i))); from = i + 1; }
  }
  throw new Error("unbalanced call");
}

// an argument's source text without its comments, its spacing outside strings made single
const uncomment = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").split(/("(?:[^"\\]|\\.)*")/)
  .map((part, i) => (i % 2 ? part : part.replace(/\s+/g, " "))).join("").trim();
const literals = (expr) => [...expr.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, "$1"));

// the values an argument expression can have at a site of `lines` (the file) near line `at`
function values(expr, lines, at) {
  if (/^"/.test(expr)) return [literals(expr).join("")];
  if (/\?/.test(expr) && literals(expr).length) return literals(expr); // cond ? "a" : "b"
  if (EXPRESSIONS[expr]) return EXPRESSIONS[expr];
  if (/^[a-z_]+$/.test(expr)) { // a variable: the strings assigned to it before the site, in its function
    const out = [];
    for (let i = at - 1; i >= Math.max(0, at - 160) && !/^[a-z_]+\(/.test(lines[i]); i--) {
      const assign = new RegExp(`\\b${expr}\\s*=\\s*(.*)`).exec(lines[i]);
      if (assign) {
        const rhs = assign[1].endsWith(";") ? assign[1] : assign[1] + lines[i + 1];
        const via = /^([a-z_]+);/.exec(rhs); // digtxt = digbuf: what Sprintf wrote there
        if (via) for (let j = i; j >= i - 10; j--) { const s = new RegExp(`Sprintf\\(${via[1]},\\s*(.*)`).exec(lines[j]); if (s) out.push(...expand(literals(s[1] + lines[j + 1])[0], [lines[j + 1].split(",").at(-1).replace(/\);$/, "").trim()], lines, j)); }
        else out.push(...literals(rhs.split(";")[0]));
      }
      const decl = new RegExp(`\\*${expr}\\s*=\\s*("[^"]*")`).exec(lines[i]);
      if (decl) out.push(...literals(decl[1]));
    }
    if (out.length) return out;
  }
  throw new Error(`no values for ${expr}`);
}
// arguments that are calls: what they return at these sites (a door, never a box)
const EXPRESSIONS = {
  "lock_action()": ["unlocking the door", "locking the door", "picking the lock"],
  "Monnam(mtmp)": ["The hill orc", "It"],
  "YMonnam(mtmp)": ["The fog cloud", "Your fog cloud"],
  "The(item)": ["The door"],
  "what": ["door"], // (lock.c picklock(): "chest" or "box" for a box)
  "zapverb": ["blast", "bolt", "spell"],
  "simpleonames(uwep)": ["pick-axe"],
};

function expand(format, args, lines, at) {
  let outs = [format];
  for (const a of args) {
    const vs = values(a, lines, at);
    outs = outs.flatMap((o) => vs.map((v) => o.replace(/%s/, v)));
  }
  return outs;
}

// the lines printed by the message calls that start on lines first..last of file
function linesAt(file, first, last) {
  const text = readFileSync(new URL(file, src), "utf8");
  const lines = text.split("\n");
  const lineStart = [0];
  for (const l of lines) lineStart.push(lineStart.at(-1) + l.length + 1);
  const out = [];
  for (const m of text.matchAll(CALL)) {
    const line = lineStart.findLastIndex((s) => s <= m.index) + 1;
    const name = m[1];
    let args = argsAt(text, m.index + name.length);
    const end = lineStart.findLastIndex((s) => s <= args.close) + 1; // (a call cited by a later line of it)
    if (end < first || line > last) continue;
    if (name === "pline_mon") args = args.slice(1); // (its monster)
    const [fmt, ...rest] = args;
    const formats = /^"/.test(fmt) ? [literals(fmt).join("")] : values(fmt, lines, line - 1);
    for (const f of formats) for (const t of expand(f, rest, lines, line - 1)) out.push({ at: `${file}:${line}`, text: PREFIX[name] + t });
  }
  return out;
}

// lines in the cited ranges that are not door lines (the same message call prints them for a
// wall or a box), each with why
const NOT_DOOR = {
  "You make an opening in the wall.": "dig.c's digtxt for a wall",
  "You succeed in cutting away some rock.": "dig.c's digtxt for rock",
  "You cut down the tree.": "dig.c's digtxt for a tree",
  "The boulder falls apart.": "dig.c's digtxt for a boulder",
  "The statue shatters.": "dig.c's digtxt for a statue",
};

test("every door line at a cited site is one of the templates", { skip: !existsSync(src) && "no C sources" }, () => {
  const sites = citedSites();
  assert.ok(sites.length >= 35, "the door_message paragraph cites its sites");
  // the sites named without a line: b_trapped(), and the sense and hear lines after zap.c:5522
  const extra = [["trap.c", ...rangeOf("trap.c", /^b_trapped\(/)], ["zap.c", 5522, 5528]];
  const all = [...sites, ...extra].flatMap(([f, a, b]) => linesAt(f, a, b));
  assert.ok(all.length >= 60, `${all.length} lines`);
  if (process.env.SHOW) for (const l of all) console.log(l.at, l.text);
  const unknown = all.filter(({ text }) => !NOT_DOOR[text] && !ACTIONS.some(([, re]) => re.test(text)));
  assert.deepEqual(unknown, []);
});

test("the templates give each line its action", () => {
  const action = (text) => ACTIONS.find(([, re]) => re.test(text))?.[0];
  const cases = {
    "This doorway has no door.": "is_doorway", "This door is locked.": "is_locked", "The door opens.": "opened",
    "You succeed in picking the lock.": "picked", "You give up your attempt at locking the door.": "gave_up",
    "KABOOM!!  The door was booby-trapped!": "trapped", "KABOOM!!  You see a door explode.": "exploded",
    "Thwack!!": "resisted", "As you kick the door, it crashes open!": "crashed_open", "The door is razed!": "razed",
    "The hill orc oozes under the door.": "oozed", "It smashes down a door.": "crashed_open",
    "You break through the door with your pick-axe.": "broken", "The door absorbs your bolt!": "absorbed",
    "You hear a deep cracking sound.": "shattered", "You smell smoke.": "burned",
  };
  for (const [text, want] of Object.entries(cases)) assert.equal(action(text), want, text);
});

// [first, last] line of the C function starting at the line matching re
function rangeOf(file, re) {
  const lines = readFileSync(new URL(file, src), "utf8").split("\n");
  const first = lines.findIndex((l) => re.test(l)) + 1;
  const last = lines.findIndex((l, i) => i >= first && l === "}") + 1;
  return [first, last];
}
