// src/hack.c: the hero_step and hero_bump hooks in domove_core(); floatState; a replaced Sokoban's walls.

export default {
  file: "src/hack.c",
  patches: [
    {
      why: "hero_bump: a move test_move() refuses is reported to the extension modules; a level change one schedules spends the turn.",
      edits: [
        {
          find: "            if (!svc.context.door_opened) {\n                svc.context.move = 0;",
          replace: "            if (!ext_hero_bump(u.ux, u.uy, x, y) /* extension hook hero_bump (API.md §3), js/ext/host.js; 1: a listener scheduled a level change, the turn is spent */\n                && !svc.context.door_opened) {\n                svc.context.move = 0;",
        },
      ],
    },
    {
      why: "hero_step: a step test_move() admits may be cancelled or replaced by a module; on water a module floats the hero on, no swim check.",
      edits: [
        {
          find: "        /* Is it dangerous to swim in water or lava? */\n        if (swim_move_danger(x, y)) {",
          replace: `        /* extension hook hero_step (API.md §3), js/ext/host.js; 0 cancels the step, 2 a listener
           moved the hero, 3 the square floats the hero (floatState: no swim check), 1 goes on */
        stepped = ext_hero_step(u.ux, u.uy, x, y);
        if (!stepped) {
            svc.context.move = 0;
            nomul(0);
            return;
        } else if (stepped == 2) {
            return;
        }
        /* Is it dangerous to swim in water or lava? */
        if (stepped != 3 && swim_move_danger(x, y)) {`,
        },
        { find: "    int bc_control = 0;                 /* control for ball&chain */\n", replace: "    int bc_control = 0;                 /* control for ball&chain */\n    int stepped;                        /* hero_step's answer (ext_hero_step) */\n" },
      ],
    },
    {
      why: "The walls of a branch that replaces Sokoban resist a phasing hero in the branch's name.",
      edits: [
        { find: "                    pline_The(\"Sokoban walls resist your ability.\");\n", replace: "                    pline_The(\"%s walls resist your ability.\", /* Replacing Sokoban (API.md §2), js/ext/host.js: the branch's displayName without a leading The, else 0 */\n                              ext_branch_noun() ? ext_branch_noun() : \"Sokoban\");\n" }
      ],
    },
    {
      why: "floatState: on a module's floating support over water the hero is not immersed (no drowning, no water damage).",
      edits: [
        { find: "    boolean newspot) /* true if called by spoteffects */\n{\n    /* check for leaving water */\n", replace: "    boolean newspot) /* true if called by spoteffects */\n{\n    /* floatState (API.md §2, export const definition), js/ext/host.js: 1 on the floating support, which keeps the hero dry */\n    if (is_pool(u.ux, u.uy) && ext_floats(u.ux, u.uy)) {\n        set_uinwater(0);\n        return FALSE;\n    }\n    /* check for leaving water */\n" }
      ],
    },
  ],
};
