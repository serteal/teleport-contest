// src/artifact.c: artiexist[] and artidisco[] rows for extension artifacts.

export default {
  file: "src/artifact.c",
  patches: [
    {
      why: "An extension artifact exists, is found and is discovered as NetHack's own are.",
      edits: [
        {
          find: "static struct arti_info artiexist[1 + NROFARTIFACTS];",
          replace: "static struct arti_info artiexist[1 + NROFARTIFACTS + EXT_MAX_ARTIFACTS];",
        },
        {
          find: "static xint16 artidisco[NROFARTIFACTS];",
          replace: "static xint16 artidisco[NROFARTIFACTS + EXT_MAX_ARTIFACTS];\n\n/* rows of artilist[] and artiexist[] for module artifacts (API.md §2, content.artifacts), used by js/ext/content.js and js/ext/api.js */\nstruct artifact *\next_artilist(int i)\n{\n    return &artilist[i];\n}\n\nstruct arti_info *\next_artiexist(int i)\n{\n    return &artiexist[i];\n}",
        },
      ],
    },
    {
      why: "object_used invoke: invoking a module object declared invokable is its module's; otherwise Nothing happens (one turn).",
      edits: [
        {
          find: "    if (!obj) {\n        impossible(\"arti_invoke without obj\");\n        return ECMD_OK;\n    }\n",
          replace: "    if (!obj) {\n        impossible(\"arti_invoke without obj\");\n        return ECMD_OK;\n    }\n    {\n        int used = ext_object_used(obj, \"invoke\"); /* extension hook object_used invoke (API.md §3), js/ext/host.js; -1 but for an invokable module object, then ECMD_TIME (Nothing happens. when no listener used it) */\n\n        if (used >= 0)\n            return used;\n    }\n",
        },
      ],
    },
    {
      why: "#invoke offers a module object type declared invokable.",
      edits: [
        { find: "        || (obj->otyp == FAKE_AMULET_OF_YENDOR && !obj->known))\n        return GETOBJ_SUGGEST;\n", replace: "        || (obj->otyp == FAKE_AMULET_OF_YENDOR && !obj->known)\n        || ext_invokable(obj->otyp)) /* content invokable (API.md §2, export const content), js/ext/host.js: 1 for a module type declared invokable */\n        return GETOBJ_SUGGEST;\n" }
      ],
    },
    {
      why: "An extension artifact counts as existing (nartifact_exist, a wish's rn2), is named (artiname) and can be found, as NetHack's own.",
      edits: [
        { find: "    for (i = 1; i <= NROFARTIFACTS; ++i)\n        if (artiexist[i].exists)\n", replace: "    for (i = 1; artilist[i].otyp; ++i) /* to artilist[]'s terminator: module artifacts too (API.md §2, content.artifacts) */\n        if (artiexist[i].exists)\n" },
        { find: "    if (artinum <= 0 || artinum > NROFARTIFACTS)\n        return \"\";\n", replace: "    if (artinum <= 0 || !artilist[artinum].otyp) /* module artifacts too (API.md §2, content.artifacts) */\n        return \"\";\n" },
        { find: "    if (a < 1 || a > NROFARTIFACTS)\n        impossible(\"found_artifact: invalid", replace: "    if (a < 1 || !artilist[a].otyp) /* module artifacts too (API.md §2, content.artifacts) */\n        impossible(\"found_artifact: invalid" },
      ],
    },
  ],
};
