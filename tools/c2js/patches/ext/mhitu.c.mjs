// src/mhitu.c: the monster_attack_hero hook.

export default {
  file: "src/mhitu.c",
  patches: [
    {
      why: "monster_attack_hero: each attack slot of a module monster may be skipped by its module.",
      edits: [
        { find: "            || (gs.skipdrin && mattk->aatyp == AT_TENT\n                && mattk->adtyp == AD_DRIN))\n            continue;\n\n        switch (mattk->aatyp) {\n", replace: "            || (gs.skipdrin && mattk->aatyp == AT_TENT\n                && mattk->adtyp == AD_DRIN))\n            continue;\n        { /* extension hook monster_attack_hero (API.md §3), js/ext/host.js; 0 skips the slot, 2 a listener killed the attacker, 1 attacks; AT_NONE slots are not asked */\n            int ext = mattk->aatyp == AT_NONE ? 1 : ext_monster_attack_hero(mtmp, i + 1);\n\n            if (ext == 2)\n                return 1;\n            if (!ext)\n                continue;\n        }\n\n        switch (mattk->aatyp) {\n" }
      ],
    },
  ],
};
