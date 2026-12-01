// src/apply.c: the object_used hook for #apply.

export default {
  file: "src/apply.c",
  patches: [
    {
      why: "object_used apply: #apply of any object is offered to the extension modules first.",
      edits: [
        { find: "        return ECMD_TIME; /* evading your grasp costs a turn; just be\n                             grateful that you don't drop it as well */\n\n    if (obj->oclass == WAND_CLASS)\n", replace: "        return ECMD_TIME; /* evading your grasp costs a turn; just be\n                             grateful that you don't drop it as well */\n\n    {\n        int used = ext_object_used(obj, \"apply\"); /* extension hook object_used apply (API.md §3), js/ext/host.js; -1 for NetHack's own #apply, else the command's ECMD_ result */\n\n        if (used >= 0)\n            return used;\n    }\n    if (obj->oclass == WAND_CLASS)\n" }
      ],
    },
  ],
};
