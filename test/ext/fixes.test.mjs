// Operations that once named a C macro alias as a struct field (`lv.doormask`, `t.teledest`,
// `lv.wall_info`, `obj.ocontainer`: undefined in JS, so nothing happened) and other fixes of the
// host's own rules, each called directly through the probe module's api on the first level.
import "./strict-views.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import { probeGame } from "./probe.mjs";
import { loadMachine } from "../../js/host/game.js";

await loadMachine(); // (the game's modules below read its memory when they load)

const { levl } = await import("../../js/src/rm.h.macros.js");
const rm = await import("../../js/src/rm.h.js");
const { u } = await import("../../js/src/decl.js");
const { t_at } = await import("../../js/src/trap.js");
const { mksobj, add_to_container, weight } = await import("../../js/src/mkobj.js");
const { SACK, ROCK } = await import("../../js/src/objects.h.js");
const { ROLLING_BOULDER_TRAP, PIT } = await import("../../js/src/trap.h.js");
const { schedule_goto } = await import("../../js/src/do.js");
const { onStack } = await import("../../js/ext/content.js");
const { locate } = await import("../../js/ext/api.js");
const { stack_struct } = await import("../../js/rt/locals.js");
const { struct_d_level } = await import("../../js/src/dungeon.h.js");
const { UTOTYPE_NONE } = await import("../../js/src/you.h.js");

// a w x h block of solid stone, away from the hero
function stoneBlock(w, h) {
  for (let y0 = 1; y0 + h < 20; y0++) for (let x0 = 2; x0 + w < 78; x0++) {
    let ok = Math.abs(x0 - u.ux) > w + 2 || Math.abs(y0 - u.uy) > h + 2;
    for (let x = x0 - 1; ok && x <= x0 + w; x++) for (let y = y0 - 1; ok && y <= y0 + h; y++) ok = levl()[x][y].typ === rm.STONE;
    if (ok) return [x0, y0];
  }
  throw new Error("no stone block");
}

test("setStructure sets the door's state (doormask is levl flags)", async () => {
  const { session, api } = await probeGame();
  const [x, y] = stoneBlock(1, 1);
  assert.equal(api.map.setTerrain(x, y, "floor"), true);
  for (const [kind, mask, flag] of [["closed door", rm.D_CLOSED, "closed"], ["locked door", rm.D_LOCKED, "locked"], ["open door", rm.D_ISOPEN, "isopen"]]) {
    assert.equal(api.map.setStructure(x, y, kind), true, kind);
    assert.equal(levl()[x][y].typ, rm.DOOR);
    assert.equal(levl()[x][y].flags, mask);
    assert.equal(api.map.getmap(x, y).flags[flag], true);
    assert.equal(api.map.setStructure(x, y, kind), false, `${kind} again: unchanged`);
  }
  session.close();
});

test("reveal clears a secret door's wall_info and skips undiggable stone", async () => {
  const { session, api } = await probeGame();
  const [x, y] = stoneBlock(3, 1);
  api.map.setTerrain(x, y, "floor");
  api.map.setStructure(x, y, "secret door");
  levl()[x][y].flags = rm.D_LOCKED; // what a level's secret door may carry
  levl()[x + 2][y].flags = rm.W_NONDIGGABLE;
  api.map.reveal(x, y, x + 2, y);
  assert.equal(levl()[x][y].flags, 0);
  assert.equal(levl()[x][y].seenv, rm.SVALL);
  assert.equal(levl()[x + 1][y].seenv, rm.SVALL);
  assert.equal(levl()[x + 2][y].seenv, 0, "W_NONDIGGABLE stone is not premapped");
  session.close();
});

