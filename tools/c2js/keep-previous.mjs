// Keeping the previous reference's text where an upstream change cannot be observed in this build.
//
// tools/c2js/patches/previous.mjs lists, per source file, the whole file or the functions whose
// text is taken from the previous reference commit (an ancestor of nethack-c/upstream) instead of
// the current one, each with the reason the change makes no difference to this build (the tty
// port, started as `nethack -u <name>`).  A kept function is the definition from its return type
// line through the closing `}` in column 0.  Besides:
//   drop        functions nothing in the build calls (preparation stops if something does);
//   edits       { find, replace } putting back previous text outside functions (a header's
//               definitions, a file's declarations);
//   renames     identifiers upstream renamed, given their previous names everywhere in the
//               sources (the previous name must be unused upstream);
//   luaComments the comment-only lines of the Lua data files, which the game reads as empty
//               lines (js/dat/index.js): a reworded one gets its previous text, a new one is
//               left empty.
//
// It runs after nethack-c/patches and before the port patches.  A recorder patch must never be
// undone by it: the text it replaces has to be the pristine upstream text, or preparation stops.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyEdits } from "./apply-patches.mjs";
import { upstreamDir } from "./c2js.config.mjs";
import { luaCommentLines } from "../nh2js/lib/dat.mjs";
import { run } from "./run.mjs";

/** The text of `file` at `commit` of nethack-c/upstream ("" when the file is new since). */
function textAt(commit, file) {
  try {
    run("git", ["cat-file", "-e", commit], { cwd: upstreamDir, capture: true });
  } catch {
    throw new Error(`nethack-c/upstream lacks commit ${commit}; fetch the full submodule history`);
  }
  try {
    return run("git", ["show", `${commit}:${file}`], { cwd: upstreamDir, capture: true });
  } catch {
    return "";
  }
}

/** [start, end) line range of the definition of function `name` in `lines`, or null. */
export function functionRange(lines, name) {
  // the name in column 0 (or after its return type on the same line), and a body, not a `;`
  const head = new RegExp(`^(?:[A-Za-z_][\\w \\t*]*[ \\t*])?${name}\\(`);
  const isDefinition = (i) => {
    for (let j = i; j < lines.length; j++) {
      if (/^\{|\{\s*$/.test(lines[j])) return true;
      if (/;\s*(\/\*.*\*\/\s*)?$/.test(lines[j])) return false;
    }
    return false;
  };
  const at = lines.flatMap((l, i) => (head.test(l) && isDefinition(i) ? [i] : []));
  if (at.length !== 1) return null;
  let start = at[0];
  // the return type (and storage class) lines just before the name
  while (start > 0 && lines[start - 1].trim() && !/[;}]\s*$|\*\/\s*$|^#/.test(lines[start - 1])) start--;
  let end = at[0];
  while (end < lines.length && lines[end] !== "}") end++;
  if (end === lines.length) return null;
  return [start, end + 1];
}

function splice(text, name, from, where) {
  const lines = text.split("\n"), old = from.split("\n");
  const r = functionRange(lines, name), o = functionRange(old, name);
  if (!r || !o) throw new Error(`${where}: no single definition of ${name}()`);
  lines.splice(r[0], r[1] - r[0], ...old.slice(o[0], o[1]));
  return lines.join("\n");
}

const SOURCE_DIRS = ["include", "src", "win/tty", "sys/share", "sys/unix"];

/** A line of the tree using `name` other than a declaration (`text` stands for file `self`). */
function uses(root, name, self, text) {
  const word = new RegExp(`\\b${name}\\b`), decl = /^\s*(extern|staticfn|static)\b.*\)[^;]*;/;
  for (const d of SOURCE_DIRS) {
    for (const f of readdirSync(join(root, d)).filter((x) => /\.[ch]$/.test(x))) {
      const path = join(root, d, f), t = path === self ? text : readFileSync(path, "utf8");
      const line = t.split("\n").find((l) => word.test(l) && !decl.test(l));
      if (line) return `${d}/${f}: ${line.trim()}`;
    }
  }
  return null;
}

/** Gives each identifier of `renames` ({ current: previous }) its previous name in the tree. */
function renameBack(root, renames) {
  const files = SOURCE_DIRS.flatMap((d) =>
    readdirSync(join(root, d)).filter((f) => /\.[ch]$/.test(f)).map((f) => join(root, d, f)));
  const texts = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));
  for (const [cur, prev] of Object.entries(renames)) {
    const was = new RegExp(`\\b${prev}\\b`), now = new RegExp(`\\b${cur}\\b`, "g");
    for (const [f, t] of texts) {
      const upstream = join(upstreamDir, f.slice(root.length + 1));
      if (existsSync(upstream) && was.test(readFileSync(upstream, "utf8"))) {
        throw new Error(`renames: ${prev} is a name upstream (${upstream})`);
      }
      texts.set(f, t.replace(now, prev));
    }
  }
  for (const [f, t] of texts) if (t !== readFileSync(f, "utf8")) writeFileSync(f, t);
}

