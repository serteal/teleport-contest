// src/mkmaze.c: api.teleport() lands the hero by teleds() where place_lregion() chose.

export default {
  file: "src/mkmaze.c",
  patches: [
    {
      why: "api.teleport() with no square picks it as an arrival from below does (place_lregion), then lands the hero by teleds.",
      edits: [
        {
          find: "                m_into_limbo(mtmp);\n            } else\n                return FALSE;\n        }\n        u_on_newpos(x, y);\n",
          replace: "                m_into_limbo(mtmp);\n            } else\n                return FALSE;\n        }\n        if (!ext_teleport_landing(x, y)) /* api.teleport() (API.md §5), js/ext/api.js teleportLanding(): 1 when it landed the hero by teleds() */\n            u_on_newpos(x, y);\n",
        },
      ],
    },
  ],
};
