// src/display.c: the extension host adjusts the symbol a square is drawn with.

export default {
  file: "src/display.c",
  patches: [
    {
      why: "A square with a module's map description is drawn with its glyph and color; a module monster in its own color.",
      edits: [
        {
          find: "    glyphinfo->ttychar = gs.showsyms[glyphinfo->gm.sym.symidx];\n    glyphinfo->glyph = glyph;\n}\n",
          replace: "    glyphinfo->ttychar = gs.showsyms[glyphinfo->gm.sym.symidx];\n    glyphinfo->glyph = glyph;\n    ext_map_glyphinfo(x, y, glyph, glyphinfo); /* api.des.map_description glyph and color, api.map.reflect overlays, a module monster's color (API.md §2, §4, §5), js/ext/api.js mapGlyphinfo(); may rewrite glyphinfo */\n}\n",
        },
      ],
    },
    {
      why: "A reflection overlay is drawn again on every screen flush, showing what its source holds then.",
      edits: [
        {
          find: "    flushing = 1;\n#ifdef HANGUPHANDLING\n    if (program_state.done_hup)\n        return;\n#endif\n",
          replace: "    flushing = 1;\n#ifdef HANGUPHANDLING\n    if (program_state.done_hup)\n        return;\n#endif\n    ext_flush_reflections(); /* api.map.reflect (API.md §5): each overlay redrawn from its source, js/ext/api.js flushReflections(); no answer */\n",
        },
      ],
    },
  ],
};
