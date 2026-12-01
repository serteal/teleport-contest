// src/dothrow.c: forced flight onto a module's floating support; attack_monster for missiles.

export default {
  file: "src/dothrow.c",
  patches: [
    {
      why: "floatState: a hurtle landing on a module's floating support over water is supported.",
      edits: [
        { find: "    if (is_pool(x, y) && !u.uinwater) {\n        if (is_waterwall(x, y) || !(Levitation || Flying || Wwalking)) {\n", replace: "    if (is_pool(x, y) && !u.uinwater && !ext_floats(x, y)) { /* floatState (API.md §2, export const definition), js/ext/host.js: 1 on the level's floating support */\n        if (is_waterwall(x, y) || !(Levitation || Flying || Wwalking)) {\n" }
      ],
    },
    {
      why: "attack_monster: a module monster may evade an applied polearm's hit or a thrown potion.",
      edits: [
        { find: "            /* attack hits mon */\n            if (hmode == HMON_APPLIED) {", replace: "            /* attack hits mon */\n            if (hmode == HMON_APPLIED /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades the applied polearm's hit (a polearm and a thrown potion ask no hero_attack_monster) */\n                && !ext_attack_monster(mon, \"projectile\", FALSE))\n                return 0;\n            if (hmode == HMON_APPLIED) {" },
        { find: "               && (guaranteed_hit || ACURR(A_DEX) > rnd(25))) {\n        potionhit(mon, obj, POTHIT_HERO_THROW);\n", replace: "               && (guaranteed_hit || ACURR(A_DEX) > rnd(25))) {\n        if (!ext_attack_monster(mon, \"projectile\", FALSE)) /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades the thrown potion (no potionhit()) */\n            return 0;\n        potionhit(mon, obj, POTHIT_HERO_THROW);\n" },
      ],
    },
  ],
};
