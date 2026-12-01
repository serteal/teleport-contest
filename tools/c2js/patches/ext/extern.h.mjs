// include/extern.h: the extension host's entry points (js/ext/loader.js; implemented in
// js/ext/host.js) and the C tables and functions of the module types.

export default {
  file: "include/extern.h",
  patches: [
    {
      why: "Declares the functions through which the game calls the JavaScript extension host.",
      edits: [
        {
          find: "#endif /* !MAKEDEFS_C && !MDLIB_C */\n\n#endif /* EXTERN_H */",
          replace: `/* The JavaScript extension host (API.md): the ext_* entry points listed in js/ext/loader.js
   (EXT_NATIVE: a game without modules), implemented in js/ext/host.js; the
   type tables (ext_like_*, ext_num_*), ext_*_like, ext_is_box, ext_artilist and ext_artiexist are C */

extern short ext_like_pm[EXT_MAX_MONSTERS], ext_like_otyp[EXT_MAX_OBJECTS];
extern int ext_num_monsters, ext_num_objects;
extern int ext_pm_like(int), ext_otyp_like(int);
extern struct artifact *ext_artilist(int);
extern struct arti_info *ext_artiexist(int);
extern const char *ext_mods_option(const char *);
extern const char *ext_mods_value(void);
extern int ext_selector(void);
extern void ext_load(void);
extern const char *ext_version_line(void);
extern void ext_dungeons_made(void);
extern const char *ext_level_name(const char *);
extern int ext_build_level(void *, const char *);
extern void ext_map_glyphinfo(coordxy, coordxy, int, glyph_info *);
extern void ext_flush_reflections(void);
extern const char *ext_map_description(coordxy, coordxy);
extern int ext_cmd_before(const char *);
extern int ext_cmd_handled(void);
extern void ext_end_turn(void);
extern int ext_hero_step(coordxy, coordxy, coordxy, coordxy);
extern int ext_hero_bump(coordxy, coordxy, coordxy, coordxy);
extern int ext_hero_climb(coordxy, coordxy);
extern void ext_level_leave(void);
extern void ext_level_travel(boolean);
extern void ext_transfer_landing(void);
extern int ext_monster_before(struct monst *);
extern void ext_monster_after(struct monst *);
extern int ext_monster_lifesave(struct monst *);
extern void ext_monster_killed(struct monst *, boolean);
extern int ext_attack_monster(struct monst *, const char *, boolean);
extern int ext_zap_monster(struct monst *, struct obj *);
extern int ext_ray_at(struct monst *, int);
extern int ext_hero_kick(coordxy, coordxy, coordxy, coordxy);
extern int ext_chat(struct monst *);
extern int ext_monster_attack_hero(struct monst *, int);
extern void ext_pickup(struct obj *, long);
extern int ext_object_used(struct obj *, const char *);
extern int ext_pick_lock(struct obj *, struct obj *, coordxy, coordxy);
extern void ext_artifact_made(struct obj *);
extern boolean ext_artifact_known(struct obj *);
extern boolean ext_is_box(int);
extern const char *ext_fixed(int);
extern boolean ext_holds_nothing(int);
extern const char *ext_killer(struct monst *);
extern boolean ext_level_has_types(void);
extern const char *ext_water_name(coordxy, coordxy);
extern int ext_teleport_landing(coordxy, coordxy);
extern void ext_help_notices(winid);
extern void ext_show_notice(int);
extern const char *ext_rules_name(void);
extern const char *ext_conduct(int);
extern void ext_door_site(coordxy, coordxy, const char *);
extern void ext_door_rm(struct rm *, const char *);
extern const char *ext_message(const char *);
extern const char *ext_branch_name(void);
extern const char *ext_branch_noun(void);
extern boolean ext_invokable(int);
extern struct obj *ext_stash(int);
extern void ext_stash_fetch(void);
extern void ext_stash_identify(void);
extern void ext_stash_contents(void);
extern boolean ext_floats(coordxy, coordxy);
extern boolean ext_artifact_box(struct obj *);
extern boolean ext_level_solved(xint16, xint16, boolean);

#endif /* !MAKEDEFS_C && !MDLIB_C */

#endif /* EXTERN_H */`,
        },
      ],
    },
  ],
};
