// include/decl.h: a mvitals[] row for each monster type extension modules add.

export default {
  file: "include/decl.h",
  patches: [
    {
      why: "A module monster type has its own birth and death counts (mvitals).",
      edits: [{ find: "    struct mvitals mvitals[NUMMONS];\n", replace: "    struct mvitals mvitals[NUMMONS + EXT_MAX_MONSTERS];\n" }],
    },
  ],
};
