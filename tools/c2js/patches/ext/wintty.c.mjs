// win/tty/wintty.c: `?` as the first character at "Who are you?" opens the selector.

export default {
  file: "win/tty/wintty.c",
  patches: [
    {
      why: "With extension modules configured, ? first at Who are you? opens the Game extensions selector; it is not a try.",
      edits: [
        {
          find: "            if (c == '\\033') {\n                ct = 0;\n                break;\n            } /* continue outer loop */\n",
          replace: "            if (c == '\\033') {\n                ct = 0;\n                break;\n            } /* continue outer loop */\n            if (c == '?' && !ct && ext_selector()) {\n                --tryct; /* the Game extensions selector (API.md, Module identity and loading), js/ext/host.js: 1 when it opened, 0 with no module configured */\n                break;\n            }\n",
        },
      ],
    },
  ],
};
