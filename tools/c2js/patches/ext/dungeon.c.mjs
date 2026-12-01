// src/dungeon.c: a module level's displayName in the wizard's listings; #overview's Solved.

export default {
  file: "src/dungeon.c",
  patches: [
    {
      why: "The wizard level-teleport menu, dungeon listing and overview label a module level by its displayName.",
      edits: [
        {
          find: "                    slev->proto, depth(&slev->dlevel));\n",
          replace: "                    ext_level_name(slev->proto), depth(&slev->dlevel)); /* level.displayName (API.md §2), js/ext/host.js; proto without one */\n",
        },
        {
          find: "            Sprintf(eos(buf), \" [%s]\", slev->proto);\n",
          replace: "            Sprintf(eos(buf), \" [%s]\", ext_level_name(slev->proto)); /* level.displayName (API.md §2), js/ext/host.js */\n",
        },
      ],
    },
    {
      why: "#overview shows a module level solved when its completionState is true.",
      edits: [
        { find: "                mptr->flags.sokosolved ? \"Solved\" : \"Unsolved\");\n", replace: "                ext_level_solved(mptr->lev.dnum, mptr->lev.dlevel, /* level.completionState (API.md §2), js/ext/host.js: true when its state is; sokosolved off the branch */\n                                 mptr->flags.sokosolved) ? \"Solved\" : \"Unsolved\");\n" },
      ],
    },
  ],
};
