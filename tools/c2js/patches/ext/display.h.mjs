// include/display.h: a module type is drawn with the glyph of the type it is like.

export default {
  file: "include/display.h",
  patches: [
    {
      why: "A module object or monster type has no glyphs of its own: it is drawn as its `like` type (API.md, Types made `like` a native one).",
      edits: [
        {
          find: "#define objnum_to_glyph(onum) ((int) (onum) + GLYPH_OBJ_OFF)\n",
          replace: `/* a module type is drawn as the type it is like (API.md §2, Types made like a native one): ext_pm_like (monst.c), ext_otyp_like (objects.c) */
#define glyph_pm(mnum) ext_pm_like(mnum)
#define glyph_otyp(otyp) ext_otyp_like(otyp)
#define objnum_to_glyph(onum) ((int) glyph_otyp(onum) + GLYPH_OBJ_OFF)
`,
        },
        { find: "((int) (mnum) + (((gnd) == MALE) ? GLYPH_", replace: "((int) glyph_pm(mnum) + (((gnd) == MALE) ? GLYPH_", count: 4 },
        {
          find: "    ((int) what_mon(monsndx((mon)->data), rng)                          \\\n",
          replace: "    ((int) glyph_pm(what_mon(monsndx((mon)->data), rng))                \\\n",
          count: 4,
        },
        { find: "    ((int) ((obj)->corpsenm                             \\\n", replace: "    ((int) (glyph_pm((obj)->corpsenm)                   \\\n" },
        {
          find: "    ((int) ((obj)->otyp                                 \\\n",
          replace: "    ((int) (glyph_otyp((obj)->otyp)                     \\\n",
        },
        {
          find: "     : ((int) (obj)->corpsenm                                       \\\n",
          replace: "     : ((int) glyph_pm((obj)->corpsenm)                             \\\n",
        },
      ],
    },
  ],
};
