// src/insight.c: the undo conduct (phase2/UNDO.md, "Undo conduct").

export default {
  file: "src/insight.c",
  patches: [
    {
      why: "#conduct and the end-of-game disclosure list \"You have used undo once.\" while the undo conduct is above zero.",
      edits: [
        {
          find: "    show_achievements(final);\n",
          replace: String.raw`    /* the undo conduct (UNDO.md, "Undo conduct"), raised by the JS host
       (js/phase2/session.js keyRead()) */
    if (u.uconduct.reserved1) {
        Sprintf(buf, " undo %s", N_times(u.uconduct.reserved1, bufN));
        enl_msg(You_, "have used", "used", buf, "");
    }

    show_achievements(final);
`,
        },
      ],
    },
  ],
};
