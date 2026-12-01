// src/lock.c: the pick_lock hook, object_used broken, door_message sites and #force on a module artifact.

export default {
  file: "src/lock.c",
  patches: [
    {
      why: "pick_lock: an attempt on a box or a door with an unlocking tool may be refused by an extension module (no time).",
      edits: [
        { find: "                switch (picktyp) {\n                case CREDIT_CARD:\n                    ch = ACURR(A_DEX) + 20 * Role_if(PM_ROGUE);\n", replace: "                if (!ext_pick_lock(pick, otmp, cc.x, cc.y)) /* extension hook pick_lock (API.md §3), js/ext/host.js; 0 refuses the attempt (no time), 1 goes on */\n                    return PICKLOCK_DID_NOTHING;\n                switch (picktyp) {\n                case CREDIT_CARD:\n                    ch = ACURR(A_DEX) + 20 * Role_if(PM_ROGUE);\n" },
        { find: "            switch (picktyp) {\n            case CREDIT_CARD:\n                ch = 2 * ACURR(A_DEX) + 20 * Role_if(PM_ROGUE);\n", replace: "            if (!ext_pick_lock(pick != &dummypick ? pick : (struct obj *) 0, /* extension hook pick_lock (API.md §3), js/ext/host.js; 0 refuses (no time) */\n                               (struct obj *) 0, cc.x, cc.y))\n                return PICKLOCK_DID_NOTHING;\n            switch (picktyp) {\n            case CREDIT_CARD:\n                ch = 2 * ACURR(A_DEX) + 20 * Role_if(PM_ROGUE);\n" }
      ],
    },
    {
      why: "object_used broken: the extension modules see the lock of a module box broken without the box.",
      edits: [
        { find: "        box->obroken = 1;\n        box->lknown = 1;\n", replace: "        box->obroken = 1;\n        box->lknown = 1;\n        (void) ext_object_used(box, \"broken\"); /* extension hook object_used broken (API.md §3), js/ext/host.js; module boxes only, answer ignored */\n" }
      ],
    },
    {
      why: "door_message: the door lines printed here are offered to the extension modules (js/ext/host.js), which may reword them.",
      edits: [
        { find: "picklock(void)\n{\n", replace: "picklock(void)\n{\n    ext_door_rm(gx.xlock.door, \"lock\"); /* door_message site (API.md §3), js/ext/host.js: the door being worked on; a box (no door) clears it */\n" },
        { find: "        }\n\n        door = &levl[cc.x][cc.y];\n        mtmp = m_at(cc.x, cc.y);\n", replace: "        }\n\n        door = &levl[cc.x][cc.y];\n        ext_door_site(cc.x, cc.y, \"lock\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n        mtmp = m_at(cc.x, cc.y);\n" },
        { find: "    door = &levl[cc.x][cc.y];\n    portcullis = (is_drawbridge_wall(cc.x, cc.y) >= 0);\n", replace: "    door = &levl[cc.x][cc.y];\n    ext_door_site(cc.x, cc.y, \"open\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n    portcullis = (is_drawbridge_wall(cc.x, cc.y) >= 0);\n" },
        { find: "    struct rm *door = &levl[x][y];\n", replace: "    struct rm *door = &levl[x][y];\n\n    ext_door_site(x, y, \"magic\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n" },
        { find: "    y = u.uy + u.dy;\n", replace: "    y = u.uy + u.dy;\n    ext_door_site(x, y, \"close\"); /* door_message site (API.md §3), js/ext/host.js; marked even off the map */\n" },
      ],
    },
    {
      why: "#force never destroys a module artifact box: a blunt weapon's success still draws its roll, the lock breaks and the box stays.",
      edits: [
        { find: "    breakchestlock(gx.xlock.box, (boolean) (!gx.xlock.picktyp && !rn2(3)));\n", replace: "    breakchestlock(gx.xlock.box, (boolean) (!gx.xlock.picktyp && !rn2(3)\n                                            && !ext_artifact_box(gx.xlock.box))); /* content.artifacts (API.md §2), js/ext/host.js: 1 for a module artifact */\n" }
      ],
    },
  ],
};
