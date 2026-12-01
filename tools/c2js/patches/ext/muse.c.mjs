// src/muse.c: attack_monster for another monster's wand.

export default {
  file: "src/muse.c",
  patches: [
    {
      why: "attack_monster: a module monster may evade another monster's wand.",
      edits: [
        { find: "            hits_you = (mtmp == &gy.youmonst);\n\n", replace: "            hits_you = (mtmp == &gy.youmonst);\n\n    if (!ext_attack_monster(mtmp, \"magic:wand\", FALSE)) /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades */\n        return 0;\n" },
      ],
    },
  ],
};
