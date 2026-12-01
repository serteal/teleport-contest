// src/end.c: a module monster type's killer names the death; the branch's stash at the end.

export default {
  file: "src/end.c",
  patches: [
    {
      why: "A death notice names a module monster type by its killer (killed by a/an <killer>), the whole name replaced.",
      edits: [
        { find: "    Strcpy(svk.killer.name, buf);\n\n    /* might need to fix up multi_reason", replace: "    if (ext_killer(mtmp)) { /* content killer (API.md §2, export const content), js/ext/host.js: the type's killer, else 0 */\n        Strcpy(buf, ext_killer(mtmp));\n        svk.killer.format = KILLED_BY_AN;\n    }\n    Strcpy(svk.killer.name, buf);\n\n    /* might need to fix up multi_reason" }
      ],
    },
    {
      why: "stashState: the branch's end-of-game stash is identified, disclosed with the possessions and scored as carried gold, gems and artifacts.",
      edits: [
        { find: "    clearlocks();\n\n    if (have_windows)\n", replace: "    ext_stash_fetch(); /* stashState (API.md §2, export const definition), js/ext/host.js: a stash on a saved level is taken out before its file goes */\n    clearlocks();\n\n    if (have_windows)\n" },
        { find: "                    obj->spe = 0; /* ordinary box with cat corpse in it */\n            }\n        }\n\n        if (strcmp(flags.end_disclose, \"none\"))\n", replace: "                    obj->spe = 0; /* ordinary box with cat corpse in it */\n            }\n        }\n        ext_stash_identify(); /* stashState (API.md §2), js/ext/host.js: each stash identified, like the pack */\n\n        if (strcmp(flags.end_disclose, \"none\"))\n" },
        { find: "    if (gi.invent && !done_stopprint) {\n        if (taken)\n", replace: "    if ((gi.invent || ext_stash(0)) && !done_stopprint) { /* stashState (API.md §2), js/ext/host.js: ext_stash(i) is the i-th stash, null after the last */\n        if (taken)\n" },
        { find: "            container_contents(gi.invent, TRUE, TRUE, FALSE);\n        }\n        if (c == 'q')\n", replace: "            container_contents(gi.invent, TRUE, TRUE, FALSE);\n            ext_stash_contents(); /* stashState (API.md §2), js/ext/host.js: each stash's contents, alone */\n        }\n        if (c == 'q')\n" },
        { find: "        umoney += hidden_gold(TRUE); /* accumulate gold from containers */\n", replace: "        umoney += hidden_gold(TRUE); /* accumulate gold from containers */\n        { /* stashState (API.md §2): each stash's gold counts as carried (ext_stash, js/ext/host.js) */\n            int si;\n            struct obj *sb;\n\n            for (si = 0; (sb = ext_stash(si)) != 0; si++)\n                umoney += contained_gold(sb, TRUE);\n        }\n" },
        { find: "        get_valuables(gi.invent);\n", replace: "        get_valuables(gi.invent);\n        { /* stashState (API.md §2): each stash's gems count as carried (ext_stash, js/ext/host.js) */\n            int si;\n            struct obj *sb;\n\n            for (si = 0; (sb = ext_stash(si)) != 0; si++)\n                get_valuables(sb->cobj);\n        }\n" },
        { find: "        artifact_score(gi.invent, TRUE, endwin);\n", replace: "        artifact_score(gi.invent, TRUE, endwin);\n        { /* stashState (API.md §2): each stash's artifacts score as carried (ext_stash, js/ext/host.js) */\n            int si;\n            struct obj *sb;\n\n            for (si = 0; (sb = ext_stash(si)) != 0; si++)\n                artifact_score(sb->cobj, TRUE, endwin);\n        }\n" },
        { find: "            artifact_score(gi.invent, FALSE, endwin); /* list artifacts */\n", replace: "            artifact_score(gi.invent, FALSE, endwin); /* list artifacts */\n        if (!done_stopprint) { /* stashState (API.md §2): each stash's artifacts listed (ext_stash, js/ext/host.js) */\n            int si;\n            struct obj *sb;\n\n            for (si = 0; (sb = ext_stash(si)) != 0; si++)\n                artifact_score(sb->cobj, FALSE, endwin);\n        }\n" }
      ],
    },
  ],
};
