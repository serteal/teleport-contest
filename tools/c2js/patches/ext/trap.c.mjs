// src/trap.c: a finished boulder level is logged in the branch's name.

export default {
  file: "src/trap.c",
  patches: [
    {
      why: "The game log names a finished level of a branch that replaces Sokoban by the branch (completed 2nd Quendor level).",
      edits: [
        { find: "                           \"completed %d%s Sokoban level\",\n                           sokonum, ordin(sokonum));\n", replace: "                           \"completed %d%s %s level\",\n                           sokonum, ordin(sokonum), /* Replacing Sokoban (API.md §2): ext_branch_noun, js/ext/host.js, else 0 */\n                           ext_branch_noun() ? ext_branch_noun() : \"Sokoban\");\n" }
      ],
    },
  ],
};
