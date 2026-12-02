// Resume points (js/phase2/loop-resume.js): only the tops a later key can jump to keep a copy
// of the game.
import "../ext/strict-views.mjs";
import { test } from "node:test";
import assert from "node:assert/strict";
import "../../phase2-adapter.mjs";
import { openSession } from "../../js/phase2/session.js";
import { loopResume } from "../../js/phase2/loop-resume.js";
import { InMemoryStorage } from "../../js/storage.js";

const nethackrc = [
  "OPTIONS=name:Explorer,role:Valkyrie,race:human,gender:female,align:neutral",
  "OPTIONS=playmode:debug,!tutorial,!autopickup",
  "OPTIONS=suppress_alert:3.4.3",
  "",
].join("\n");
const config = { seed: 1, datetime: "20260115120000", tzOffset: 0, nethackrc, historyLimit: 100 };

async function play(keys) {
  const { session, observation } = await openSession(config, new InMemoryStorage());
  const obs = [observation];
  for (const k of keys) obs.push(await session.step(k));
  return { session, obs };
}

test("a --More-- turning down many keys keeps one copy of the game, and the same screens", async () => {
  const keys = Array.from({ length: 20 }, (_, i) => "sx\x12"[i % 3]);
  const { session, obs } = await play(keys);
  assert.equal(obs.at(-1).phase, "prompt"); // the opening text's --More-- takes none of them
  const { tops, held } = session.loops;
  assert.ok(tops.length > 15);
  assert.ok(held.size <= 1);
  assert.equal(tops.filter((t) => t.pages).length, held.size);
  session.close();
  loopResume.on = false;
  try {
    const { session: again, obs: plain } = await play(keys);
    again.close();
    assert.deepEqual(plain, obs);
  } finally {
    loopResume.on = true;
  }
});

// js/phase2/session.js atBoundary(): a wait for a key between a top of moveloop_core() and its
// command point keeps that top, so later keys there do not play the command before it again
test("keys read before the command point resume at the top of the loop, with the same screens", async () => {
  const rc = nethackrc.replace("!autopickup", "!autopickup,!legacy");
  const keys = [" ", "\x17", ..."Amulet of Yendor\n", "x", " ", " ", ..."lamp\n", " ", " ", "s"];
  const run = async (lazyTop) => {
    const { session } = await openSession({ ...config, nethackrc: rc }, new InMemoryStorage());
    if (!lazyTop) {
      const keyRead = Object.getPrototypeOf(session).keyRead;
      session.keyRead = function (i) {
        const k = keyRead.call(this, i);
        this.wantTop = 0;
        return k;
      };
    }
    const obs = [], where = [];
    for (const k of keys) {
      obs.push(await session.step(k));
      where.push(session.liveWhere);
    }
    session.close();
    return { obs, where };
  };
  const lazy = await run(true), plain = await run(false);
  // the Amulet's wish (allmain.c, once per player input) waits before the command point
  assert.ok(lazy.where.includes(1));
  assert.ok(!plain.where.includes(1));
  assert.equal(lazy.obs.at(-1).phase, "command");
  assert.deepEqual(lazy.obs, plain.obs);
});