/**
 * The current line of `b` each previous line of `a` became: the longest common subsequence of
 * the lines, and between two of its lines the lines in order ([i, j] pairs; a current line with
 * no pair is new).
 */
function replacedLines(a, b) {
  const n = a.length, m = b.length, w = m + 1, len = new Uint32Array((n + 1) * w);
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      len[i * w + j] = a[i] === b[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
  const pairs = [];
  let i = 0, j = 0, gi = 0, gj = 0;
  const gap = () => { for (let k = 0; gi + k < i && gj + k < j; k++) pairs.push([gi + k, gj + k]); };
  while (i < n && j < m) {
    if (a[i] === b[j]) { gap(); pairs.push([i, j]); i++; j++; gi = i; gj = j; }
    else if (len[(i + 1) * w + j] >= len[i * w + j + 1]) i++;
    else j++;
  }
  i = n; j = m; gap();
  return pairs;
}

/** Comment-only lines of the Lua data files: reworded ones get their previous text, new ones none. */
function keepLuaComments(root, commit) {
  const dir = join(root, "dat");
  for (const name of readdirSync(dir).filter((f) => f.endsWith(".lua"))) {
    const path = join(dir, name), cur = readFileSync(path, "latin1");
    const old = textAt(commit, `dat/${name}`);
    if (!old || old === cur) continue;
    const a = old.split("\n"), b = cur.split("\n");
    const ca = luaCommentLines(Buffer.from(old, "latin1")), cb = luaCommentLines(Buffer.from(cur, "latin1"));
    const was = new Map(replacedLines(a, b).map(([i, j]) => [j, i]));
    for (const j of cb) {
      const i = was.get(j);
      if (b[j].includes("$NHDT-") || a[i] === b[j]) continue;
      b[j] = i !== undefined && ca.has(i) ? a[i] : "";
    }
    writeFileSync(path, b.join("\n"), "latin1");
  }
}

/** Applies tools/c2js/patches/previous.mjs to the prepared tree at `root`. */
export function keepPrevious(root, { commit, renames = {}, luaComments = false, entries }) {
  if (luaComments) keepLuaComments(root, commit);
  for (const { file, whole, functions = [], drop = [], edits = [], why } of entries) {
    const path = join(root, file);
    const prepared = readFileSync(path, "utf8"), pristine = readFileSync(join(upstreamDir, file), "utf8");
    const old = textAt(commit, file);
    const where = `${file} ("${why}")`;
    if (whole) {
      if (!old) throw new Error(`${where}: the file is new since ${commit}`);
      if (prepared !== pristine) throw new Error(`${where}: a recorder patch changes this file`);
      writeFileSync(path, old);
      continue;
    }
    let text = prepared;
    for (const name of functions) {
      const a = functionRange(prepared.split("\n"), name), b = functionRange(pristine.split("\n"), name);
      const body = (t, r) => t.split("\n").slice(r[0], r[1]).join("\n");
      if (!a || !b || body(prepared, a) !== body(pristine, b)) {
        throw new Error(`${where}: ${name}() is not the pristine upstream text`);
      }
      text = splice(text, name, old, where);
    }
    for (const name of drop) {
      const lines = text.split("\n"), r = functionRange(lines, name);
      if (!r) throw new Error(`${where}: no single definition of ${name}()`);
      lines.splice(r[0], r[1] - r[0]);
      text = lines.join("\n");
      const use = uses(root, name, path, text);
      if (use) throw new Error(`${where}: ${name}() is still used (${use})`);
    }
    if (edits.length) text = applyEdits(text, { why, edits }, file);
    writeFileSync(path, text);
  }
  renameBack(root, renames);
}
