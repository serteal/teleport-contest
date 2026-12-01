// Quendor's masked stranger and his lair, played from scripts (play.mjs) as mechanics.test.mjs
// plays its scenes: the egg left in a sack is taken out of it and carried to the lair (take,
// name, anger, markPrize, transfer); the lair scene and the closet door (shove, setStructure);
// the final stand and the prize regained; an egg abandoned on another level sent on ahead
// (sendObject); the sliding maze's pads and shuffles.  Each asserts Quendor's own lines and
// what the engine holds afterwards, and replay() must see the same game at every key.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { play, replay, noteCoverage, level, START, STRONG, ext, tele, until, inCommand, look, wish } from "./play.mjs";
import { loadMachine } from "../../js/host/game.js";

await loadMachine(); // (the game's modules below read its memory when they load)
const { gm, svc, u } = await import("../../js/src/decl.js");
const { fobj, fmon } = await import("../../js/src/rm.h.macros.js");
const heap = await import("../../js/rt/heap.js");

const { LEVEL_2 } = await level("boards_1_3");
const { THIEF_LAIR, SHUFFLE_MESSAGES, SHUFFLE_FRAMES, ARRIVAL_MESSAGE, internals: MAZE } = await level("sliding_maze");
const { internals: THIEF } = await level("thief");
const { DOOR, D_ISOPEN } = await import("../../js/src/rm.h.js");
const { MIGR_EXACT_XY, MIGR_RANDOM, MIGR_NOBREAK } = await import("../../js/src/dungeon.h.js");
const { ACH_SOKO_PRIZE } = await import("../../js/src/you.h.js");
const { BAG_OF_HOLDING } = await import("../../js/src/objects.h.js");

const reached = new Set();
async function scenario(script, options) {
  const p = await play(script, options);
  for (const n of p.reached) reached.add(n);
  p.session.close();
  return p;
}
after(() => noteCoverage(reached));
const anywhere = (text) => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")); // a line holding `text`
function inOrder(lines, want) {
  let at = 0;
  for (const w of want) {
    const i = lines.findIndex((l, k) => k >= at && (typeof w === "string" ? l.startsWith(w) : w.test(l)));
    assert.ok(i >= 0, `${w} after line ${at}`);
    at = i + 1;
  }
}

// the engine's own records, read between keys
const chain = (o, next = "nobj") => { const all = []; for (; o; o = o[next]) all.push(o); return all; };
const E = {
  // what a container (by o_id) on the floor or in a monster's pack holds: o_ids
  holds: (oid) => {
    const tops = [...chain(fobj()), ...chain(fmon(), "nmon").flatMap((m) => chain(m.minvent))];
    const box = tops.find((o) => o.o_id === oid);
    return box ? chain(box.cobj).map((o) => o.o_id) : null;
  },
  floor: (oid) => chain(fobj()).find((o) => o.o_id === oid) ?? null,
  // the floor object holding object `oid` (in its top level)
  floorHolder: (oid) => chain(fobj()).find((o) => chain(o.cobj).some((k) => k.o_id === oid)) ?? null,
  migratingMonster: (mid) => chain(gm.migrating_mons, "nmon").find((m) => m.m_id === mid) ?? null,
  migratingObject: (oid) => chain(gm.migrating_objs).find((o) => o.o_id === oid) ?? null,
  prize: () => svc.context.achieveo.soko_prize_oid,
  // u.uachieved: the address of its char array, ended by a 0
  achieved: (a) => { for (let i = 0; heap.chars[u.uachieved + i]; i++) if (heap.chars[u.uachieved + i] === a) return true; return false; },
};
const branch = (letter) => ["\x16", "?", "\n", ">", letter]; // ^V to branch level `letter` during play
const wait = (cond, max) => until(cond, ["m", "s"], max);
const pirate = (c) => c.api().monster.current(c.state("thief_mid"));
const DIRS = { "-1,-1": "y", "0,-1": "k", "1,-1": "u", "-1,0": "h", "1,0": "l", "-1,1": "b", "0,1": "j", "1,1": "n" };
const toward = (c, t) => DIRS[`${Math.sign(t.x - c.hero()[0])},${Math.sign(t.y - c.hero()[1])}`];
const beside = (c, t) => t && Math.max(Math.abs(t.x - c.hero()[0]), Math.abs(t.y - c.hero()[1])) <= 1;
const [tx, ty] = LEVEL_2.board.golden_tree;
const EGG = [...START("E"), ...STRONG, tele(tx + 1, ty), "<", ","]; // the quarry egg, picked up (e)