test("permuteRectangles moves traps with their destinations and launch points, and refuses to split them", async () => {
  const { session, api } = await probeGame();
  const [x0, y0] = stoneBlock(9, 3);
  for (let x = x0; x < x0 + 9; x++) for (let y = y0; y < y0 + 3; y++) api.map.setTerrain(x, y, "floor");
  const rects = [{ x: x0, y: y0, width: 3, height: 3 }, { x: x0 + 6, y: y0, width: 3, height: 3 }];
  // a teleportation trap with no fixed destination (teledest -1): it moves
  api.des.trap({ type: "teleportation trap", x: x0 + 1, y: y0 + 1 });
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: true });
  let t = t_at(x0 + 7, y0 + 1);
  assert.ok(t && !t_at(x0 + 1, y0 + 1));
  // its destination in the same rectangle moves with it; in the other one, refused
  [t.launch.x, t.launch.y] = [x0 + 6, y0];
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: true });
  t = t_at(x0 + 1, y0 + 1);
  assert.deepEqual([t.launch.x, t.launch.y], [x0, y0]);
  [t.launch.x, t.launch.y] = [x0 + 7, y0];
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: false, reason: "split_trap" });
  [t.launch.x, t.launch.y] = [x0 + 4, y0]; // outside both: it does not move
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: false, reason: "split_trap" });
  // a rolling boulder trap: both launch points go with it
  t.ttyp = ROLLING_BOULDER_TRAP;
  [t.launch.x, t.launch.y, t.vl.v_launch2.x, t.vl.v_launch2.y] = [x0, y0 + 1, x0 + 2, y0 + 1];
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: true });
  t = t_at(x0 + 7, y0 + 1);
  assert.deepEqual([t.launch.x, t.launch.y, t.vl.v_launch2.x, t.vl.v_launch2.y], [x0 + 6, y0 + 1, x0 + 8, y0 + 1]);
  t.vl.v_launch2.x = x0 + 4;
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: false, reason: "split_trap" });
  session.close();
});

test("permuteRectangles refuses to part two joined pits", async () => {
  const { session, api } = await probeGame();
  const [x0, y0] = stoneBlock(9, 3);
  for (let x = x0; x < x0 + 9; x++) for (let y = y0; y < y0 + 3; y++) api.map.setTerrain(x, y, "floor");
  const rects = [{ x: x0, y: y0, width: 3, height: 3 }, { x: x0 + 6, y: y0, width: 3, height: 3 }];
  api.des.trap({ type: "pit", x: x0 + 2, y: y0 + 1 });
  api.des.trap({ type: "pit", x: x0 + 3, y: y0 + 1 });
  const [a, b] = [t_at(x0 + 2, y0 + 1), t_at(x0 + 3, y0 + 1)];
  assert.equal(a.ttyp, PIT);
  a.vl.v_conjoined = 1 << 4; // east (xdir[4] = 1)
  b.vl.v_conjoined = 1 << 0; // west
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: false, reason: "split_pit" });
  a.vl.v_conjoined = b.vl.v_conjoined = 0;
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: true });
  // joined pits in one rectangle move together (xdir and ydir are schar arrays: addresses)
  const c = t_at(x0 + 8, y0 + 1); // the first pit, moved
  assert.equal(c?.ttyp, PIT);
  api.des.trap({ type: "pit", x: x0 + 7, y: y0 + 1 });
  t_at(x0 + 7, y0 + 1).vl.v_conjoined = 1 << 4;
  c.vl.v_conjoined = 1 << 0;
  assert.deepEqual(api.map.permuteRectangles(rects, [2, 1]), { ok: true });
  assert.deepEqual([t_at(x0 + 1, y0 + 1)?.vl.v_conjoined, t_at(x0 + 2, y0 + 1)?.vl.v_conjoined], [1 << 4, 1 << 0]);
  session.close();
});

