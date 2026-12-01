// Quendor's mechanics no recorded session reaches, each played from a script (play.mjs): what
// the module's own source says must be seen (its lines, from its level files; the squares it
// rebuilds; its state) is asserted, and the same keys played again with undos, undo/redos and
// Livesnap round trips inserted must show the game the same at every key.  With COVERAGE_FILE
// set, the operations and hook events these scenarios reached are added to that file.
import "./strict-views.mjs"; // every struct view refuses a name that is not one of its fields
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { play, replay, noteCoverage, level, START, STRONG, ext, tele, until, inCommand, look, wish } from "./play.mjs";
import { loadMachine } from "../../js/host/game.js";

await loadMachine(); // (the game's modules below read its memory when they load)
const { u } = await import("../../js/src/decl.js");

const { WHITE_HOUSE } = await level("white_house");
const { LEVEL_2, LEVEL_3 } = await level("boards_1_3");
const QUARRY = LEVEL_2.board, DAM = LEVEL_3.board;
const { DOOR, D_CLOSED, D_ISOPEN, VWALL, MOAT } = await import("../../js/src/rm.h.js");

const reached = new Set();
async function scenario(script, options) {
  const p = await play(script, options);
  for (const n of p.reached) reached.add(n);
  p.session.close();
  return p;
}
// the lines of `want` appear in this order (each a string the line starts with, or a RegExp)
function inOrder(lines, want) {
  let at = 0;
  for (const w of want) {
    const i = lines.findIndex((l, k) => k >= at && (typeof w === "string" ? l.startsWith(w) : w.test(l)));
    assert.ok(i >= 0, `${w} after line ${at}`);
    at = i + 1;
  }
}
const has = (names) => names.forEach((n) => assert.ok(reached.has(n), `reached ${n}`));

// step onto the dam's button of `color` from the floor south of it (once no monster stands on
// it), and answer y
const press = (color) => (c) => {
  const [x, y] = DAM.buttons[[1, 2, 3, 4, 5, 6].find((k) => c.state(`dam_button_${k}`) === color) - 1];
  const ready = (cc) => cc.hero()[0] === x && cc.hero()[1] === y + 1 && !cc.api().monsterAt(x, y);
  return [until(ready, [tele(x, y + 1), "m", "s"], 10), "k", "y"];
};
const wait = (cond, max) => until(cond, ["m", "s"], max); // a search that ignores monsters beside

