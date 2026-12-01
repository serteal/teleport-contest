// src/objnam.c: names of module artifacts, boxes that hold nothing and novels.

export default {
  file: "src/objnam.c",
  patches: [
    {
      why: "A module artifact declared identified reads by its proper name whatever the hero knows of its curse status and lock.",
      edits: [
        { find: "        if (not_fully_identified(obj))\n            return FALSE;\n    }\n    return TRUE;\n}\n", replace: "        if (!ext_artifact_known(obj) /* content.artifacts identified (API.md §2), js/ext/host.js: 1 for one declared identified once all but its curse status and lock is known */\n            && not_fully_identified(obj))\n            return FALSE;\n    }\n    return TRUE;\n}\n" }
      ],
    },
    {
      why: "A module box declared holds: false is never called empty.",
      edits: [
        { find: "             : ((Is_container(obj) || obj->otyp == STATUE)\n", replace: "             : (((Is_container(obj) && !ext_holds_nothing(obj->otyp)) /* content holds: false (API.md §2), js/ext/host.js */\n                 || obj->otyp == STATUE)\n" }
      ],
    },
    {
      why: "A module type like the novel keeps the novel's naming (its own name, a book when unseen).",
      edits: [
        { find: "        if (typ == SPE_NOVEL) { /* 3.6 tribute */\n", replace: "        if (typ == SPE_NOVEL || ext_otyp_like(typ) == SPE_NOVEL) { /* 3.6 tribute */\n" }
      ],
    },
    {
      why: "A wish names a module object type by its name: the search runs to the end of objects[] (API.md: Never random...).",
      edits: [
        { find: "    short validobjs[NUM_OBJECTS];\n", replace: "    short validobjs[NUM_OBJECTS + EXT_MAX_OBJECTS];\n" },
        { find: "        lo = MAXOCLASSES; /* STRANGE_OBJECT + 1; */\n        hi = NUM_OBJECTS - 1;\n", replace: "        lo = MAXOCLASSES; /* STRANGE_OBJECT + 1; */\n        hi = NUM_OBJECTS + ext_num_objects - 1; /* module object types too (API.md §2) */\n" },
      ],
    },
  ],
};
