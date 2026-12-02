// win/tty/getline.c: the extended-command prompt for undo and redo (phase2/UNDO.md); the
// loops of text entry (getlin() and the # prompt) and of --More-- resume at their latest
// iteration (js/phase2/loop-resume.js).

export default {
  file: "win/tty/getline.c",
  patches: [
    {
      why: "With the undo option on, #undo N and #redo N take a count, kept for doundo() and doredo().",
      edits: [
        {
          find: "    (void) mungspaces(buf);\n",
          replace: String.raw`    (void) mungspaces(buf);
    if (iflags.undo) {
        extern void nhjs_cut_extcmd_count(char *);

        nhjs_cut_extcmd_count(buf); /* "undo 87" -> "undo", 87 kept for
                                       doundo() (UNDO.md, "#undo and #redo") */
    }
`,
        },
      ],
    },
    {
      why: "The # prompt cancelled with Esc or left empty is reported to the JS host: it is no move.",
      edits: [
        {
          find: String.raw`        if (nmatches != -1)
            pline("%s%.60s: unknown extended command.",
                  visctrl(extcmd_char[0]), buf);
        return -1;
`,
          replace: String.raw`        extern void nhjs_extcmd_cancelled(void);

        if (nmatches != -1)
            pline("%s%.60s: unknown extended command.",
                  visctrl(extcmd_char[0]), buf);
        else
            nhjs_extcmd_cancelled(); /* Esc or an empty line: no move (UNDO.md,
                                        "Cancelling"), js/phase2/session.js */
        return -1;
`,
        },
      ],
    },
    {
      why: "Each iteration of hooked_tty_getlin()'s loop (getlin() and the # prompt) starts at a point from which play can be resumed.",
      edits: [
        {
          find: "    boolean doprev = FALSE;\n\n",
          replace: String.raw`    boolean doprev = FALSE;
    int nhjs_loop[3] = DUMMY; /* resume point: iterations, bufp - obufp, doprev */

`,
        },
        {
          find: "    for (;;) {\n        (void) fflush(stdout);\n",
          replace: String.raw`    for (;;) {
        extern int nhjs_loop_top(int, int *);

        nhjs_loop[1] = (int) (bufp - obufp), nhjs_loop[2] = doprev;
        /* loop resume point 4 (js/phase2/loop-resume.js) */
        if (nhjs_loop_top(4, nhjs_loop))
            bufp = obufp + nhjs_loop[1], doprev = nhjs_loop[2];
        (void) fflush(stdout);
`,
        },
      ],
    },
    {
      why: "Each key xwaitforspace() reads (a --More-- turning down keys it does not take) is read at a point from which play can be resumed.",
      edits: [
        {
          find: "    int c, x = ttyDisplay ? (int) ttyDisplay->dismiss_more : '\\n';\n\n    morc = 0;\n    while (\n",
          replace: String.raw`    int c, x = ttyDisplay ? (int) ttyDisplay->dismiss_more : '\n';
    int nhjs_loop[1] = DUMMY; /* resume point: iterations */
    extern int nhjs_loop_top(int, int *);

    morc = 0;
    /* loop resume point 6 (js/phase2/loop-resume.js); no locals to restore */
    while ((nhjs_loop_top(6, nhjs_loop), 1) &&
`,
        },
      ],
    },
  ],
};
