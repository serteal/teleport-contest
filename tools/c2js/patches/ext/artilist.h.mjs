// include/artilist.h: room before the terminator of artilist[] for extension artifacts.

export default {
  file: "include/artilist.h",
  patches: [
    {
      why: "An extension module's artifacts follow NetHack's in artilist[], before its terminator.",
      edits: [
        {
          find: "static NEARDATA struct artifact artilist[] = {\n#endif /* MAKEDEFS_C || MDLIB_C */",
          replace: "static NEARDATA struct artifact artilist[1 + NROFARTIFACTS + EXT_MAX_ARTIFACTS + 1] = {\n#endif /* MAKEDEFS_C || MDLIB_C */",
        },
      ],
    },
  ],
};
