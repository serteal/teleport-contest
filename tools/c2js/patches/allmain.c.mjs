// src/allmain.c: the session driver (tools/c2js/host/nhjs_tty_api.c) runs the game loop.

export default {
  file: "src/allmain.c",
  patches: [
    {
      why: "moveloop_preamble() and maybe_do_tutorial() stay exported, as the port has had them.",
      edits: [
        {
          find: "staticfn void moveloop_preamble(boolean);",
          replace: "void moveloop_preamble(boolean);",
        },
        {
          find: "staticfn void maybe_do_tutorial(void);",
          replace: "void maybe_do_tutorial(void);",
        },
        {
          find: "staticfn void\nmoveloop_preamble(boolean resuming)",
          replace: "void\nmoveloop_preamble(boolean resuming)",
        },
        {
          find: "staticfn void\nmaybe_do_tutorial(void)",
          replace: "void\nmaybe_do_tutorial(void)",
        },
      ],
    },
    {
      why: "moveloop() hands the game loop over to the session driver, which calls moveloop_start().",
      edits: [
        {
          find: String.raw`moveloop(boolean resuming)
{
`,
          replace: String.raw`moveloop(boolean resuming)
{
    extern void nhjs_moveloop_entry(boolean);

    nhjs_moveloop_entry(resuming); /* the session driver (sys/c2js/nhjs_tty_api.c) runs
                                      moveloop_start() and the loop; does not return */
}

/* what moveloop() does before its loop */
void
moveloop_start(boolean resuming)
{
`,
        },
        {
          find: String.raw`
    for (;;) {
        moveloop_core();
    }
}
`,
          replace: "}\n",
        },
      ],
    },
    {
      why: "Every moveloop_core() iteration starts at a point from which play can be resumed.",
      edits: [
        {
          find: String.raw`moveloop_core(void)
{
    boolean monscanmove = FALSE;
`,
          replace: String.raw`moveloop_core(void)
{
    boolean monscanmove = FALSE;
    extern void nhjs_moveloop_boundary(void);

    nhjs_moveloop_boundary(); /* the host snapshots the game here and resumes from it
                                 (js/phase2/session.js atBoundary(), js/host/game.js) */
`,
        },
      ],
    },
    {
      why: "Play can also be resumed where the game is about to read a command, after the monsters' moves and the once-per-turn work.",
      edits: [
        {
          find: "void maybe_do_tutorial(void);\n",
          replace: "void maybe_do_tutorial(void);\nvoid moveloop_core_end(void);\n",
        },
        {
          find: String.raw`        rhack(0);
    }
    if (u.utotype)       /* change dungeon level */`,
          replace: String.raw`        nhjs_command_boundary(); /* the session snapshots the game here and resumes
                                    it with rhack() and moveloop_core_end() */
        rhack(0);
    }
    moveloop_core_end();
}

/* the rest of moveloop_core(), after the command */
void
moveloop_core_end(void)
{
    if (u.utotype)       /* change dungeon level */`,
        },
        {
          find: "    extern void nhjs_moveloop_boundary(void);\n",
          replace: "    extern void nhjs_moveloop_boundary(void), nhjs_command_boundary(void);\n",
        },
      ],
    },
  ],
};
