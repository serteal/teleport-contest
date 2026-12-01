// src/do.c: the level_leave, level_travel and hero_climb hooks; api.transfer's landing.

export default {
  file: "src/do.c",
  patches: [
    {
      why: "level_leave: the extension modules see the hero leave a level, after NetHack's own leave callbacks.",
      edits: [
        {
          find: "    /* tethered movement makes level change while trapped feasible */\n",
          replace: "    ext_level_leave(); /* extension hook level_leave (API.md §3), js/ext/host.js; every listener runs, no answer */\n\n    /* tethered movement makes level change while trapped feasible */\n",
        },
      ],
    },
    {
      why: "level_travel: the extension modules see the hero arrive, at the end of goto_level().",
      edits: [{ find: "    (void) pickup(1);\n    return;\n}\n", replace: "    (void) pickup(1);\n    ext_level_travel(new); /* extension hook level_travel (API.md §3), js/ext/host.js; every listener runs, no answer */\n    return;\n}\n" }],
    },
    {
      why: "An api.transfer landing square is taken after the arrival, before the transfer's message.",
      edits: [
        {
          find: "        goto_level(&dest, !!(typmask & UTOTYPE_ATSTAIRS),\n                   !!(typmask & UTOTYPE_FALLING),\n                   !!(typmask & UTOTYPE_PORTAL));\n",
          replace: "        goto_level(&dest, !!(typmask & UTOTYPE_ATSTAIRS),\n                   !!(typmask & UTOTYPE_FALLING),\n                   !!(typmask & UTOTYPE_PORTAL));\n        ext_transfer_landing(); /* api.transfer's at square (API.md §5), js/ext/api.js transferLanding(): the hero is moved there; no answer */\n",
        },
      ],
    },
    {
      why: "hero_climb: < where there is no way up asks the extension modules; one may spend the turn instead of the refusal.",
      edits: [
        {
          find: "    if (!stway || (stway && !stway->up)) {\n        You_cant(\"go up here.\");",
          replace: "    if (!stway || (stway && !stway->up)) {\n        if (!ext_hero_climb(u.ux, u.uy)) /* extension hook hero_climb (API.md §3), js/ext/host.js; 0 spends the turn instead of the refusal, 1 refuses */\n            return ECMD_TIME;\n        You_cant(\"go up here.\");",
        },
      ],
    },
  ],
};