test("using up an object in a nested container recomputes every container's weight", async () => {
  const { session, api } = await probeGame();
  const outer = locate(api.createObject({ id: "sack" }).oid).obj;
  const inner = mksobj(SACK, 0, 0);
  const rock = mksobj(ROCK, 0, 0);
  rock.quan = 5;
  rock.owt = weight(rock);
  add_to_container(inner, rock);
  inner.owt = weight(inner);
  add_to_container(outer, inner);
  outer.owt = weight(outer);
  const before = outer.owt;
  assert.equal(api.consume(rock.o_id), true); // one rock of the five
  assert.equal(rock.quan, 4);
  assert.equal(inner.owt, weight(inner));
  assert.equal(outer.owt, weight(outer));
  assert.ok(outer.owt < before);
  session.close();
});

test("monster.create asks goodpos with a probe of the type: a walker is kept off water, a flyer or swimmer is not", async () => {
  const { session, api } = await probeGame();
  const [x, y] = stoneBlock(3, 1);
  for (let k = 0; k < 3; k++) api.map.setTerrain(x + k, y, "pool");
  assert.equal(api.monster.create({ id: "probe:walker" }, x, y), null);
  assert.equal(api.monster.create({ id: "probe:flyer" }, x + 1, y).type, "probe:flyer");
  assert.equal(api.monster.create({ id: "probe:swimmer" }, x + 2, y).type, "probe:swimmer");
  session.close();
});

test("api.transfer: pending until deferred_goto takes it; its landing only on its own level", async () => {
  const { session, inCommand } = await probeGame();
  const answers = await inCommand((api) => {
    const first = api.transfer("dungeon:0:3", "", [10, 10]);
    const second = api.transfer("dungeon:0:3", "");
    // a native schedule_goto() of the same command (a trap door, say) takes the hero elsewhere
    onStack(() => {
      const lev = stack_struct(struct_d_level);
      [lev.dnum, lev.dlevel] = [0, 2];
      schedule_goto(lev, UTOTYPE_NONE, null, null);
    });
    return [first, second];
  });
  assert.deepEqual(answers, [true, false], "a second transfer is refused while one is pending");
  assert.equal(u.uz.dlevel, 2);
  assert.equal(session.extensionHost.world.transfer, null, "used up");
  assert.notDeepEqual([u.ux, u.uy], [10, 10]);
  // replaced by a schedule_goto() to the level the hero is on: deferred_goto() goes nowhere
  // and lands nothing, and the transfer is no longer pending
  await inCommand((api) => {
    api.transfer("dungeon:0:3", "");
    onStack(() => {
      const lev = stack_struct(struct_d_level);
      [lev.dnum, lev.dlevel] = [0, 2];
      schedule_goto(lev, UTOTYPE_NONE, null, null);
    });
  });
  assert.equal(u.uz.dlevel, 2);
  assert.equal(await inCommand((api) => api.transfer("dungeon:0:3", "")), true, "nothing pending any more");
  assert.equal(u.uz.dlevel, 3);
  session.close();
});

test("a ray redirected to the steed asks attack_monster, not hero_attack_monster", async () => {
  const { session, api, heard } = await probeGame();
  const [x, y] = stoneBlock(1, 1);
  api.map.setTerrain(x, y, "floor");
  const m = api.monster.create({ id: "probe:walker" }, x, y);
  const mon = (await import("../../js/ext/api.js")).monsterById(m.mid);
  const ray = session.extensionHost.entryPoints.ext_ray_at;
  heard.length = 0;
  ray(mon._a, 1); // the hero's fire ray at a monster
  assert.deepEqual(heard.map(([e, p]) => [e, p.kind]), [["attack_monster", "magic:fire"], ["hero_attack_monster", "magic:fire"]]);
  heard.length = 0;
  u.usteed = mon; // (only for this call: the ray's dobuzz() `goto buzzmonst` when the hero rides)
  try {
    ray(mon._a, 1);
  } finally {
    u.usteed = null;
  }
  assert.deepEqual(heard.map(([e]) => e), ["attack_monster"]);
  session.close();
});

