// Development checks of the work-in-progress status (NH_DEVEL_STATUS) that the port leaves out.
//
// The current reference is marked work in progress, which turns on checks that the previous one,
// a release, compiled out.  The ones below are left out again: each writes only to the paniclog
// file or the debugging output (DEBUGFILES, never set here), or tests a condition this build
// cannot reach.  The checks whose report can reach the screen stay.

const DEVEL = "#if (NH_DEVEL_STATUS != NH_STATUS_RELEASED)\n";
const PORT = "#if (NH_DEVEL_STATUS != NH_STATUS_RELEASED) && !defined(NHJS_PORT)\n";
const leftOut = (file, count, why) => ({ file, patches: [{ why, edits: [{ find: DEVEL, replace: PORT, count }] }] });

export default [
  leftOut("src/ball.c", 4, "A refused ball-and-chain placement is noted in the paniclog only."),
  leftOut("win/tty/wintty.c", 3, "status_sanity_check() notes a status field missed by render_status() in the paniclog only."),
  leftOut("src/makemon.c", 3, "check_mongen_order() reports through debugpline() only."),
  // more than MAX_EXT_CMD (200) matching commands, or a 126-letter command prefix, cannot occur
  leftOut("src/cmd.c", 2, "The extended-command menu's two limits are never reached."),
  // the panic backtrace is compiled out (NOPANICTRACE)
  leftOut("src/sys.c", 1, "The gdb panic backtrace setting is never used."),
  // the build defines no NETHACK_GIT_BRANCH, so the branch is always null
  leftOut("src/version.c", 1, "The version text's git branch is never set."),
];
