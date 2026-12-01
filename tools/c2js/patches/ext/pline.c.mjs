// src/pline.c: messages offered to the extension host.

export default {
  file: "src/pline.c",
  patches: [
    {
      why: "door_message: a door line, at a door site, may be reworded by an extension module before NetHack shows it.",
      edits: [
        { find: "        line = pbuf;\n    }\n    msgtyp = MSGTYP_NORMAL;\n", replace: "        line = pbuf;\n    }\n    line = ext_message(line); /* extension hook door_message (API.md §3), js/ext/host.js; a door line at a marked site may come back reworded, any other line unchanged */\n    msgtyp = MSGTYP_NORMAL;\n" }
      ],
    },
  ],
};
