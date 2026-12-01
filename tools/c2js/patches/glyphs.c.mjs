// src/glyphs.c: the glyph names of the current reference, on the previous reference's file.
//
// The file is kept at the previous reference (previous.mjs): upstream replaced the glyph-name
// cache (an open-addressed table of the names) by a sorted index of name hashes, which finds the
// same glyph for every name (the lowest-numbered glyph of that name, case-insensitively) and
// lists the same names for #wizcustom.  What changed in the names themselves is made here, so
// that every glyph has the name the current reference gives it.

export default {
  file: "src/glyphs.c",
  patches: [
    {
      why: "A generic object on top of a pile is named with the piletop_ prefix.",
      edits: [
        {
          find: "                        if (glyph_is_normal_piletop_obj(glyph))\n",
          replace: "                        if (glyph_is_normal_piletop_obj(glyph)\n                            || glyph_is_piletop_generic_obj(glyph))\n",
        },
      ],
    },
    {
      why: "Only a monster with an engulfing attack has names for its swallow glyphs.",
      edits: [
        {
          find: "                        mnum = j / ((S_sw_br - S_sw_tl) + 1);\n",
          replace: "                        mnum = j / ((S_sw_br - S_sw_tl) + 1);\n                        if (!attacktype(&mons[mnum], AT_ENGL))\n                            skip_this_one = TRUE;\n",
        },
      ],
    },
    {
      // find_glyphid_in_cache_by_glyphnum() scans the whole cache (32,768 slots) for one glyph;
      // called for each of the 9,600 glyphs that takes over a minute in the port.  Each glyph is
      // in the cache once, so one scan gives the same names, listed in the same order.
      why: "#wizcustom collects the glyph names in one scan of the cache.",
      edits: [
        {
          find: String.raw`    int glyphnum;
    char *id;

    if (!glyphid_cache)
        return;
    for (glyphnum = 0; glyphnum < MAX_GLYPH; ++glyphnum) {
        id = find_glyphid_in_cache_by_glyphnum(glyphnum);
        if (id) {
            wizcustom_callback(win, glyphnum, id);
        }
    }
`,
          replace: String.raw`    int glyphnum;
    size_t idx;
    char **ids;

    if (!glyphid_cache)
        return;
    ids = (char **) alloc(MAX_GLYPH * sizeof *ids);
    for (glyphnum = 0; glyphnum < MAX_GLYPH; ++glyphnum)
        ids[glyphnum] = (char *) 0;
    for (idx = 0; idx < glyphid_cache_size; ++idx)
        if (glyphid_cache[idx].id)
            ids[glyphid_cache[idx].glyphnum] = glyphid_cache[idx].id;
    for (glyphnum = 0; glyphnum < MAX_GLYPH; ++glyphnum) {
        if (ids[glyphnum]) {
            wizcustom_callback(win, glyphnum, ids[glyphnum]);
        }
    }
    free((genericptr_t) ids);
`,
        },
      ],
    },
    {
      why: "An S_ name is looked up among the monster symbols only, not the entry after them.",
      edits: [
        {
          find: "        for (i = 0; i <= pm_count; ++i) {\n",
          replace: "        for (i = 0; i < pm_count; ++i) {\n",
        },
      ],
    },
  ],
};
