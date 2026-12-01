// src/mthrowu.c: attack_monster for a missile reaching a monster.

export default {
  file: "src/mthrowu.c",
  patches: [
    {
      why: "attack_monster: a module monster may evade a missile, which then flies on or drops there.",
      edits: [
        { find: "        observe_object(otmp);\n\n    tmp = 5 + find_mac(mtmp)", replace: "        observe_object(otmp);\n    if (!ext_attack_monster(mtmp, \"projectile\", FALSE)) /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades the missile: ohitmon() returns 0, a miss (it drops, or flies on with range left) */\n        return 0;\n\n    tmp = 5 + find_mac(mtmp)" },
      ],
    },
  ],
};
