// win/tty/getline.c: the extended-command prompt for undo and redo (phase2/UNDO.md).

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
  ],
};
