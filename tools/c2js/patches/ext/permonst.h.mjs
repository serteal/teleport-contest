// include/permonst.h: mons[] has rows for extension monster types.

export default {
  file: "include/permonst.h",
  patches: [
    {
      why: "An extension module's monster types are rows of mons[] numbered from NUMMONS (src/monst.c).",
      edits: [{ find: "extern NEARDATA struct permonst mons[NUMMONS + 1];", replace: "extern NEARDATA struct permonst mons[NUMMONS + 1 + EXT_MAX_MONSTERS];" }],
    },
  ],
};
