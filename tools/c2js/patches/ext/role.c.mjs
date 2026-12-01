// src/role.c: `?` at "Shall I pick ... for you?" opens the Game extensions selector.

export default {
  file: "src/role.c",
  patches: [
    {
      why: "With extension modules configured, ? at the Shall I pick prompt opens the Game extensions selector, then asks again.",
      edits: [
        {
          find: "            pick4u = lowc(pick4u);\n",
          replace: "            pick4u = lowc(pick4u);\n            if (pick4u == '?' && ext_selector())\n                continue; /* the Game extensions selector (API.md, Module identity and loading), js/ext/host.js: 1 when it opened, 0 with no module configured */\n",
        },
      ],
    },
  ],
};
