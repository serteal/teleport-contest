// include/optlist.h: the `mods` option.

export default {
  file: "include/optlist.h",
  patches: [
    {
      why: "OPTIONS=mods:<ids> chooses the extension modules enabled in the game (a config-file option).",
      edits: [
        {
          find: "    NHOPTC(monsters, Advanced, MAXMCLASSES, opt_in, set_in_config,\n",
          replace: `    NHOPTC(mods, Advanced, BUFSZ, opt_in, set_in_config,
                Yes, Yes, No, No, NoAlias,
                "extension modules to enable")
    NHOPTC(monsters, Advanced, MAXMCLASSES, opt_in, set_in_config,
`,
        },
      ],
    },
  ],
};
