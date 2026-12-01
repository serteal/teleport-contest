// src/zap.c: the attack hooks for immediate magic and rays; door_message sites.

export default {
  file: "src/zap.c",
  patches: [
    {
      why: "hero_attack_monster: an immediate beam (wand, spell, broken wand, potion of polymorph) on a monster may be refused by an extension module.",
      edits: [
        {
          find: "         && is_cmap_door((monst)->mappearance)))\n\n    if (engulfing_u(mtmp))\n",
          replace: "         && is_cmap_door((monst)->mappearance)))\n\n    if (!ext_zap_monster(mtmp, otmp)) /* extension hooks attack_monster, hero_attack_monster (API.md §3), js/ext/host.js; 0 refuses the beam: bhitm() returns 0, as for a monster it does not affect */\n        return 0;\n    if (engulfing_u(mtmp))\n",
        },
      ],
    },
    {
      why: "attack_monster / hero_attack_monster: a ray reaching a monster may be refused by an extension module; it then passes through.",
      edits: [
        { find: "            if (!forcemiss && zap_hit(find_mac(mon), spell_type)) {\n", replace: "            if (!ext_ray_at(mon, type)) { /* extension hooks attack_monster, hero_attack_monster (API.md §3), js/ext/host.js (the latter for the hero's rays, not one turned to the steed); 0 refuses the ray */\n                ; /* it neither hits nor misses: the ray passes on through the monster's square */\n            } else if (!forcemiss && zap_hit(find_mac(mon), spell_type)) {\n" }
      ],
    },
    {
      why: "door_message: the door lines printed here are offered to the extension modules (js/ext/host.js), which may reword them.",
      edits: [
        { find: "    struct rm *lev = &levl[x][y];\n    boolean see_it = cansee(x, y), yourzap;\n", replace: "    struct rm *lev = &levl[x][y];\n    boolean see_it = (ext_door_site(x, y, \"magic\"), cansee(x, y)), yourzap; /* door_message site (API.md §3), js/ext/host.js */\n" },
        { find: "            if (cansee(x, y)) {\n                pline(\"Probing reveals a secret door.\");\n", replace: "            if (cansee(x, y)) {\n                ext_door_site(x, y, \"magic\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n                pline(\"Probing reveals a secret door.\");\n" }
      ],
    },
  ],
};
