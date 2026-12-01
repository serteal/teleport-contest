// Source text kept at the previous reference commit (tools/c2js/keep-previous.mjs).
//
// Each entry names a whole file, functions of a file, or definitions outside functions, whose
// upstream change makes no difference to this build, with the reason.  The port patches
// (index.mjs) apply after these, so a kept text can still carry a port change.

const PARKED = "PARKEDMONSTER(mon) is defined as (mon)->isgd && (mon)->mx == 0, the test it replaced.";

export default {
  commit: "16ff59115315917b93185d026aeefea06db9b0f4",
  // the game reads the comment-only lines of a Lua data file as empty lines
  luaComments: true,
  // the glyph-name lookup of glyphs.c below, under the names its callers use
  renames: {
    populate_glyphname_hash_indices: "fill_glyphid_cache",
    empty_glyphname_hash_indices: "free_glyphid_cache",
    glyphname_hash_indices_loaded: "glyphid_cache_status",
    dump_all_glyphnames: "dump_all_glyphids",
    wizcustom_glyphnames: "wizcustom_glyphids",
    dump_glyphnames: "dump_glyphids",
  },
  entries: [
    {
      file: "src/earlyarg.c",
      whole: true,
      // The changes are to options the game never receives: --dumpenums, --dumpglyphids, the
      // --version:paste spelling, and genl_prag(), which nothing calls.
      why: "Command-line handling; the port always starts the game as `nethack -u <name>`.",
    },
    {
      file: "sys/unix/unixmain.c",
      functions: ["process_options"],
      why: "Its changed tail handles arguments left after the options; `-u <name>` leaves none.",
    },
    {
      file: "src/glyphs.c",
      whole: true,
      // The names themselves follow the current reference (glyphs.c.mjs).
      why: "Glyph-name lookup: a cache of the names in place of a sorted index of their hashes, with the same results.",
    },
    {
      file: "src/symbols.c",
      functions: ["match_sym"],
      drop: ["search_loadsyms", "symparse_compare", "symparse_find"],
      // loadsyms[] has one name twice (S_invisible), and the binary search finds the first of
      // the two, as the linear search does
      why: "Symbol names found by a linear search in place of a binary search of a sorted copy, with the same results.",
      edits: [
        { find: "struct bounded_string {\n    const char *str;\n    size_t len;\n};\n\n", replace: "" },
      ],
    },
    {
      file: "src/detect.c",
      functions: ["gold_detect", "food_detect", "object_detect", "monster_detect", "findone",
        "display_trap_map", "trap_detect"],
      why: PARKED,
    },
    { file: "src/light.c", functions: ["show_transient_light"], why: PARKED },
    { file: "src/minion.c", functions: ["monster_census"], why: PARKED },
    {
      file: "src/sounds.c",
      functions: ["domonnoise"],
      why: "vampindex 0 and 1 have branches of their own, so `else if (vampindex > 1)` is the plain `else`.",
    },
    {
      file: "src/bones.c",
      functions: ["savebones"],
      why: "The added assert() holds: christen_monst() returned the monster it was given.",
    },
    {
      file: "src/calendar.c",
      functions: ["yyyymmddhhmmss"],
      why: "NHDATELEN + 1 is 15, the size it replaced.",
    },
    {
      file: "src/allmain.c",
      functions: ["early_init"],
      why: "Only nhUse() of its arguments was added, which does nothing.",
    },
    {
      file: "src/hacklib.c",
      functions: ["nh_snprintf"],
      // the store is to str + (size_t) -1, past the end of the port's memory, where a store is
      // dropped
      why: "The added guard skips the terminating store for a size of 0, which has no effect here.",
    },
    {
      file: "src/options.c",
      functions: ["allopt_array_init"],
      // the check runs once, from initoptions() before the configuration file is read, when
      // wizard mode cannot have been chosen yet
      why: "The added development check reports only in wizard mode, which is never on when it runs.",
    },
    {
      file: "src/options.c",
      functions: ["doset", "optfn_paranoid_confirmation"],
      why: "Snprintf() in place of Sprintf() and strncat() writes the same text, cut at the same length.",
    },
    {
      file: "src/cmd.c",
      functions: ["handler_change_autocompletions"],
      why: "Snprintf() in place of Sprintf() of a command name far shorter than the buffer.",
    },
    {
      file: "src/nhlua.c",
      functions: ["nhl_meta_u_index", "nhl_push_anything"],
      // the fields are 16-bit; their values (map coordinates, dungeon and level numbers) fit in
      // the byte the previous text reads, so Lua gets the same numbers
      why: "Lua's view of u.ux, u.uy, u.tx, u.ty and u.uz read as 16-bit fields in place of their low byte.",
    },
    {
      file: "src/version.c",
      functions: ["compare_critical_bytes"],
      // SAVEFILE_REVISION_LEVEL is 0, for which revision_increment() always returns FALSE
      why: "The added save-file revision step never accepts a file the previous text refuses.",
      edits: [
        {
          find: "    { (uchar) SAVEFILE_REVISION_LEVEL, \"savefile_revision_level\" },",
          replace: "    { 0, \"\" },",
        },
      ],
    },
    {
      file: "src/revision.c",
      drop: ["revision_increment"],
      why: "Its only caller was the revision step of compare_critical_bytes() (above).",
    },
    {
      file: "src/cfgfiles.c",
      drop: ["rcfile_interface_options", "rcfile_only_this_statement"],
      why: "Nothing calls them.",
    },
    {
      file: "src/do.c",
      drop: ["do_idlecheckpoint"],
      why: "Only the curses, Qt and Windows interfaces call it.",
    },
    {
      file: "include/optlist.h",
      // the fourth argument of NHOPTB() fills allopt[].opt_in_out, which only the development
      // check of allopt_array_init() read (kept at the previous text above)
      why: "Options' opt_in_out values, which nothing reads.",
      edits: [
        { find: "NHOPTB(accessiblemsg, Advanced, 0, opt_in,", replace: "NHOPTB(accessiblemsg, Advanced, 0, opt_out," },
        { find: "NHOPTB(autopickup, Behavior, 0, opt_in,", replace: "NHOPTB(autopickup, Behavior, 0, opt_out," },
        { find: "NHOPTB(color, Map, 0, opt_out,", replace: "NHOPTB(color, Map, 0, opt_in," },
        { find: "NHOPTB(menu_overlay, Advanced, 0, opt_out,", replace: "NHOPTB(menu_overlay, Advanced, 0, opt_in," },
        { find: "NHOPTB(travel_debug, Advanced, 0, opt_in,", replace: "NHOPTB(travel_debug, Advanced, 0, opt_out,", count: 2 },
        {
          find: String.raw`    /* this one needs unique handling because different window ports
       expect different defaults */
    NHOPTB(ascii_map, Advanced, 0, ascii_map_Def,`,
          replace: "    NHOPTB(ascii_map, Advanced, 0, opt_in,",
        },
      ],
    },
    {
      file: "include/monst.h",
      why: "The same flag values, written with fewer digits.",
      edits: [
        {
          find: String.raw`#define MON_FLOOR          0x00000000
#define MON_OFFMAP         0x00000001
#define MON_DETACH         0x00000002
#define MON_MIGRATING      0x00000004
#define MON_LIMBO          0x00000008
#define MON_BUBBLEMOVE     0x00000010
#define MON_ENDGAME_FREE   0x00000020
#define MON_ENDGAME_MIGR   0x00000040
#define MON_OBLITERATE     0x00000080
#define MON_STILL_ARRIVING 0x00000100
`,
          replace: String.raw`#define MON_FLOOR        0x00
#define MON_OFFMAP       0x01
#define MON_DETACH       0x02
#define MON_MIGRATING    0x04
#define MON_LIMBO        0x08
#define MON_BUBBLEMOVE   0x10
#define MON_ENDGAME_FREE 0x20
#define MON_ENDGAME_MIGR 0x40
#define MON_OBLITERATE   0x80
#define MON_STILL_ARRIVING 0x100
`,
        },
      ],
    },
    {
      file: "win/tty/termcap.c",
      why: "The same file-level terminal strings, declared in their previous order.",
      edits: [
        {
          find: String.raw`#if !defined(__NetBSD__)
static char *UP, *BC;
#ifdef TERMLIB
static char PC = '\0';
#endif
#endif

static char *HO, *CL, *CE, *XD, *SO, *SE, *TI, *TE;
`,
          replace: String.raw`static char *HO, *CL, *CE, *UP, *XD, *BC, *SO, *SE, *TI, *TE;
`,
        },
        {
          find: "static int SG;\nstatic char tbuf[512];\n",
          replace: "static int SG;\nstatic char PC = '\\0';\nstatic char tbuf[512];\n",
        },
      ],
    },
  ],
};
