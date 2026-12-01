// src/uhitm.c: the attack hooks for the hero's melee and missiles.

export default {
  file: "src/uhitm.c",
  patches: [
    {
      why: "attack_monster / hero_attack_monster: a melee attack of the hero may be refused by an extension module (the turn is spent).",
      edits: [
        { find: "    /* possibly set in attack_checks;\n       examined in known_hitum, called via hitum or hmonas below */\n    go.override_confirmation = FALSE;\n", replace: "    if (!ext_attack_monster(mtmp, \"melee\", TRUE)) /* extension hooks attack_monster, hero_attack_monster (API.md §3), js/ext/host.js; 0 refuses the attack: do_attack() returns TRUE, the hero's turn spent with no blow */\n        return TRUE;\n    /* possibly set in attack_checks;\n       examined in known_hitum, called via hitum or hmonas below */\n    go.override_confirmation = FALSE;\n" }
      ],
    },
    {
      why: "attack_monster / hero_attack_monster: a thrown or kicked object that hits may have its damage refused by an extension module.",
      edits: [
        { find: "    anger_guards = (mon->mpeaceful\n", replace: "    if ((thrown == HMON_THROWN || thrown == HMON_KICKED)\n        && !ext_attack_monster(mon, \"projectile\", TRUE)) /* extension hooks attack_monster, hero_attack_monster (API.md §3), js/ext/host.js; 0 refuses the hit: no damage, hmon() returns TRUE (the monster lives) */\n        return TRUE;\n    anger_guards = (mon->mpeaceful\n" }
      ],
    },
  ],
};
