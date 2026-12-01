// src/wizcmds.c: the loops of #wizsmell and #wiztelekinesis, which call getpos() for one pick
// after another, resume at their latest iteration (js/phase2/loop-resume.js).

export default {
  file: "src/wizcmds.c",
  patches: [
    {
      why: "Each iteration of wiz_telekinesis()'s loop starts at a point from which play can be resumed.",
      edits: [
        {
          find: String.raw`    struct monst *mtmp = (struct monst *) 0;

    cc.x = u.ux;
    cc.y = u.uy;

    pline("Pick a monster to hurtle.");
    do {
`,
          replace: String.raw`    struct monst *mtmp = (struct monst *) 0;
    int nhjs_loop[1] = DUMMY; /* resume point: iterations */

    cc.x = u.ux;
    cc.y = u.uy;

    pline("Pick a monster to hurtle.");
    do {
        extern int nhjs_loop_top(int, int *);

        /* loop resume point 2 (js/phase2/loop-resume.js); no locals to restore */
        (void) nhjs_loop_top(2, nhjs_loop);
`,
        },
      ],
    },
    {
      why: "Each iteration of wiz_smell()'s loop starts at a point from which play can be resumed.",
      edits: [
        {
          find: "    boolean is_you;\n\n    cc.x = u.ux;\n",
          replace: String.raw`    boolean is_you;
    int nhjs_loop[1] = DUMMY; /* resume point: iterations */

    cc.x = u.ux;
`,
        },
        {
          find: String.raw`    do {
        pline("Pick a monster to smell.");
`,
          replace: String.raw`    do {
        extern int nhjs_loop_top(int, int *);

        /* loop resume point 3 (js/phase2/loop-resume.js); no locals to restore */
        (void) nhjs_loop_top(3, nhjs_loop);
        pline("Pick a monster to smell.");
`,
        },
      ],
    },
  ],
};
