// win/tty/termcap.c: the terminal image (NOMUX capture) handed to the session driver.

export default {
  file: "win/tty/termcap.c",
  patches: [
    {
      why: "Every capture (each key read and each animation frame) goes to the session driver.",
      edits: [
        {
          find: String.raw`nomux_emit_marker(const char *kind)
{
    if (!nomux_markers_enabled())
        return;

    {
        char *scr = nomux_capture_screen();
        int cx, cy;
        size_t scr_len = scr ? strlen(scr) : 0;
        nomux_get_cursor(&cx, &cy);
`,
          replace: String.raw`nomux_emit_marker(const char *kind)
{
    extern void nhjs_tty_capture_boundary(const char *, int, int, int, int,
                                          const char *);
    char *scr = nomux_capture_screen();
    int cx, cy;
    size_t scr_len = scr ? strlen(scr) : 0;
    nomux_get_cursor(&cx, &cy);
    nhjs_tty_capture_boundary(kind, nomux_seq, nomux_anim_id, cx, cy, scr);
    if (getenv("NHJS_SUPPRESS_NOMUX_MARKERS"))
        return;
    if (!nomux_markers_enabled())
        return;

    {
`,
        },
      ],
    },
    {
      why: "Blink stays blink when the terminal has no blink sequence (it does not become bold).",
      edits: [
        {
          find: String.raw`    if ((msk & HL_BLINK) && (!MB || !*MB)) {
        msk |= HL_BOLD;
        msk &= ~HL_BLINK;
    }
`,
          replace: "    /* blink is kept as blink, which the capture does not show */\n",
        },
      ],
    },
    {
      why: "The capture's attributes and colour change only when an escape sequence is written.",
      edits: [
        {
          find: String.raw`    if (attr) {
#ifdef NOMUX_CAPTURE
        nomux_set_attr(attr);
#endif
        const char *astr = s_atr2str(attr);

        if (astr && *astr)
            xputs(astr);
    }`,
          replace: String.raw`    if (attr) {
        const char *astr = s_atr2str(attr);

        if (astr && *astr) {
#ifdef NOMUX_CAPTURE
            nomux_set_attr(attr);
#endif
            xputs(astr);
        }
    }`,
        },
        {
          find: String.raw`    if (attr) {
#ifdef NOMUX_CAPTURE
        nomux_end_attr();
#endif
        const char *astr = e_atr2str(attr);

        if (astr && *astr)
            xputs(astr);
    }`,
          replace: String.raw`    if (attr) {
        const char *astr = e_atr2str(attr);

        if (astr && *astr) {
#ifdef NOMUX_CAPTURE
            nomux_end_attr();
#endif
            xputs(astr);
        }
    }`,
        },
        {
          find: String.raw`term_end_color(void)
{
    xputs(nh_HE);
#ifdef NOMUX_CAPTURE
    nomux_end_fg();
    nomux_end_attr();
#endif
}`,
          replace: String.raw`term_end_color(void)
{
    if (nh_HE && *nh_HE) {
        xputs(nh_HE);
#ifdef NOMUX_CAPTURE
        nomux_end_fg();
        nomux_end_attr();
#endif
    }
}`,
        },
        {
          find: String.raw`term_start_color(int color)
{
#ifdef NOMUX_CAPTURE
    nomux_set_fg(color);
#endif
    if (color == NO_COLOR)
        xputs(nh_HE); /* inline term_end_color() */
    else if (color < CLR_MAX && hilites[color] && *hilites[color])
        xputs(hilites[color]);
}`,
          replace: String.raw`term_start_color(int color)
{
    if (color == NO_COLOR) {
        if (nh_HE && *nh_HE) {
            xputs(nh_HE); /* inline term_end_color() */
#ifdef NOMUX_CAPTURE
            nomux_end_fg();
            nomux_end_attr();
#endif
        }
    } else if (color < CLR_MAX && hilites[color] && *hilites[color]) {
#ifdef NOMUX_CAPTURE
        nomux_set_fg(color);
#endif
        xputs(hilites[color]);
    }
}`,
        },
      ],
    },
    {
      why: "The terminal reports 256 colours, while drawing uses the built-in ANSI colour sequences.",
      edits: [
        {
          find: "    int c;\n#ifdef TOS\n",
          replace: "    int c;\n    iflags.colorcount = 256; /* the terminal's colour count */\n#ifdef TOS\n",
        },
      ],
    },
  ],
};
