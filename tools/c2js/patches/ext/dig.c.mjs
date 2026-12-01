// src/dig.c: door_message for digging through a door.

export default {
  file: "src/dig.c",
  patches: [
    {
      why: "door_message: the door lines printed here are offered to the extension modules (js/ext/host.js), which may reword them.",
      edits: [
        { find: "        if (digtxt && !svc.context.digging.quiet)\n            pline1(digtxt); /* after newsym */\n", replace: "        ext_door_site(dpx, dpy, \"dig\"); /* door_message site (API.md §3), js/ext/host.js: the lines that follow may be reworded; no answer */\n        if (digtxt && !svc.context.digging.quiet)\n            pline1(digtxt); /* after newsym */\n" },
        { find: "            else if (cansee(zx, zy))\n                pline_The(\"door is razed!\");\n", replace: "            else if (cansee(zx, zy))\n                ext_door_site(zx, zy, \"magic\"), /* door_message site (API.md §3), js/ext/host.js; no answer */\n                    pline_The(\"door is razed!\");\n" }
      ],
    },
  ],
};
