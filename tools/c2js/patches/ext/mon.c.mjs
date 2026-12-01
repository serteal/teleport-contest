// src/mon.c: the monster_lifesave and monster_killed hooks, and module fixtures.

export default {
  file: "src/mon.c",
  patches: [
    {
      why: "monster_lifesave: a dying monster without an amulet of life saving may be saved by an extension module (no message, full hit points).",
      edits: [
        { find: "            mtmp->mhp = 0;\n        }\n    }\n}\n", replace: "            mtmp->mhp = 0;\n        }\n    } else if (ext_monster_lifesave(mtmp)) { /* extension hook monster_lifesave (API.md §3), js/ext/host.js; 1: a listener saved the monster */\n        mtmp->mcanmove = 1;\n        mtmp->mfrozen = 0;\n        set_mon_min_mhpmax(mtmp, 10);\n        mtmp->mhp = mtmp->mhpmax;\n    }\n}\n" }
      ],
    },
    {
      why: "monster_killed: the extension modules see a monster killed by the hero (end of xkilled) or by something else (end of monkilled).",
      edits: [
        { find: "    /* malign was already adjusted for u.ualign.type and randomization */\n    adjalign(mtmp->malign);\n", replace: "    /* malign was already adjusted for u.ualign.type and randomization */\n    adjalign(mtmp->malign);\n    ext_monster_killed(mtmp, TRUE); /* extension hook monster_killed, how hero (API.md §3), js/ext/host.js; every listener runs, no answer */\n" },
        { find: "            pline(\"May %s %s in peace.\", noit_mon_nam(mdef), rxt);\n    }\n    return;\n", replace: "            pline(\"May %s %s in peace.\", noit_mon_nam(mdef), rxt);\n    }\n    ext_monster_killed(mdef, FALSE); /* extension hook monster_killed, how other (API.md §3), js/ext/host.js; no answer */\n    return;\n" }
      ],
    },
    {
      why: "No monster picks up or carries off a module fixture; a gelatinous cube neither eats nor engulfs one.",
      edits: [
        { find: "    if (notake(mdat))\n        return 0; /* can't carry anything */\n", replace: "    if (notake(mdat))\n        return 0; /* can't carry anything */\n    if (ext_fixed(otyp)) /* content fixed (API.md §2, export const content), js/ext/host.js: the fixture's line, else 0 */\n        return 0;\n" },
        { find: "           being special, becoming eligible for engulf and devore if\n           dropped again */\n        if (is_mines_prize(otmp) || is_soko_prize(otmp))\n", replace: "           being special, becoming eligible for engulf and devore if\n           dropped again */\n        if (is_mines_prize(otmp) || is_soko_prize(otmp)\n            || ext_fixed(otmp->otyp)) /* content fixed (API.md §2), js/ext/host.js */\n" }
      ],
    },
  ],
};
