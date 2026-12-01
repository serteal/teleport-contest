// src/potion.c: the object_used hook for #dip.

export default {
  file: "src/potion.c",
  patches: [
    {
      why: "object_used dip: dipping a module object is offered to its module first.",
      edits: [
        { find: "    const char *shortestname; /* last resort obj name for prompt */\n    uchar here = levl[u.ux][u.uy].typ;\n", replace: "    const char *shortestname; /* last resort obj name for prompt */\n    int dipped; /* object_used dip's answer */\n    uchar here = levl[u.ux][u.uy].typ;\n" },
        { find: "        return ECMD_OK;\n\n    is_hands = (obj == &hands_obj);\n", replace: "        return ECMD_OK;\n    if ((dipped = ext_object_used(obj, \"dip\")) >= 0) /* extension hook object_used dip (API.md §3), js/ext/host.js; -1 for NetHack's own #dip, else ECMD_TIME (handled) */\n        return dipped;\n\n    is_hands = (obj == &hands_obj);\n" }
      ],
    },
  ],
};
