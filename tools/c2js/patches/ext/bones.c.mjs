// src/bones.c: no bones from a level with a module type.

export default {
  file: "src/bones.c",
  patches: [
    {
      why: "No bones file is made from a level holding a module object or monster type.",
      edits: [
        { find: "    if (no_bones_level(&u.uz))\n        return FALSE; /* no bones for specific levels */\n", replace: "    if (no_bones_level(&u.uz))\n        return FALSE; /* no bones for specific levels */\n    if (ext_level_has_types()) /* no bones (API.md §2, Types made like a native one), js/ext/host.js: 1 when the level or the pack holds a module type */\n        return FALSE;\n" }
      ],
    },
  ],
};
