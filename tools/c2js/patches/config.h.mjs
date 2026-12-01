// include/config.h: save-file compression; the work-in-progress build's debugging aids.
//
// makedefs compiles this header too; the change applies to the game only (NHJS_PORT, defined
// by tools/nh2js when it parses the game).

export default {
  file: "include/config.h",
  patches: [
    {
      why: "Saved games and bones files are written uncompressed.",
      edits: [
        {
          find: "#endif\n\n#ifndef COMPRESS\n",
          replace: `#endif

#ifdef NHJS_PORT
/* no external compression program: files are written uncompressed */
#undef COMPRESS
#endif

#ifndef COMPRESS
`,
        },
      ],
    },
    {
      // EXTRA_SANITY_CHECKS (on in the work-in-progress build) adds impossible() checks of the
      // game's own invariants, and PANICTRACE a backtrace (gdb or libc) when the game panics.
      // Both are debugging aids: a correct game never trips an extra check, so leaving them out
      // changes no game, only removes code; the port has no debugger or backtrace to call.
      why: "The game is built without the work-in-progress build's extra sanity checks and panic backtrace.",
      edits: [
        {
          find: "#define EXTRA_SANITY_CHECKS\n#endif\n",
          replace: `#define EXTRA_SANITY_CHECKS
#endif
#ifdef NHJS_PORT
/* no debugging aids: extra invariant checks, panic backtraces */
#undef EXTRA_SANITY_CHECKS
#define NOPANICTRACE
#endif
`,
        },
      ],
    },
  ],
};
