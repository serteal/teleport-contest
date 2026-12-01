// src/allmain.c: the extension modules are loaded once the selection is final; the end_turn hook.

export default {
  file: "src/allmain.c",
  patches: [
    {
      why: "After character creation, before the dungeon and the first level are made, the enabled extension modules are loaded and their types built.",
      edits: [
        {
          find: "    init_objects(); /* must be before u_init() */\n",
          replace: "    init_objects(); /* must be before u_init() */\n    ext_load(); /* module loading (API.md, Module identity and loading), js/ext/host.js load(): installs the enabled modules, builds their types */\n",
        },
        {
          find: "    init_artifacts(); /* before u_init() in case $WIZKIT specifies\n",
          replace: "    ext_dungeons_made(); /* Replacing Sokoban (API.md §2), js/ext/host.js: the replaced branch's dungeon takes the definition's displayName; no answer */\n    init_artifacts(); /* before u_init() in case $WIZKIT specifies\n",
        },
      ],
    },
    {
      why: "end_turn: at the end of each pass of moveloop_core(), after NetHack's own end-of-turn callbacks.",
      edits: [
        {
          find: "        nhl_pcall_handle(gl.luacore, 1, 0, \"moveloop_core\", NHLpa_panic);\n        lua_settop(gl.luacore, 0);\n    }\n}\n",
          replace: "        nhl_pcall_handle(gl.luacore, 1, 0, \"moveloop_core\", NHLpa_panic);\n        lua_settop(gl.luacore, 0);\n    }\n    ext_end_turn(); /* extension hook end_turn (API.md §3), js/ext/host.js; every listener runs, no answer */\n}\n",
        },
      ],
    },
  ],
};
