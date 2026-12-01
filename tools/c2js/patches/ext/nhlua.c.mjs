// src/nhlua.c: an extension level's build(api) runs where its .lua file would.

export default {
  file: "src/nhlua.c",
  patches: [
    {
      why: "A special level an extension module builds runs its builder after nhl_init() (nhlib.lua), in place of <name>.lua.",
      edits: [{ find: "    if (!nhl_loadlua(L, name)) {\n", replace: "    if (!ext_build_level(L, name) && !nhl_loadlua(L, name)) { /* a module level builder (API.md: definition.levels, the levels export), js/ext/host.js; 1 when it built the level, 0 loads the .lua file */\n" }],
    },
  ],
};
