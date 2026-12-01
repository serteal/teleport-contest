// src/sp_lev.c: a level builder names a module type as it names NetHack's own.

export default {
  file: "src/sp_lev.c",
  patches: [
    {
      why: "des.object and des.monster find a module object or monster type by its name (api.des.object, api.des.monster).",
      edits: [
        {
          find: "        for (i = 0; i < NUM_OBJECTS; i++) {\n            objname = OBJ_NAME(objects[i]);\n",
          replace: "        for (i = 0; i < NUM_OBJECTS + ext_num_objects; i++) {\n            objname = OBJ_NAME(objects[i]);\n",
        },
        {
          find: "    i = name_to_monplus(s, (const char **) 0, &mgend);\n    if (i >= LOW_PM && i < NUMMONS) {\n",
          replace: "    i = name_to_monplus(s, (const char **) 0, &mgend);\n    if (i >= LOW_PM && i < NUMMONS + ext_num_monsters) {\n",
        },
      ],
    },
  ],
};
