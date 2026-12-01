// src/options.c: the `mods` option's value goes to the extension host.

export default {
  file: "src/options.c",
  patches: [
    {
      why: "OPTIONS=mods:<ids> chooses the extension modules enabled in the game (a config-file option).",
      edits: [
        {
          find: "staticfn int\noptfn_monsters(\n",
          replace: `staticfn int
optfn_mods(
    int optidx UNUSED, int req, boolean negated,
    char *opts, char *op UNUSED)
{
    const char *err;

    if (req == do_set) {
        /* the mods option (API.md, The mods option), js/ext/host.js: each call gives the next error, 0 after the last */
        op = string_for_opt(opts, TRUE);
        for (err = ext_mods_option(negated ? "" : op); err;
             err = ext_mods_option((char *) 0))
            config_error_add("%s", err);
        return optn_ok;
    }
    if (req == get_val || req == get_cnf_val) {
        Strcpy(opts, ext_mods_value() ? ext_mods_value() : ""); /* js/ext/host.js: the enabled modules, 0 with none configured */
        return optn_ok;
    }
    return optn_ok;
}

staticfn int
optfn_monsters(
`,
        },
      ],
    },
    {
      why: "Option help lists `mods` only when extension modules are configured (a game without has no such option).",
      edits: [
        {
          find: "            continue;\n        Sprintf(buf2, \"`%s'\", optname);\n",
          replace: "            continue;\n        if (!strcmp(optname, \"mods\") && !ext_mods_value()) /* the mods option (API.md), js/ext/host.js: 0 with no module configured */\n            continue;\n        Sprintf(buf2, \"`%s'\", optname);\n",
        },
      ],
    },
  ],
};
