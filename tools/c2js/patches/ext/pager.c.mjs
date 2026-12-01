// src/pager.c: farlook of map descriptions, water names and the notices in the help menu.

export default {
  file: "src/pager.c",
  patches: [
    {
      why: "Farlook (;, / and autodescribe) of a map symbol on a square a module described shows the description (api.des.map_description).",
      edits: [
        {
          find: "    /* Now check for graphics symbols */\n",
          replace: `    /* api.des.map_description (API.md §4), js/ext/host.js: the square's text, else 0 */
    if (looked && glyph_is_cmap(glyph) && ext_map_description(cc.x, cc.y)) {
        *firstmatch = ext_map_description(cc.x, cc.y);
        Sprintf(out_str, "%s%s", prefix, *firstmatch);
        return 1;
    }
    /* Now check for graphics symbols */
`,
        },
      ],
    },
    {
      why: "A module level's waterNames name its deep water (moat squares) in place of moat.",
      edits: [
        { find: "        } else if (Is_juiblex_level(&u.uz)) {\n            return \"swamp\";\n", replace: "        } else if (Is_juiblex_level(&u.uz)) {\n            return \"swamp\";\n        } else if (ext_water_name(x, y)) { /* level.waterNames (API.md §2), js/ext/host.js: the name for (x, y), else 0 */\n            return ext_water_name(x, y);\n" }
      ],
    },
    {
      why: "The help menu lists the enabled modules' license notices after The NetHack license; choosing one pages it as the license is.",
      edits: [
        {
          find: "        add_menu(tmpwin, &nul_glyphinfo, &any, 0, 0, ATR_NONE, clr,\n                 helpbuf, MENU_ITEMFLAGS_NONE);\n    }\n    end_menu(tmpwin, \"Select one item:\");\n",
          replace: "        add_menu(tmpwin, &nul_glyphinfo, &any, 0, 0, ATR_NONE, clr,\n                 helpbuf, MENU_ITEMFLAGS_NONE);\n        if (help_menu_items[i].f == dispfile_license)\n            ext_help_notices(tmpwin); /* notices (API.md §2, export const notices), js/ext/host.js: items -1, -2, ... */\n    }\n    end_menu(tmpwin, \"Select one item:\");\n",
        },
        { find: "        (void) (*help_menu_items[sel].f)();\n", replace: "        if (sel < 0)\n            ext_show_notice(-sel - 2); /* notices (API.md §2), js/ext/host.js: pages notice k as the license is paged */\n        else\n            (void) (*help_menu_items[sel].f)();\n" },
      ],
    },
  ],
};
