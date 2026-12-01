// src/spell.c: attack_monster for chain lightning.

export default {
  file: "src/spell.c",
  patches: [
    {
      why: "attack_monster: a module monster may evade chain lightning.",
      edits: [
        { find: "            struct monst *mon = m_at(zap.x, zap.y);\n\n            if (mon) {\n", replace: "            struct monst *mon = m_at(zap.x, zap.y);\n\n            if (mon && ext_attack_monster(mon, \"magic:lightning\", FALSE)) { /* extension hook attack_monster (API.md §3), js/ext/host.js; 0: a module monster evades */\n" },
      ],
    },
  ],
};
