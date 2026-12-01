// src/getpos.c: getpos()'s loop resumes at its latest iteration (js/phase2/loop-resume.js).

export default {
  file: "src/getpos.c",
  patches: [
    {
      why: "Each iteration of getpos()'s loop starts at a point from which play can be resumed.",
      edits: [
        {
          find: "    boolean rushrun = FALSE;\n\n",
          replace: String.raw`    boolean rushrun = FALSE;
    int nhjs_loop[3] = DUMMY; /* resume point: iterations, msg_given, show_goal_msg */

`,
        },
        {
          find: String.raw`    lock_mouse_buttons(TRUE);
    for (;;) {
`,
          replace: String.raw`    lock_mouse_buttons(TRUE);
    for (;;) {
        extern int nhjs_loop_top(int, int *);

        nhjs_loop[1] = msg_given, nhjs_loop[2] = show_goal_msg;
        /* loop resume point 1 (js/phase2/loop-resume.js): 1 when the host has
           moved the game on to a later iteration, with its locals in nhjs_loop */
        if (nhjs_loop_top(1, nhjs_loop))
            msg_given = nhjs_loop[1], show_goal_msg = nhjs_loop[2];
`,
        },
      ],
    },
  ],
};
