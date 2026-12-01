// src/pickup.c: the pickup hook, module fixtures and boxes that hold nothing.

export default {
  file: "src/pickup.c",
  patches: [
    {
      why: "pickup: the extension modules see what the hero picks up, after its inventory line.",
      edits: [
        { find: "    pickup_prinv(obj, count, \"lifting\");\n    if (obj->ghostly)\n", replace: "    pickup_prinv(obj, count, \"lifting\");\n    ext_pickup(obj, count); /* extension hook pickup (API.md §3), js/ext/host.js; every listener runs, no answer */\n    if (obj->ghostly)\n" }
      ],
    },
    {
      why: "A module fixture (fixed) is refused by lift_object with its own line, as Sokoban refuses a boulder.",
      edits: [
        { find: "        return -1;\n    }\n    /* override weight consideration for loadstone picked up by anybody\n", replace: "        return -1;\n    }\n    if (ext_fixed(obj->otyp)) { /* content fixed (API.md §2, export const content), js/ext/host.js: the fixture's line, else 0 */\n        pline1(ext_fixed(obj->otyp));\n        return -1;\n    }\n    /* override weight consideration for loadstone picked up by anybody\n" }
      ],
    },
    {
      why: "Autopickup never takes a module fixture.",
      edits: [
        { find: "    if (otmp->in_use)\n        return FALSE;\n\n    /* pickup_thrown/pickup_stolen/nopick_dropped override pickup_types and\n", replace: "    if (otmp->in_use)\n        return FALSE;\n    if (ext_fixed(otmp->otyp)) /* content fixed (API.md §2), js/ext/host.js */\n        return FALSE;\n\n    /* pickup_thrown/pickup_stolen/nopick_dropped override pickup_types and\n" }
      ],
    },
    {
      why: "Nothing fits in a module box declared holds: false; such a box itself fits in a container as any small object.",
      edits: [
        { find: "    if (obj->otyp == ICE_BOX || Is_box(obj) || obj->otyp == BOULDER\n", replace: "    if (obj->otyp == ICE_BOX || (Is_box(obj) && !ext_holds_nothing(obj->otyp))\n        || ext_holds_nothing(gc.current_container->otyp) /* content holds: false (API.md §2), js/ext/host.js: 1 for such a box */\n        || obj->otyp == BOULDER\n" }
      ],
    },
    {
      why: "object_used loot: the extension modules see a module container looted or inspected (':'), when it survives.",
      edits: [
        { find: "    sellobj_state(SELL_NORMAL); /* in case in_container() set it */\n    *objp = gc.current_container; /* might have become null */\n", replace: "    sellobj_state(SELL_NORMAL); /* in case in_container() set it */\n    *objp = gc.current_container; /* might have become null */\n    if (*objp && (used || looked))\n        (void) ext_object_used(*objp, \"loot\"); /* extension hook object_used loot (API.md §3), js/ext/host.js; module containers only, answer ignored */\n" },
        { find: "    boolean quantum_cat, cursed_mbag, loot_out, loot_in, loot_in_first,\n", replace: "    boolean looked = FALSE; /* ':' looked inside (object_used loot) */\n    boolean quantum_cat, cursed_mbag, loot_out, loot_in, loot_in_first,\n" },
        { find: "        } else if (c == ':') { /* note: will set obj->cknown */\n", replace: "        } else if (c == ':') { /* note: will set obj->cknown */\n            looked = TRUE; /* object_used loot */\n" }
      ],
    },
    {
      why: "#tip never offers a module box that holds nothing as a target; tipping a module container is reported to its module (object_used loot).",
      edits: [
        { find: "            if (!Is_container(otmp)\n                || (otmp->otyp == BAG_OF_TRICKS && otmp->dknown\n                    && objects[otmp->otyp].oc_name_known))\n                continue;\n", replace: "            if (!Is_container(otmp) || ext_holds_nothing(otmp->otyp) /* content holds: false (API.md §2), js/ext/host.js */\n                || (otmp->otyp == BAG_OF_TRICKS && otmp->dknown\n                    && objects[otmp->otyp].oc_name_known))\n                continue;\n" },
        { find: "        pline(\"%s is empty.\", upstart(thesimpleoname(box)));\n        return TIPCHECK_EMPTY;\n", replace: "        pline(\"%s is empty.\", upstart(thesimpleoname(box)));\n        (void) ext_object_used(box, \"loot\"); /* extension hook object_used loot (API.md §3), js/ext/host.js; answer ignored */\n        return TIPCHECK_EMPTY;\n" },
        { find: "    if (srcheld || dstheld)\n        update_inventory();\n}\n", replace: "    if (srcheld || dstheld)\n        update_inventory();\n    if (box->where != OBJ_FREE && box->where != OBJ_DELETED)\n        (void) ext_object_used(box, \"loot\"); /* extension hook object_used loot (API.md §3), js/ext/host.js; answer ignored */\n}\n" },
      ],
    },
  ],
};
