// src/explode.c: attack_monster for an explosion's blast.

export default {
  file: "src/explode.c",
  patches: [
    {
      why: "attack_monster: a module monster may evade a blast on its square (not hurt, not woken or angered); the floor and everyone else are still hit.",
      edits: [
        { find: "    boolean didmsg = FALSE;\n", replace: "    boolean didmsg = FALSE, evaded; /* evaded: attack_monster refused the blast */\n" },
        { find: "                if (!(u.uswallow && !svc.context.mon_moving))\n                    (void) zap_over_floor(xx, yy, type,\n                                          &shopdamage, FALSE,\n", replace: "                evaded = (mtmp = m_at(xx, yy)) != 0 /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades the blast; the floor and others in range are still hit */\n                         && !ext_attack_monster(mtmp, \"magic:blast\", FALSE);\n                if (!(u.uswallow && !svc.context.mon_moving))\n                    (void) zap_over_floor(xx, yy, type,\n                                          &shopdamage, evaded, /* (ignoremon: an evading monster is not woken) */\n" },
        { find: "                if (!mtmp && u_at(xx, yy))\n                    mtmp = u.usteed;\n                if (!mtmp)\n                    continue;\n", replace: "                if (!mtmp && u_at(xx, yy))\n                    mtmp = u.usteed;\n                if (!mtmp || evaded)\n                    continue;\n" },
      ],
    },
  ],
};
