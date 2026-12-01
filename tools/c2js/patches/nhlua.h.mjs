// include/nhlua.h: the Lua headers the game is parsed against.

export default {
  file: "include/nhlua.h",
  patches: [
    {
      why: "The Lua API comes from the Lua 5.4.8 headers, as the header the NetHack build generates names them.",
      edits: [
        {
          find: '#include "lua.h"\n#include "lualib.h"\n#include "lauxlib.h"\n',
          replace: `#include "../lib/lua-5.4.8/src/lua.h"
ATTRNORETURN LUA_API int   (lua_error) (lua_State *L) NORETURN;
#include "../lib/lua-5.4.8/src/lualib.h"
#include "../lib/lua-5.4.8/src/lauxlib.h"
`,
        },
      ],
    },
  ],
};