test("the first module monster type (numbered NUMMONS) leaves a corpse as the later ones do", async () => {
  const { session, api } = await probeGame();
  const { mondied } = await import("../../js/src/mon.js");
  const { sobj_at } = await import("../../js/src/invent.js");
  const { CORPSE } = await import("../../js/src/objects.h.js");
  const { NUMMONS } = await import("../../js/src/monsters.h.js");
  const { monsterById } = await import("../../js/ext/api.js");
  const [x, y] = stoneBlock(1, 1);
  api.map.setTerrain(x, y, "floor");
  let corpse = null;
  for (let k = 0; k < 30 && !corpse; k++) { // corpse_chance() draws: a few deaths
    const mon = monsterById(api.monster.create({ id: "probe:walker" }, x, y).mid);
    assert.equal(mon.mnum, NUMMONS);
    mondied(mon);
    corpse = sobj_at(CORPSE, x, y);
  }
  assert.ok(corpse, "a corpse");
  assert.equal(corpse.corpsenm, NUMMONS);
  session.close();
});

test("objects_at lists a square oldest first, by the floor chain, also under a boulder", async () => {
  const { session, api } = await probeGame();
  const [x, y] = stoneBlock(1, 1);
  api.map.setTerrain(x, y, "floor");
  // place_object keeps a boulder on top of its square's pile: the dagger placed after it lies
  // under it there, but is newer on the floor chain (fobj)
  for (const id of ["arrow", "boulder", "dagger"]) api.createObject({ id }, x, y);
  assert.deepEqual(api.objects_at(x, y).map((o) => o.id), ["arrow", "boulder", "dagger"]);
  session.close();
});

test("module code that throws in play does not end the game: the listener answers nothing", async () => {
  const { openSession } = await import("../../js/phase2/session.js");
  const { InMemoryStorage } = await import("../../js/storage.js");
  // on #pray: a question (its key waited for, the game unwinding to wait), then an error
  // thrown in the middle of an operation's C call (api.teleport off the map) and a plain one
  const index = `export function install(api) {
  api.on("cmd_before", (c) => { if (c === "pray") { api.yn("Go on?"); api.teleport(0, 99); } return true; });
  api.on("cmd_before", (c) => { if (c === "search") throw new Error("boom"); return true; });
  api.on("end_turn", () => api.state.set("turns", (api.state.get("turns") ?? 0) + 1));
}`;
  const thrower = { id: "thrower", entry: "index.mjs", files: { "index.mjs": index,
    "module.json": JSON.stringify({ id: "thrower", version: 1, name: "Thrower", description: "", defaultEnabled: true, entry: "index.mjs" }) } };
  const config = { seed: 2026, datetime: "20260115120000", tzOffset: 0, historyLimit: 100, jsModules: [thrower],
    nethackrc: "OPTIONS=name:Wizard,role:Valkyrie,race:human,gender:female,align:neutral\nOPTIONS=playmode:debug,!tutorial,!autopickup,!mail,pettype:none\n" };
  const { session } = await openSession(config, new InMemoryStorage());
  let o = await session.step(" ");
  for (const k of ["s", "#", "p", "r", "a", "y", "\n"]) o = await session.step(k);
  assert.equal(o.screen.cells[0].map((c) => c.ch).join("").trim(), "Go on? [yn] (n)");
  o = await session.step("y");
  while (o.phase !== "command") o = await session.step(o.screen.cells[0].map((c) => c.ch).join("").includes("[yn]") ? "n" : " ");
  assert.equal(session.error, undefined);
  // (noted at each run of the move: a move is run again for each of its keys)
  assert.deepEqual([...new Set(session.extensionHost.errors.map((e) => e.message))], ["boom", "api.teleport: (0, 99) is off the map"]);
  // each command went on natively: the search took its turn, every end_turn listener ran
  assert.equal(session.extensionHost.states.get("thrower", "turns") >= 2, true);
  o = await session.step("s");
  assert.equal(o.phase, "command");
  session.close();
});
