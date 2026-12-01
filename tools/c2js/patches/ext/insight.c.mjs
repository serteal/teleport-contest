// src/insight.c: the conduct disclosure of a branch that replaces Sokoban.

export default {
  file: "src/insight.c",
  patches: [
    {
      why: "The conduct disclosure names the branch's rules by its rulesName and lists its module's conducts still kept.",
      edits: [
        { find: "    int ngenocided;\n\n    /* Create the conduct window */\n", replace: "    int ngenocided, i;\n\n    /* Create the conduct window */\n" },
        { find: "            Strcpy(buf, \" any of the special Sokoban rules\");\n        } else {\n            Strcpy(buf, \" the special Sokoban rules \");\n            Strcat(buf, N_times(u.uconduct.sokocheat, bufN));\n        }\n        enl_msg(You_, presentverb, pastverb, buf, \"\");\n", replace: "            Strcpy(buf, \" any of the special Sokoban rules\");\n            if (ext_rules_name()) /* definition.rulesName (API.md §2), js/ext/host.js: the name, else 0 */\n                Sprintf(buf, \" any %s rules\", ext_rules_name());\n        } else {\n            Strcpy(buf, \" the special Sokoban rules \");\n            if (ext_rules_name())\n                Sprintf(buf, \" the %s rules \", ext_rules_name());\n            Strcat(buf, N_times(u.uconduct.sokocheat, bufN));\n        }\n        enl_msg(You_, presentverb, pastverb, buf, \"\");\n        for (i = 0; ext_conduct(i); i++) /* definition.conducts (API.md §2), js/ext/host.js: the i-th conduct still kept, 0 after the last */\n            you_have_been(ext_conduct(i));\n" },
      ],
    },
    {
      why: "The Sokoban achievements of a branch that replaces Sokoban name the branch (You entered Quendor, acquired the jeweled egg of Quendor).",
      edits: [
        { find: "        case ACH_SOKO:\n            you_have_X(\"entered Sokoban\");\n            break;\n        case ACH_SOKO_PRIZE: /* hard to reach guaranteed bag or amulet */\n            you_have_X(\"completed Sokoban\");\n            break;\n", replace: "        case ACH_SOKO:\n            /* Replacing Sokoban (API.md §2), js/ext/host.js: the branch's displayName (The lowered), else 0 */\n            Sprintf(buf, \"entered %s\", ext_branch_name() ? ext_branch_name() : \"Sokoban\");\n            you_have_X(buf);\n            break;\n        case ACH_SOKO_PRIZE: /* hard to reach guaranteed bag or amulet */\n            Sprintf(buf, \"completed %s\", ext_branch_name() ? ext_branch_name() : \"Sokoban\");\n            you_have_X(buf);\n            break;\n" },
        { find: "    } else if (achidx == ACH_SOKO_PRIZE\n               || achidx == ACH_MINE_PRIZE) {\n", replace: "    } else if (achidx == ACH_SOKO && ext_branch_name()) { /* Replacing Sokoban (API.md §2): ext_branch_name, js/ext/host.js */\n        livelog_printf(achieve_msg[achidx].llflag, \"entered %s\", ext_branch_name());\n    } else if (achidx == ACH_SOKO_PRIZE && ext_branch_name()) {\n        livelog_printf(achieve_msg[achidx].llflag, \"acquired the %s of %s\",\n                       OBJ_NAME(objects[svc.context.achieveo.soko_prize_otyp]),\n                       ext_branch_name());\n    } else if (achidx == ACH_SOKO_PRIZE\n               || achidx == ACH_MINE_PRIZE) {\n" }
      ],
    },
  ],
};
