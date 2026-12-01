// rt/port.js: platform functions called by emitted code that have no C definition to emit.
//
// They are the host callbacks of the game driver (declared in sys/c2js/nhjs_tty_api.c),
// the data-file installer and the extension host's entry points; each forwards to the
// host (machine.libc(name, args)), which implements them in js/host (host/boot.js).

import { libc_function } from "./heap.js";
export { longjmp } from "./setjmp.js";

function port(name) { return libc_function(name); }

// installs the game data files (js/dat) into the file system
export const nhjs_install_data_files = port("nhjs_install_data_files");
// host callbacks of sys/c2js/nhjs_tty_api.c
export const nhjs_js_boundary = port("nhjs_js_boundary");
export const nhjs_js_capture = port("nhjs_js_capture");
export const nhjs_js_history = port("nhjs_js_history"); // #undo, #redo (js/phase2/session.js)
export const nhjs_js_key = port("nhjs_js_key");
export const nhjs_js_resume = port("nhjs_js_resume"); // loop tops (js/phase2/loop-resume.js)
// the JavaScript extension host (js/ext/loader.js, include/extern.h's ext_* functions).
// The extension port patches insert their calls into the C sources at the sites API.md names;
// each call site in js/src carries, from the C, a comment naming the hook or rule, the js/ext
// file that answers and what the answer means.  host/boot.js binds each name to the running
// session's extension host, or, in a game without one, to NetHack's own answer (EXT_NATIVE).
export const ext_mods_option = port("ext_mods_option");
export const ext_mods_value = port("ext_mods_value");
export const ext_selector = port("ext_selector");
export const ext_load = port("ext_load");
export const ext_version_line = port("ext_version_line");
export const ext_dungeons_made = port("ext_dungeons_made");
export const ext_level_name = port("ext_level_name");
export const ext_build_level = port("ext_build_level");
export const ext_map_glyphinfo = port("ext_map_glyphinfo");
export const ext_flush_reflections = port("ext_flush_reflections");
export const ext_map_description = port("ext_map_description");
export const ext_cmd_before = port("ext_cmd_before");
export const ext_cmd_handled = port("ext_cmd_handled");
export const ext_end_turn = port("ext_end_turn");
export const ext_hero_step = port("ext_hero_step");
export const ext_hero_bump = port("ext_hero_bump");
export const ext_hero_climb = port("ext_hero_climb");
export const ext_level_leave = port("ext_level_leave");
export const ext_level_travel = port("ext_level_travel");
export const ext_transfer_landing = port("ext_transfer_landing");
export const ext_monster_before = port("ext_monster_before");
export const ext_monster_after = port("ext_monster_after");
export const ext_monster_lifesave = port("ext_monster_lifesave");
export const ext_monster_killed = port("ext_monster_killed");
export const ext_attack_monster = port("ext_attack_monster");
export const ext_zap_monster = port("ext_zap_monster");
export const ext_ray_at = port("ext_ray_at");
export const ext_hero_kick = port("ext_hero_kick");
export const ext_chat = port("ext_chat");
export const ext_monster_attack_hero = port("ext_monster_attack_hero");
export const ext_pickup = port("ext_pickup");
export const ext_object_used = port("ext_object_used");
export const ext_pick_lock = port("ext_pick_lock");
export const ext_fixed = port("ext_fixed");
export const ext_holds_nothing = port("ext_holds_nothing");
export const ext_killer = port("ext_killer");
export const ext_artifact_made = port("ext_artifact_made");
export const ext_artifact_known = port("ext_artifact_known");
export const ext_level_has_types = port("ext_level_has_types");
export const ext_water_name = port("ext_water_name");
export const ext_teleport_landing = port("ext_teleport_landing");
export const ext_help_notices = port("ext_help_notices");
export const ext_show_notice = port("ext_show_notice");
export const ext_rules_name = port("ext_rules_name");
export const ext_conduct = port("ext_conduct");
export const ext_door_site = port("ext_door_site");
export const ext_door_rm = port("ext_door_rm");
export const ext_message = port("ext_message");
export const ext_branch_name = port("ext_branch_name");
export const ext_branch_noun = port("ext_branch_noun");
export const ext_invokable = port("ext_invokable");
export const ext_stash = port("ext_stash");
export const ext_stash_fetch = port("ext_stash_fetch");
export const ext_stash_identify = port("ext_stash_identify");
export const ext_stash_contents = port("ext_stash_contents");
export const ext_floats = port("ext_floats");
export const ext_artifact_box = port("ext_artifact_box");
export const ext_level_solved = port("ext_level_solved");
