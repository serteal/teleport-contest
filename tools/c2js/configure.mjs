// Configuring the prepared NetHack sources: what tools/nh2js needs beyond the patched C.
//
// The NetHack build generates headers (onames.h, pm.h, date.h) and data files (rumors, data,
// engrave, epitaph, oracles, bogusmon).  The game runs Lua 5.4.8 (the tree ships Lua 5.5); its
// sources come from NHJS_LUA_DIR, from the copy kept in the cache by an earlier configure, or
// from lua.org.  Last, the record sizes shown by wizard-mode #stats are measured
// (struct-sizes.mjs).

import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { cacheRoot, envValue, preparedSourceDir } from "./c2js.config.mjs";
import { prepareSource } from "./prepare.mjs";
import { run } from "./run.mjs";
import { applyStructSizes } from "./struct-sizes.mjs";

const luaTree = "lib/lua-5.4.8";
const luaArchive = "https://www.lua.org/ftp/lua-5.4.8.tar.gz";
const keptLua = join(cacheRoot, "lua-5.4.8");

// make targets, from src/ and from dat/
const generatedHeaders = [
  "../src/config.h-t",
  "../src/hack.h-t",
  "../include/onames.h",
  "../include/pm.h",
  "../include/date.h",
];
const headerFlags = ["CC=clang", "CFLAGS=-g -I../include", "SYSCFLAGS=-DLUA_USE_POSIX"];
const dataFiles = ["rumors", "data", "engrave", "epitaph", "oracles", "bogusmon"];

const hasLua = (dir) => dir !== null && existsSync(join(dir, "src/lua.h"));

function copyLua(from, to) {
  mkdirSync(to, { recursive: true });
  run("rsync", ["-a", "--exclude=*.o", "--exclude=*.a", `${from}/`, `${to}/`]);
}

/** Downloads the Lua 5.4.8 sources into lib/ of the tree at `root` (the tree ships Lua 5.5). */
function fetchLua(root) {
  const lib = join(root, "lib");
  mkdirSync(lib, { recursive: true });
  run("sh", ["-c", `curl -fsSL ${luaArchive} | tar -xzf - -C ${lib}`]);
}

/** Puts the Lua sources into the tree at `root`; fetches them only when there is no copy. */
function ensureLuaSource(root) {
  const luaDir = join(root, luaTree);
  const copy = [envValue("NHJS_LUA_DIR"), keptLua].find(hasLua);
  if (copy) copyLua(copy, luaDir);
  else fetchLua(root);
  if (!hasLua(keptLua)) copyLua(luaDir, keptLua);
}

/** Runs the NetHack build steps that generate headers and data files in the tree at `root`. */
function generateBuildFiles(root) {
  run("sh", ["sys/unix/setup.sh", "sys/unix/hints/linux-minimal"], { cwd: root });
  ensureLuaSource(root);
  run("make", ["-C", "src", ...generatedHeaders, ...headerFlags], { cwd: root });
  run("make", ["-C", "dat", ...dataFiles], { cwd: root });
}

/** Prepares the source tree from pristine sources, then configures it. */
export function configureSource() {
  run("clang", ["--version"], { capture: true });
  prepareSource();
  generateBuildFiles(preparedSourceDir);
  applyStructSizes(preparedSourceDir);
  console.log(`configured ${preparedSourceDir}`);
}
