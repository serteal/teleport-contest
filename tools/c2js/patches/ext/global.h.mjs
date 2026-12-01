// include/global.h: room in NetHack's tables for the types extension modules add.

export default {
  file: "include/global.h",
  patches: [
    {
      why: "objects[], mons[] and artilist[] have room after NetHack's own types for those extension modules add (js/ext/content.js).",
      edits: [
        {
          find: "#define ROWNO 21\n",
          replace: "#define ROWNO 21\n\n/* room for the types extension modules add after NetHack's own (API.md §2, export const content; js/ext/content.js) */\n#define EXT_MAX_OBJECTS 32\n#define EXT_MAX_MONSTERS 32\n#define EXT_MAX_ARTIFACTS 8\n",
        },
      ],
    },
  ],
};
