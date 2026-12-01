// src/mon.c: make_corpse() in its release form.

export default {
  file: "src/mon.c",
  patches: [
    {
      // NetHack's work-in-progress build lists every monster that takes the default case by name,
      // so that a monster missing from the switch shows up in testing; a released build compiles
      // `default:` instead. Each of NetHack's own monsters is in the list, so both forms make the
      // same corpse for all of them. A monster type an extension module adds (numbered from
      // NUMMONS on) is in no list: it takes the default case, a corpse unless its type has
      // G_NOCORPSE (the module's no_corpse, phase2/extensions/API.md); NUMMONS, which the
      // switch names as never an index, is the first of them.
      why: "make_corpse() takes its `default:` case for every monster that leaves an ordinary corpse.",
      edits: [
        {
          find: "    case NON_PM: case LEAVESTATUE: case NUMMONS: /* never use as index */\n",
          replace: "    case NON_PM: case LEAVESTATUE: /* never use as index */\n",
        },
        {
          find: "        break;\n\n#if (NH_DEVEL_STATUS != NH_STATUS_RELEASED)\n    case PM_GIANT_ANT:",
          replace: "        break;\n\n#if 0 /* the work-in-progress build's list (NH_DEVEL_STATUS != NH_STATUS_RELEASED) */\n    case PM_GIANT_ANT:",
        },
      ],
    },
  ],
};