test("the egg left in a sack: the stranger takes it out, bags it, runs, and is gone to his lair; there he flees through his closet; in the kitchen he retires; the prize regained", async () => {
  const p = await scenario([...EGG, ...wish("sack"), ...ext("apply"), "f", "s", "e", "d", "f",
    wait((c) => c.state("egg_home") === "thief-bag", 60),
    look((c) => {
      const m = pirate(c), egg = c.state("clockwork_oid"), sack = c.api().objects_at(...c.hero()).find((o) => o.id === "sack");
      return { called: m.called, peaceful: m.peaceful, stage: c.state("thief_stage"), prize: E.prize(),
        sackHasEgg: E.holds(sack.oid).includes(egg), bagged: E.holds(THIEF.bagOf(c.api(), m.mid).oid).includes(egg) };
    }),
    wait((c) => c.state("thief_stage") === "lair", 30),
    look((c) => {
      const m = E.migratingMonster(c.state("thief_mid"));
      return { here: pirate(c), level: [m.mux, m.muy], how: m.mtrack[0].x, at: [m.mtrack[1].x, m.mtrack[1].y] };
    }),
    ...branch("C"), look((c) => { const m = pirate(c); return [m.x, m.y]; }),
    wait((c) => c.state("thief_stage") === "house", 40),
    look((c) => { const [x, y] = THIEF_LAIR.closets[c.state("thief_closet") - 1].door; return [c.lev(x, y).typ, c.lev(x, y).flags, pirate(c)]; }),
    ...branch("B"), tele(45, 10),
    // he fights only one on one: whatever else hostile comes beside her is fought first
    until((c) => c.state("thief_stage") === "defeated", (c) => {
      const m = pirate(c), foe = beside(c, m) ? m : c.api().monsters().find((t) => !t.peaceful && !t.tame && beside(c, t));
      return foe ? ["F", toward(c, foe)] : ["m", "s"];
    }, 120),
    look((c) => ({ bag: E.floorHolder(c.state("clockwork_oid"))?.otyp === BAG_OF_HOLDING, achieved: E.achieved(ACH_SOKO_PRIZE) })),
    // the egg taken out of his bag, where it fell beside her
    (c) => { const bag = E.floorHolder(c.state("clockwork_oid")); return [toward(c, { x: bag.ox, y: bag.oy })]; },
    ...ext("loot"), "y", "o", "f", "\n", "b", "\n", "m", "s",
    look(() => ({ achieved: E.achieved(ACH_SOKO_PRIZE), prize: E.prize() })),
    // one prize a game: the achievement recorded, the egg is no prize again
    inCommand((c) => { c.setState("probe_mark", c.api().markPrize(c.state("clockwork_oid"))); }), "s",
    look((c) => ({ marked: c.state("probe_mark"), prize: E.prize() }))]);
  inOrder(p.lines, ["You put the Jewel-Encrusted Egg into the bag.", /^You drop a bag/,
    'The dread pirate tips his hat, cries "plover!", and vanishes with the',
    "You materialize on a different level!", "The dread pirate hits!",
    "A seam opens in the workshop wall!", "The dread pirate slips into a tiny dark closet.",
    "You kill the dread pirate!  But wait...", /^The dread pirate (lowers|holds|bows|sighs|laughs)/,
    "The dread pirate lays everything down, tips a black hat, and is gone.",
    "e - the Jewel-Encrusted Egg.", "The egg's delicate clasp has been expertly opened."]);
  const [theft, gone, lair, closet, fallen, regained, again] = p.looks;
  // taken out of the sack she dropped, into his bag; named; hostile, running; the branch's prize
  assert.deepEqual(theft, { called: "the dread pirate", peaceful: false, stage: "fleeing", prize: p.ctx.state("clockwork_oid"), sackHasEgg: false, bagged: true });
  // gone from the quarry onto native migration, to his workbench
  const maze = p.ctx.host.game.branch.levels.length - p.ctx.host.game.branch.levels.findIndex((l) => l.id === "twisty-maze");
  assert.deepEqual(gone, { here: null, level: [gone.level[0], maze], how: MIGR_EXACT_XY, at: THIEF_LAIR.workbench });
  assert.deepEqual(lair, THIEF_LAIR.workbench);
  assert.deepEqual(closet, [DOOR, D_ISOPEN, null]);
  assert.deepEqual(fallen, { bag: true, achieved: false });
  assert.deepEqual(regained, { achieved: true, prize: 0 });
  assert.deepEqual(again, { marked: false, prize: 0 });
  assert.equal(p.ctx.state("egg_recovered"), true);
  for (const n of ["monster.take", "monster.name", "monster.anger", "monster.transfer", "markPrize", "shove", "map.setStructure", "monster.remove", "on:monster_lifesave"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("an egg dropped on another level is sent to his lair, and he has it as the hero arrives there", async () => {
  const p = await scenario([...EGG,
    // his time come (the module's due turn brought to now)
    inCommand((c) => c.setState("thief_due_move", c.api().moves() - 300)), "m", "s",
    look((c) => [c.state("thief_stage"), Boolean(pirate(c))]),
    ...branch("D"), look((c) => Boolean(E.migratingMonster(c.state("thief_mid")))),
    "d", "e", look((c) => c.api().objects_at(...c.hero()).some((o) => o.oid === c.state("clockwork_oid"))),
    ...branch("E"),
    look((c) => {
      const o = E.migratingObject(c.state("clockwork_oid"));
      return { home: c.state("egg_home"), flags: o.owornmask, level: o.oy };
    }),
    ...branch("C"),
    look((c) => {
      const m = pirate(c), e = E, oid = c.state("clockwork_oid");
      return { home: c.state("egg_home"), stage: c.state("thief_stage"), called: m.called, peaceful: m.peaceful,
        bagged: E.holds(THIEF.bagOf(c.api(), m.mid).oid).includes(oid), floor: E.floor(oid), prize: E.prize() === oid };
    })]);
  const [came, transferred, dropped, sent, taken] = p.looks;
  assert.deepEqual(came, ["watching", true]);
  assert.equal(transferred, true); // left behind, he went on ahead (monster.transfer)
  assert.equal(dropped, true);
  const maze = p.ctx.host.game.branch.levels.length - p.ctx.host.game.branch.levels.findIndex((l) => l.id === "twisty-maze");
  assert.deepEqual(sent, { home: "sent", flags: MIGR_RANDOM | MIGR_NOBREAK, level: maze });
  assert.deepEqual(taken, { home: "thief-bag", stage: "lair", called: "the dread pirate", peaceful: false, bagged: true, floor: null, prize: true });
  for (const n of ["sendObject", "monster.take", "monster.transfer", "on:level_leave", "on:level_travel"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("the maze: a closet's pad carries the hero into a room; its center control shuffles the rooms in five frames; a pad leads on", async () => {
  const roomOf = (c) => c.state("maze_room_positions")[c.state("maze_hero_room")];
  const p = await scenario([...START("C"), ...STRONG, tele(73, 8), until((c) => c.lev(72, 8).typ === DOOR, ["s"], 30),
    until((c) => c.state("maze_hero_room"), ["h"], 5),
    look((c) => ({ room: c.state("maze_hero_room"), at: c.hero(), target: MAZE.padTarget(c.state("maze"), ...THIEF_LAIR.closets[0].trap) })),
    (c) => { const r = roomOf(c); return [tele(r.x + 4, r.y + 1), "j"]; },
    look((c) => ({ room: c.state("maze_hero_room"), positions: c.state("maze_room_positions"), maze: c.state("maze"), at: c.hero() })),
    "k", "h", "h", look((c) => MAZE.padTarget(c.state("maze"), c.hero()[0] - 1, c.hero()[1])), "h",
    look((c) => ({ room: c.state("maze_hero_room"), at: c.hero() }))]);
  const [entered, shuffled, target, landed] = p.looks;
  const near = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) <= 1;
  assert.ok(near(entered.at, entered.target), `${entered.at} by ${entered.target}`);
  const room = Number(entered.room.slice("room-".length));
  inOrder(p.lines, ["You find a hidden door.", "The door opens.", ARRIVAL_MESSAGE, anywhere(SHUFFLE_MESSAGES[room - 1]), ARRIVAL_MESSAGE]);
  // the room's line with --More--, answered, then the slide's frames, then the screen redrawn
  const k = p.lines.findIndex((l) => l.includes(SHUFFLE_MESSAGES[room - 1]));
  assert.ok(p.lines[k].endsWith("--More--"));
  assert.deepEqual(p.obs.map((o) => o.animationFrames.length).filter(Boolean), [SHUFFLE_FRAMES.length]);
  assert.equal(p.obs[k + 1].animationFrames.length, SHUFFLE_FRAMES.length);
  assert.equal(p.lines[k + 1], "");
  // the rooms moved and the hero with hers: on its center control
  assert.equal(shuffled.maze.shuffles, 1);
  const pos = shuffled.positions[shuffled.room];
  assert.deepEqual(shuffled.at, [pos.x + 4, pos.y + 2]);
  assert.ok(near(landed.at, target), `${landed.at} by ${target}`);
  assert.notEqual(landed.room, shuffled.room);
  for (const n of ["map.permuteRectangles", "map.reveal", "teleport", "on:hero_step"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});
