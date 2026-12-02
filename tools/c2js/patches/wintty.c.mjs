// win/tty/wintty.c: reading keys and clearing the terminal image; a menu's loop resumes at its
// latest iteration (js/phase2/loop-resume.js).

export default {
  file: "win/tty/wintty.c",
  patches: [
    {
      why: "Every key, including one read while another is being read, comes from tgetch().",
      edits: [
        {
          find: String.raw`#ifdef UNIX
        i = (program_state.getting_char == 1)
              ? tgetch()
              : ((read(fileno(stdin), (genericptr_t) &nestbuf, 1) == 1)
                 ? (int) nestbuf : EOF);
#else
        i = tgetch();
#endif
`,
          replace: "        i = tgetch(); /* the session's input; there is no stdin */\n",
        },
      ],
    },
    {
      why: "Clearing the whole screen for the message window also clears the capture.",
      edits: [
        {
          find: String.raw`            ttyDisplay->toplin = TOPLINE_EMPTY;
        } else {
            if (WIN_MESSAGE != WIN_ERR)
                tty_clear_nhwindow(WIN_MESSAGE);
        }`,
          replace: String.raw`            ttyDisplay->toplin = TOPLINE_EMPTY;
            nomux_clear_screen();
        } else {
            if (WIN_MESSAGE != WIN_ERR)
                tty_clear_nhwindow(WIN_MESSAGE);
        }`,
        },
      ],
    },
    {
      why: "A full-screen text window clears the capture before its first page and each next page.",
      edits: [
        {
          find: "    for (n = 0, i = 0; i < cw->maxrow; i++) {\n        HUPSKIP();",
          replace: String.raw`    if (cw->type == NHW_TEXT && !cw->offx) {
        /* the window covers the whole screen */
        nomux_clear_screen();
    }

    for (n = 0, i = 0; i < cw->maxrow; i++) {
        HUPSKIP();`,
        },
        {
          find: "            } else\n                term_clear_screen();\n            n = 0;",
          replace: String.raw`            } else
                term_clear_screen();
            if (cw->type == NHW_TEXT && !cw->offx)
                nomux_clear_screen();
            n = 0;`,
        },
      ],
    },
    {
      why: "Each iteration of process_menu_window()'s loop starts at a point from which play can be resumed.",
      edits: [
        {
          find: "    char *cp, *rp, resp[QBUFSZ], gacc[QBUFSZ], *msave, *morestr, really_morc;\n",
          replace: String.raw`    char *cp, *rp, resp[QBUFSZ], gacc[QBUFSZ], *msave, *morestr, really_morc;
    /* resume point: iterations, whether the page is shown, curr_page,
       page_lines, resp_len, previous_page_lines, counting, reset_count;
       and count */
    int nhjs_loop[8] = DUMMY;
    long nhjs_count[1] = DUMMY;
`,
        },
        {
          find: "    while (!finished) {\n        HUPSKIP();\n",
          replace: String.raw`    while (!finished) {
        extern int nhjs_loop_top(int, int *);

        nhjs_loop[1] = page_start ? 1 : 0, nhjs_loop[2] = curr_page;
        nhjs_loop[3] = page_lines, nhjs_loop[4] = resp_len;
        nhjs_loop[5] = previous_page_lines, nhjs_loop[6] = counting;
        nhjs_loop[7] = reset_count, nhjs_count[0] = count;
        /* loop resume point 5 (js/phase2/loop-resume.js); a page shown is
           cw->plist[curr_page] up to cw->plist[curr_page + 1] */
        if (nhjs_loop_top(5, nhjs_loop)) {
            curr_page = nhjs_loop[2], page_lines = nhjs_loop[3];
            resp_len = nhjs_loop[4], previous_page_lines = nhjs_loop[5];
            counting = nhjs_loop[6], reset_count = nhjs_loop[7];
            count = nhjs_count[0];
            page_start = nhjs_loop[1] ? cw->plist[curr_page] : 0;
            page_end = nhjs_loop[1] ? cw->plist[curr_page + 1] : 0;
        }
        HUPSKIP();
`,
        },
      ],
    },
  ],
};
