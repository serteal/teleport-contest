// src/read.c: reading a module book; attack_monster for charm monster and cause fear.

export default {
  file: "src/read.c",
  patches: [
    {
      why: "object_used read: reading a module book is its module's; otherwise You have a strange feeling (one turn).",
      edits: [
        { find: "    if (scroll->oclass == SPBOOK_CLASS) {\n        return study_book(scroll) ? ECMD_TIME : ECMD_OK;\n", replace: "    if (scroll->oclass == SPBOOK_CLASS) {\n        int used = ext_object_used(scroll, \"read\"); /* extension hook object_used read (API.md §3), js/ext/host.js; -1 but for a module book, then ECMD_TIME (a strange feeling when no listener used it) */\n\n        if (used >= 0)\n            return used;\n        return study_book(scroll) ? ECMD_TIME : ECMD_OK;\n" }
      ],
    },
    {
      why: "A blind hero reading a module novel feels words, as for the novel.",
      edits: [
        { find: "        if (otyp == SPE_NOVEL)\n            /* unseen novels", replace: "        if (otyp == SPE_NOVEL || ext_otyp_like(otyp) == SPE_NOVEL)\n            /* unseen novels" }
      ],
    },
    {
      why: "attack_monster: a module monster may evade the charm monster and cause fear spells.",
      edits: [
        { find: "    int was_tame = mtmp->mtame;\n    unsigned was_peaceful = mtmp->mpeaceful;\n\n", replace: "    int was_tame = mtmp->mtame;\n    unsigned was_peaceful = mtmp->mpeaceful;\n\n    if (sobj->otyp == SPE_CHARM_MONSTER /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades */\n        && !ext_attack_monster(mtmp, \"magic:charm\", FALSE))\n        return 0;\n" },
        { find: "        if (cansee(mtmp->mx, mtmp->my)) {\n            if (confused || scursed) {\n", replace: "        if (cansee(mtmp->mx, mtmp->my)\n            && (otyp != SPE_CAUSE_FEAR /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades */\n                || ext_attack_monster(mtmp, \"magic:fear\", FALSE))) {\n            if (confused || scursed) {\n" },
      ],
    },
  ],
};
