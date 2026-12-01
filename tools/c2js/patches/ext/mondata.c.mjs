// src/mondata.c: a monster name names a module monster type too.

export default {
  file: "src/mondata.c",
  patches: [
    {
      why: "name_to_mon() finds a module monster type by its name (level builders, wizard mode's ^G).",
      edits: [
        {
          find: "    for (len = 0, i = LOW_PM; i < NUMMONS; i++) {\n",
          replace: "    for (len = 0, i = LOW_PM; i < NUMMONS + ext_num_monsters; i++) {\n",
        },
      ],
    },
  ],
};
