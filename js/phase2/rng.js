// phase2/rng.js - the PRNG calls of an observation, from the game's RNG log.
//
// The game logs every core PRNG call to NETHACK_RNGLOG (src/rnd.c) as
// "<n> rn2(12) = 5 @ caller(file.c:123)"; an observation lists them as "rn2(12)=5".
// Display-only calls are not logged (the session does not set NETHACK_RNGLOG_DISP).

import { RNG_LOG_PATH } from "../host/env.js";

const CALL = /^\d+ ((?:rn2|rnd|rn1|rnl|rne|rnz|d)\(-?\d+(?:,-?\d+)?\)) = (-?\d+)/;
const latin1 = new TextDecoder("latin1");

/** The RNG log's bytes (a view, not a copy), empty before the game opens it. */
export function rngLogBytes(vfs) {
  try {
    const node = vfs.lookupPath(RNG_LOG_PATH, { follow: true }).node;
    return node.contents.subarray(0, node.usedBytes);
  } catch {
    return new Uint8Array(0);
  }
}

/** The calls logged in the log's bytes from `from` on, as "rn2(12)=5". */
export function rngCalls(log, from) {
  const calls = [];
  for (const line of latin1.decode(log.subarray(from)).split("\n")) {
    const m = CALL.exec(line);
    if (m) calls.push(`${m[1]}=${m[2]}`);
  }
  return calls;
}
