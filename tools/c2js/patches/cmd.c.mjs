// src/cmd.c: the #bugreport command; #undo and #redo; cancelling the extmenu menu.

export default {
  file: "src/cmd.c",
  patches: [
    {
      why: "#bugreport is an extended command; dobugreport() (nhjs_host.c) says it cannot send a report.",
      edits: [
        {
          find: "#endif /* DUMB */\n",
          replace: "#endif /* DUMB */\nextern int dobugreport(void);\n",
        },
        {
          find: String.raw`#ifdef CRASHREPORT
    { '\0',   "bugreport", "file a bug report",
              dobugreport, GENERALCMD | NOFUZZERCMD, NULL },
#endif
`,
          replace: String.raw`    { '\0',   "bugreport", "file a bug report",
              dobugreport, GENERALCMD | NOFUZZERCMD, NULL },
`,
        },
      ],
    },
    {
      why: "#undo [N] and #redo [N] ask the JS host to undo or redo N moves (js/phase2/session.js).",
      edits: [
        {
          find: String.raw`/* #undo and #redo: listed so that the extended-command table matches a
   port that implements undo; this build keeps no history, so here they do
   nothing.  Not autocompleted, so #u is still #untrap and #r #ride. */
staticfn int
doundo(void)
{
    return ECMD_OK;
}

staticfn int
doredo(void)
{
    return ECMD_OK;
}
`,
          replace: String.raw`/* #undo [N] and #redo [N] (UNDO.md): the JS host takes back or replays N
   moves once this one is over (nhjs_tty_api.c nhjs_history_command(),
   js/phase2/session.js answer()).  Not autocompleted, so #u is still
   #untrap and #r stays ambiguous between #ride and #rub.  The count is
   cut off the typed line before the lookup (getline.c patch,
   nhjs_cut_extcmd_count()), and only while the undo option is on. */
staticfn int
doundo(void)
{
    extern void nhjs_history_command(int);

    nhjs_history_command(1);
    return ECMD_OK;
}

staticfn int
doredo(void)
{
    extern void nhjs_history_command(int);

    nhjs_history_command(2);
    return ECMD_OK;
}
`,
        },
      ],
    },
    {
      why: "Cancelling the extmenu menu is reported to the JS host: like an empty # prompt, it is no move.",
      edits: [
        {
          find: "            } else\n                ret = -1;\n",
          replace: String.raw`            } else {
                extern void nhjs_extcmd_cancelled(void);

                nhjs_extcmd_cancelled(); /* no move (UNDO.md, "Cancelling"):
                                            js/phase2/session.js answer() */
                ret = -1;
            }
`,
        },
      ],
    },
  ],
};
