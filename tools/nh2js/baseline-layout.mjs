#!/usr/bin/env node
// baseline-layout.mjs [commit] [out.json]: the line layout of the emitted modules at a baseline
// commit (default: the Phase 1 submission, f8a96ad), which the emitter keeps where it can
// (lib/emit.mjs importStatement, lib/printer.mjs hoisted locals), so that a name added to or
// removed from a module changes one line instead of reflowing the lines after it.
//
// Written once (tools/nh2js/baseline-layout.json, committed) and read by every emit, so the
// output depends only on committed inputs. It holds, per emitted module (js/src, js/win, js/sys,
// js/libc/records.js):
//   imports: { "<import path>": ["<names of line 1>", "<names of line 2>", ...] } for each
//            import statement written on several lines (a line's names separated by spaces);
//   line:    { "<import path>": "<names>" } for each import statement written on one line;
//   hoisted: { "<function>": ["<name>", ...] }, the locals the function's hoisted `var` line
//            declares (a function with gotos: lib/printer.mjs bodyText), in order.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const here = path.dirname(new URL(import.meta.url).pathname);
const [commit = "f8a96ad", out = path.join(here, "baseline-layout.json")] = process.argv.slice(2);
const git = (...a) => execFileSync("git", a, { cwd: path.join(here, "../.."), maxBuffer: 1 << 28 }).toString();
const emitted = (p) => /^js\/(src|win|sys)\/.*\.js$/.test(p) || p === "js/libc/records.js";

/** The declared names of a `var a = f(x, y), b = [c, d], e;` list (top-level commas). */
function declaredNames(list) {
  const names = [];
  let depth = 0, start = 0, quote = null;
  const take = (s) => { const m = /^\s*([\w$]+)/.exec(s); if (m) names.push(m[1]); };
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (quote) { if (c === "\\") i++; else if (c === quote) quote = null; continue; }
    if (c === '"' || c === "'" || c === "`") quote = c;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && !depth) { take(list.slice(start, i)); start = i + 1; }
  }
  take(list.slice(start));
  return names;
}

const layout = {};
for (const p of git("ls-tree", "-r", "--name-only", commit, "--", "js").split("\n").filter(emitted)) {
  const text = git("show", `${commit}:${p}`);
  const entry = {};
  for (const m of text.matchAll(/^import \{\n([^}]*)\n\} from "([^"]+)";$/gm)) {
    const lines = m[1].split("\n").map((l) => l.trim().replace(/,$/, "").split(", ").join(" "));
    (entry.imports ??= {})[m[2]] = lines;
  }
  for (const m of text.matchAll(/^import \{ ([^}\n]*) \} from "([^"]+)";$/gm)) {
    (entry.line ??= {})[m[2]] = m[1].split(", ").join(" ");
  }
  let fn = null;
  for (const line of text.split("\n")) {
    const f = /^(?:export )?function ([\w$]+)\(/.exec(line);
    if (f) fn = f[1];
    const h = /^ {4}let \$goto = [^;]*; var (.*);$/.exec(line);
    if (h && fn) (entry.hoisted ??= {})[fn] = declaredNames(h[1]);
  }
  if (Object.keys(entry).length) layout[p.slice(3)] = entry;
}
// one module per line: the file stays readable and diffs by module
const rows = Object.entries(layout).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)}`);
fs.writeFileSync(out, `{\n${rows.join(",\n")}\n}\n`);
console.log(`baseline layout of ${commit}: ${rows.length} modules -> ${out}`);
