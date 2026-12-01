// src/monst.c: rows after mons[NUMMONS - 1] for the monster types extension modules add.

export default {
  file: "src/monst.c",
  patches: [
    {
      why: "An extension module's monster types are rows of mons[] numbered from NUMMONS, drawn as the type they are like.",
      edits: [
        {
          find: "struct permonst mons[SIZE(mons_init)];\n",
          replace: "struct permonst mons[SIZE(mons_init) + EXT_MAX_MONSTERS];\nshort ext_like_pm[EXT_MAX_MONSTERS]; /* each one's `like` type */\nint ext_num_monsters; /* how many there are */\n\n/* the type a monster type is like (drawn as: display.h glyph_pm) */\nint\next_pm_like(int mnum)\n{\n    return mnum >= NUMMONS ? ext_like_pm[mnum - NUMMONS] : mnum;\n}\n",
        },
      ],
    },
  ],
};
