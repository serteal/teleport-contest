// src/dokick.c: the hero_kick hook and door_message for a kicked door.

export default {
  file: "src/dokick.c",
  patches: [
    {
      why: "hero_kick: a kick may be replaced by an extension module, keeping its turn.",
      edits: [
        { find: "    gm.maploc = &levl[x][y];\n\n", replace: "    gm.maploc = &levl[x][y];\n    if (!ext_hero_kick(u.ux, u.uy, x, y)) /* js/ext */\n        return ECMD_TIME;\n\n" }
      ],
    },
    {
      why: "door_message: the door lines printed here are offered to the extension modules (js/ext/host.js), which may reword them.",
      edits: [
        { find: "    if (!ext_hero_kick(u.ux, u.uy, x, y)) /* js/ext */\n        return ECMD_TIME;\n", replace: "    if (!ext_hero_kick(u.ux, u.uy, x, y)) /* extension hook hero_kick (API.md §3), js/ext/host.js; 0: a listener took the kick (one turn), 1 kicks */\n        return ECMD_TIME;\n    ext_door_site(x, y, \"kick\"); /* door_message site (API.md §3), js/ext/host.js; no answer */\n" }
      ],
    },
  ],
};