test("white house: the window opens and closes in Zork's words, is kicked in; the mason comes, mends it, goes", async () => {
  const a = WHITE_HOUSE.ajarWindow, m = WHITE_HOUSE.mason;
  const p = await scenario([...START("B"), ...STRONG, tele(a.x + 1, a.y), ...ext("open"), "h", ...ext("close"), "h",
    until((c) => !(c.lev(a.x, a.y).flags & (D_CLOSED | 8)), ["\x04", "h"], 40),
    // the breach is seen: the mason is due in 30 turns; brought to now through his own state
    wait((c) => c.state("mason_state")?.stage === "waiting", 5),
    inCommand((c) => c.setState("mason_state", { stage: "waiting", due: c.api().moves() })), "m", "s",
    wait((c) => c.state("mason_mid"), 20), look((c) => c.api().monster.current(c.state("mason_mid"))?.type),
    wait((c) => c.lev(a.x, a.y).flags & D_CLOSED, 40), wait((c) => !c.state("mason_mid"), 20)]);
  inOrder(p.lines, [a.opens, a.closes, /^As you kick the window, it (crashes open|shatters to pieces)!$/,
    m.arrives.slice(0, 70), m.repairs, m.departs]);
  assert.deepEqual(p.looks, ["quendor:company_mason"]);
  // mended as the closed door it was built as, drawn and described as a barred window
  assert.equal(p.ctx.lev(a.x, a.y).typ, DOOR);
  assert.equal(p.ctx.lev(a.x, a.y).flags, D_CLOSED);
  assert.deepEqual(p.ctx.host.world.description(a.x, a.y), { text: WHITE_HOUSE.windowDescription, glyph: a.glyph, color: a.color });
  assert.deepEqual(p.ctx.state("mason_state"), { stage: "quiet" });
  assert.equal(p.ctx.state("mason_mid"), null);
  for (const n of ["on:door_message", "on:hero_kick", "monster.create", "monster.current", "monster.remove", "map.setStructure", "map.setDescription"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("Mirror Box: a lever turning a mirror onto a wall swings its open door shut", async () => {
  // the box at slot 1 (x 20..26), its east door (26, 10) open; the west panel lever (21, 9)
  // made the clockwise one, mirror A on the north wall: it turns to the east wall
  const p = await scenario([...START("F"), ...STRONG,
    inCommand((c) => {
      c.setState("lever_roles", ["clockwise", "counterclockwise", "back", "forward"]);
      c.setState("mirror_a", 1);
      c.setState("mirror_b", 3);
      c.api().map.setStructure(26, 10, "open door");
    }),
    look((c) => c.lev(26, 10).flags), tele(22, 9), "h", "y", "s"]);
  inOrder(p.lines, ["There is a long lever here. Pull it? [yn] (n)", "Hidden gears clatter within the walls.", "The door swings shut with a sharp click."]);
  assert.deepEqual(p.looks, [D_ISOPEN]);
  assert.equal(p.ctx.lev(26, 10).typ, DOOR);
  assert.equal(p.ctx.lev(26, 10).flags, D_CLOSED);
  assert.equal(p.ctx.state("mirror_a"), 2);
  assert.equal(await replay(p), null);
});

test("quarry: the seam is found; the hall door, kicked in, is hung again open", async () => {
  const [sx, sy] = QUARRY.secret_doors[0], [hx, hy] = [QUARRY.puzzle_origin[0], QUARRY.puzzle_origin[1] + 2];
  const p = await scenario([...START("E"), ...STRONG, tele(sx - 1, sy - 1), "s", look((c) => [c.lev(sx, sy).typ, c.lev(sx, sy).flags]),
    tele(hx - 1, hy), ...ext("close"), "l",
    until((c) => !(c.lev(hx, hy).flags & (D_CLOSED | 8)), ["\x04", "l"], 40), "s", "s"]);
  inOrder(p.lines, ["You notice a narrow seam in the quarry wall.", /^As you kick the door, it (crashes open|shatters to pieces)!$/]);
  assert.deepEqual(p.looks, [[DOOR, D_CLOSED]]);
  assert.equal(p.ctx.state("quarry_passage_found"), true);
  assert.equal(p.ctx.lev(hx, hy).typ, DOOR);
  assert.equal(p.ctx.lev(hx, hy).flags, D_ISOPEN);
  assert.equal(p.ctx.state("hall_door_closed"), false);
  assert.equal(await replay(p), null);
});

test("quarry: a hall left with a block in a lane hole, its door shut, is set up again", async () => {
  const p = await scenario([...START("E"), ...STRONG, tele(58, 10), "h", "h", "h", "h", tele(53, 11), "k", "k",
    "h", ...ext("open"), "h", ...ext("open"), "h", "h", "h", ...ext("close"), "l", ...ext("close"), "l", "s", "s"]);
  inOrder(p.lines, [/The door closes\.\s+(You hear the sound of grinding stone\.|BOOM! Suddenly the air is filled with the sound of crashing stones\.)/]);
  const holes = p.ctx.state("hall_holes"), starts = p.ctx.state("hall_starts");
  assert.ok(holes.every(({ x, y }) => p.ctx.api().map.getmap(x, y).has_trap), "every lane hole dug again");
  assert.ok(starts.every(({ x, y }) => p.ctx.api().objects_at(x, y).some((o) => o.id === "boulder")), "a block on every start");
  for (const n of ["des.trap", "consume", "createObject", "map.reveal"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("dam: power, the upper and lower gates, the emergency brakes; unpowered, a button only clicks", async () => {
  const fall = DAM.waterfall[0], lower = DAM.lower_gate[0];
  const at = (c, [x, y]) => c.lev(x, y).typ;
  const p = await scenario([...START("D"), ...STRONG, press("blue"), press("yellow"), press("blue"), "s",
    look((c) => at(c, fall)), press("green"), "s", look((c) => at(c, lower)), press("purple"), "s", look((c) => at(c, lower)),
    press("red"), "s", look((c) => [at(c, fall), at(c, lower)])]);
  inOrder(p.lines, ["Click. Nothing happens. The console mechanism appears completely unpowered.",
    "Click! A deep hum shudders through the rock as the turbines spin up.", "The six buttons light up!",
    "The upper gate lowers out of the channel.", "A roaring waterfall crests the upper gate.",
    "The lower gate lowers out of the channel.", "The lower gate rises across the channel.",
    "CLANG! Both emergency gate brakes engage."]);
  assert.deepEqual(p.looks, [MOAT, MOAT, VWALL, [VWALL, VWALL]]);
  assert.equal(p.ctx.state("dam_powered"), false);
  assert.equal(p.ctx.state("dam_waterfall"), false);
  for (const n of ["yn", "map.setTerrain", "map.setStructure", "map.setDescription", "map.canSee"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("dam: a raft paddled onto the running falls goes over, and the river takes it down to the quarry", async () => {
  const [x, y] = DAM.waterfall[0];
  const p = await scenario([...START("D"), ...STRONG, press("yellow"), press("blue"), press("green"),
    // the raft afloat on the falls with the hero aboard (setRaft's state and description)
    inCommand((c) => {
      c.setState("dam_raft", [x, y]);
      c.api().map.setDescription(x, y, "inflatable raft", "yellow", "0");
      c.api().teleport(x, y);
    }),
    wait((c) => c.api().hero().level !== "flood-dam-3", 100), "m", "s"]);
  inOrder(p.lines, ["You fall over the edge of the waterfall!", "A strong current pulls your raft downstream.",
    "The river gathers speed and sweeps you downstream!"]);
  assert.equal(p.ctx.api().hero().level, "quarry");
  // aboard, on the quarry's water at its recovery landing or beside it (the beach's current)
  const [hx, hy] = p.ctx.hero(), [lx, ly] = QUARRY.recovery_landing;
  assert.deepEqual(p.ctx.state("quarry_raft"), [hx, hy]);
  assert.ok(Math.abs(hx - lx) <= 1 && Math.abs(hy - ly) <= 1, `${hx},${hy}`);
  assert.equal(p.ctx.state("dam_raft"), null);
  for (const n of ["teleport", "transfer", "on:level_travel", "on:hero_step"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("attack sites: the stranger dodges a missile, a wand's beam, a ray and a broken wand's blast and beam; a Guardian bats a missile away", async () => {
  const pirate = (c) => c.api().monsters().find((m) => m.type === "quendor:dread_pirate");
  const besidePirate = (c) => { const m = pirate(c); return [tele(m.x - 1, m.y)]; };
  const p = await scenario([...START("F"), ...STRONG, ...wish("20 daggers"), ...wish("wand of striking"), ...wish("wand of magic missile"),
    ...wish("wand of striking"), tele(10, 5),
    inCommand((c) => c.api().monster.create({ id: "quendor:dread_pirate", peaceful: true }, 14, 5), ":"),
    "t", "e", "l", "z", "f", "l", "z", "g", "l", besidePirate, ...ext("apply"), "h", "y", look((c) => pirate(c).peaceful),
    // the north Guardian, from three squares west along its row
    (c) => {
      const g = c.api().monsters().filter((m) => m.type === "quendor:stone_guardian").sort((a, b) => a.y - b.y)[0];
      return [tele(g.x - 3, g.y), "t", "e", "l"];
    }, "s"]);
  const DODGES = [/^The stranger (leans aside|tilts a masked head|steps neatly|hops lightly)|^With a courteous little bow/,
    /^The stranger (wiggles gloved fingers|is just not where|steps aside with an apologetic|glances at the glow|tips a hat|sniffs, unimpressed)/];
  inOrder(p.lines, [DODGES[0], DODGES[1], "The stranger shifts aside, and the magic missiles streak harmlessly past.", DODGES[1], DODGES[1],
    /^(Your missile bounces off the stone Guardian|Plink! Your missile ricochets|The stone Guardian swats your missile|Your missile caroms off the stone Guardian)/]);
  // the blast he evaded neither hurt nor angered him (explode()'s zap_over_floor() wakes no evader)
  assert.deepEqual(p.looks, [true]);
  assert.ok(!p.saw(/stranger in black gets angry/));
  for (const n of ["on:attack_monster", "on:hero_attack_monster", "monster.create", "monsters"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("dam: the grue strikes in the dark, and flees from a lamp", async () => {
  const p = await scenario([...START("D"), ...STRONG, tele(68, 2), until((c) => c.state("grue_attacked"), ["m", "s"], 40),
    ...wish("oil lamp"), ...ext("apply"), "e", "m", "s"]);
  inOrder(p.lines, [/It is pitch black\./, "You are likely to be eaten by a grue.", /It (hits|bites|misses)/, "Your lamp is now on."]);
  // (it flees what light reaches it: api.monster.flee, from its monster_action or attack listener)
  for (const n of ["on:monster_attack_hero", "monster.flee", "map.isLit"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("quarry: climbing the golden tree drops the locked egg; picked up; the leaflet read as a passage", async () => {
  const [tx, ty] = QUARRY.golden_tree;
  const p = await scenario([...START("E"), ...STRONG, tele(tx + 1, ty), "<", ",", ...wish("leaflet"), "r", "f", "s"]);
  inOrder(p.lines, ["You grab the golden branches.", "A jewel-encrusted egg drops out of the tree and lands at your feet!",
    /^e - the Jewel-Encrusted Egg\.$/, "WELCOME TO NETHACK!"]);
  const egg = p.ctx.api().hero().inventory.find((o) => o.artifact === "quendor:egg_artifact");
  assert.equal(egg.locked, true);
  assert.equal(p.ctx.state("quarry_egg_dropped"), true);
  for (const n of ["on:hero_climb", "on:pickup", "on:object_used", "setLock", "passage", "createObject"]) assert.ok(p.reached.has(n), n);
  assert.equal(await replay(p), null);
});

test("Mirror Box: a hallucinating hero's lever prompt is chosen from the display stream", async () => {
  const p = await scenario([...START("F"), ...STRONG, ...wish("potion of hallucination"), "q", "e", tele(22, 9), "h", "n", "s"]);
  assert.ok(p.saw(/^(There is a long lever here\. It is wearing a small hat\.|A long lever is pretending not to be here\.) Pull it\? \[yn\] \(n\)$/));
  assert.ok(p.reached.has("displayRn2"));
  assert.equal(await replay(p), null);
});

test("attack sites: the stranger dodges an applied polearm's hit, which asks attack_monster only", async () => {
  const { internals: { DODGE_THROWN } } = await level("thief");
  const p = await scenario([...START("F"), ...STRONG, ...wish("halberd"), "T", "w", "e", tele(10, 5),
    inCommand((c) => c.api().monster.create({ id: "quendor:dread_pirate", peaceful: true }, 12, 5), ":"),
    // the cursor starts on the hero (a peaceful target is not offered); two squares east, confirmed
    ...ext("apply"), "e", "l", "l", ".", "y", look((c) => c.api().monsters().find((m) => m.type === "quendor:dread_pirate")), "m", "s"]);
  const dodge = p.lines.find((l) => DODGE_THROWN.includes(l)); // (what he says to anything thrown)
  assert.ok(dodge);
  inOrder(p.lines, ["Where do you want to hit?", "Really attack the masked stranger in black? [yn] (n)", dodge]);
  // evaded: neither hurt nor angered, and no hero_attack_monster (applied polearms reach attack_monster only)
  assert.equal(p.looks[0].peaceful, true);
  assert.ok(!p.saw(/You hit|angry/));
  assert.ok(p.reached.has("on:attack_monster"));
  assert.ok(!p.reached.has("on:hero_attack_monster"));
  assert.equal(await replay(p), null);
});

test("floatState: the hero boards a raft on the river with no swim check, dry; plain river is still refused", async () => {
  // a shore square with three squares of river west of it
  const shore = (c) => {
    const water = (x, y) => c.api().map.getmap(x, y).typ_name === "moat";
    for (let y = 1; y < 20; y++) for (let x = 4; x < 79; x++) if (c.api().map.getmap(x, y).typ_name === "room" && water(x - 1, y) && water(x - 2, y) && water(x - 3, y)) return [x, y];
  };
  const p = await scenario([...START("E"), ...STRONG, (c) => {
    const [x, y] = shore(c);
    return [tele(x, y), "h", inCommand((cc) => {
      cc.setState("quarry_raft", [x - 1, y]);
      cc.api().map.setDescription(x - 1, y, "inflatable raft", "yellow", "0");
    }), "h", look((cc) => ({ at: cc.hero(), raft: cc.state("quarry_raft"), terrain: cc.api().map.getmap(...cc.hero()).typ_name, wet: u.uinwater }))];
  }, "m", "s"], { rc: "OPTIONS=paranoid_confirmation:swim" });
  inOrder(p.lines, ["You avoid stepping into the river.--More--", "You climb aboard the inflatable raft."]);
  const { at, raft, terrain, wet } = p.looks[0];
  assert.deepEqual(at, raft);
  assert.equal(terrain, "moat");
  assert.equal(wet, 0);
  assert.ok(!p.saw(/You (fall|sink|swim|try to crawl)|drown/));
  assert.equal(await replay(p, { rc: "OPTIONS=paranoid_confirmation:swim" }), null);
});

after(() => noteCoverage(reached));
