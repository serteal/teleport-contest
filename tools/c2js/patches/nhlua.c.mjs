// src/nhlua.c: the Lua the game runs (5.4.8, js/vendor/clib-lua.js) and the version it reports.

export default {
  file: "src/nhlua.c",
  patches: [
    {
      why: "The sandbox accepts Lua 5.4, the Lua the port runs.",
      edits: [
        {
          find: "#define NHL_MIN_VERSION_NUM_EXPECTED 505\n",
          replace: "#define NHL_MIN_VERSION_NUM_EXPECTED 504\n",
        },
      ],
    },
    {
      why: "#version and the options help report Lua 5.5.1, the Lua of the reference build.",
      edits: [
        {
          find: "#ifdef NHL_SANDBOX\n#include <setjmp.h>\n#endif\n",
          replace: `#ifdef NHL_SANDBOX
#include <setjmp.h>
#endif

#define LUA_VERSION_MAJOR_N 5
#define LUA_VERSION_MINOR_N 5
#define LUA_VERSION_RELEASE_N 1
#undef LUA_COPYRIGHT
#define LUA_COPYRIGHT "Lua 5.5.1  Copyright (C) 1994-2026 Lua.org, PUC-Rio"
`,
        },
      ],
    },
    {
      why: "A Lua state is made with the Lua 5.4 lua_newstate() (no seed argument).",
      edits: [
        {
          find: "lua_newstate(nhl_alloc, nud , 0);",
          replace: "lua_newstate(nhl_alloc, nud);",
        },
      ],
    },
  ],
};
