// src/cmd.c: the cmd_before hook.

export default {
  file: "src/cmd.c",
  patches: [
    {
      why: "cmd_before: each command is asked of the extension modules, after NetHack's own callbacks; one may veto it or handle it (one turn).",
      edits: [
        {
          find: "        lua_settop(gl.luacore, 0);\n    }\n\n    if (!wizard && (ecflags & WIZMODECMD)) {",
          replace: "        lua_settop(gl.luacore, 0);\n    }\n    if (!ext_cmd_before(extcmd->ef_txt)) /* extension hook cmd_before (API.md §3), js/ext/host.js; 0 vetoes the command, 1 goes on (handled: see ext_cmd_handled) */\n        return FALSE;\n\n    if (!wizard && (ecflags & WIZMODECMD)) {",
        },
        { find: "                res = (*func)(); /* perform the command */\n", replace: "                /* perform the command, unless cmd_before answered handled (API.md §3): ext_cmd_handled (js/ext/host.js) is then 1 and the command takes one turn */\n                res = ext_cmd_handled() ? ECMD_TIME : (*func)();\n" },
        { find: "        retval = (*func)();\n    } while (func == doextlist);", replace: "        retval = ext_cmd_handled() ? ECMD_TIME : (*func)(); /* cmd_before handled (API.md §3), js/ext/host.js: one turn */\n    } while (func == doextlist);" },
      ],
    },
  ],
};
