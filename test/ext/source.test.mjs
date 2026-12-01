// The module tree in memory (js/ext/loader.js): data: URLs with relative imports resolved
// inside the tree, and the async/await keywords blanked so callbacks run to completion.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test } from "node:test";
import assert from "node:assert/strict";
import { rewrite, resolvePath, treeUrl } from "../../js/ext/loader.js";

test("async and await are blanked; strings, templates, regexes and members are not", () => {
  const src = "export async function f(a) { const s = 'await me'; const t = `${await g()} async`; return /await/.test(s) && x.await && (await h(a)); }";
  const out = rewrite(src, (s) => s);
  assert.equal(out.length, src.length);
  assert.ok(!/\basync function/.test(out));
  assert.ok(out.includes("'await me'") && out.includes(" async`") && out.includes("/await/") && out.includes("x.await"));
  assert.equal((out.match(/\bawait\b/g) || []).length, 3); // the string, the regex, the member
});

test("async arrows and methods lose the keyword", () => {
  const out = rewrite("const a = async x => x; const b = async (y) => y; const o = { async m() {} };", (s) => s);
  assert.ok(!/\basync\b/.test(out));
});

test("import specifiers resolve inside the tree", () => {
  assert.equal(resolvePath("levels/a.mjs", "./b.mjs"), "levels/b.mjs");
  assert.equal(resolvePath("levels/a.mjs", "../c.mjs"), "c.mjs");
  assert.equal(resolvePath("a.mjs", "../c.mjs"), null);
  assert.equal(resolvePath("a.mjs", "node:fs"), null);
  const out = rewrite("import { x } from './b.mjs';\nexport * from \"./c.mjs\";", (s) => `[${s}]`);
  assert.ok(out.includes('"[./b.mjs]"') && out.includes('"[./c.mjs]"'));
});

test("a tree loads from memory; outside imports and cycles are refused", async () => {
  const files = {
    "index.mjs": "import { twice } from './lib/twice.mjs';\nexport async function run() { return await twice(21); }",
    "lib/twice.mjs": "export async function twice(n) { return n * 2; }",
  };
  const m = await import(treeUrl("demo", files, "index.mjs"));
  assert.equal(m.run(), 42); // a plain value: no Promise
  assert.throws(() => treeUrl("demo", { "index.mjs": "import 'node:fs';" }, "index.mjs"), /not a file of the module/);
  assert.throws(() => treeUrl("demo", { "a.mjs": "import './b.mjs';", "b.mjs": "import './a.mjs';" }, "a.mjs"), /import cycle/);
});
