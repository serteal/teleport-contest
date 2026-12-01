// src/options.c: the crash-report options; msgtype_add() for Livesnap.

export default {
  file: "src/options.c",
  patches: [
    {
      why: "The crash_email, crash_name and crash_urlmax options can be set (see include/optlist.h).",
      edits: [
        {
          find: "#ifdef CRASHREPORT\nstaticfn int\noptfn_crash_email(",
          replace: "staticfn int\noptfn_crash_email(",
        },
        { find: "\n#endif /* CRASHREPORT */\n", replace: "\n" },
      ],
    },
    {
      why: "Livesnap import (js/livesnap/tables.js) adds a message type with its exact pattern, which may hold a '\"' an MSGTYPE line cannot.",
      edits: [
        { find: "staticfn boolean msgtype_add(int, char *);\n", replace: "boolean msgtype_add(int, char *);\n" },
        { find: "staticfn boolean\nmsgtype_add(int typ, char *pattern)\n", replace: "boolean\nmsgtype_add(int typ, char *pattern)\n" },
      ],
    },
  ],
};
