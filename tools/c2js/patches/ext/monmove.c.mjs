// src/monmove.c: the monster_action hook around a module monster's turn; door_message sites.

export default {
  file: "src/monmove.c",
  patches: [
    {
      why: "monster_action: a module monster's turn (dochug) is asked before and reported after; a module may replace it.",
      edits: [
        {
          find: "    int rd = chug ? dochug(mtmp) : 0;\n",
          replace: `    /* extension hook monster_action (API.md §3), js/ext/host.js, around this call of dochug():
       ext_monster_before() is -1 to run dochug() (a native monster, or no listener answered
       false), 0 when a listener answered false (its turn replaced: no dochug(), no "after"),
       1 when the monster died during "before" (as dochug() returns 1 for a death);
       ext_monster_after() reports "after" for a module monster still alive and on the map */
    int rd = !chug ? 0 : ext_monster_before(mtmp);

    if (rd < 0) {
        rd = dochug(mtmp);
        ext_monster_after(mtmp);
    }
`,
        },
      ],
    },
    {
      why: "door_message: the door lines printed here are offered to the extension modules (js/ext/host.js), which may reword them.",
      edits: [
        { find: "            /* if mon has MKoT, disarm door trap; no message given */\n", replace: "            ext_door_site(mtmp->mx, mtmp->my, \"monster\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n            /* if mon has MKoT, disarm door trap; no message given */\n" },
        { find: "mb_trapped(struct monst *mtmp, boolean canseeit)\n{\n", replace: "mb_trapped(struct monst *mtmp, boolean canseeit)\n{\n    ext_door_site(mtmp->mx, mtmp->my, \"monster\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n" }
      ],
    },
  ],
};
