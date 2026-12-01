// src/version.c: #version names the enabled extension modules.

export default {
  file: "src/version.c",
  patches: [
    {
      why: '#version shows "Extensions: <name> <version>, ..." below the version banner when a module is enabled.',
      edits: [
        {
          find: "    if (p) {\n        *--p = ' ';\n        putstr(win, 0, p);\n    }\n",
          replace: "    if (p) {\n        *--p = ' ';\n        putstr(win, 0, p);\n    }\n    if (ext_version_line()) /* Extensions: line (API.md, Module identity and loading), js/ext/host.js; 0 with no module enabled */\n        putstr(win, 0, ext_version_line());\n",
        },
      ],
    },
  ],
};
