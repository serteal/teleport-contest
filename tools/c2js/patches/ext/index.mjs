// The C side of the JavaScript extension API (js/ext): one module per C file, as the port
// patches (../index.mjs).  Each call into the host is one ext_* port function (extern.h).

import allmain from "./allmain.c.mjs";
import artifact from "./artifact.c.mjs";
import artilist from "./artilist.h.mjs";
import decl from "./decl.h.mjs";
import cmd from "./cmd.c.mjs";
import displayC from "./display.c.mjs";
import doC from "./do.c.mjs";
import display from "./display.h.mjs";
import dungeon from "./dungeon.c.mjs";
import externH from "./extern.h.mjs";
import global from "./global.h.mjs";
import hack from "./hack.c.mjs";
import mondata from "./mondata.c.mjs";
import monmove from "./monmove.c.mjs";
import monst from "./monst.c.mjs";
import nhlua from "./nhlua.c.mjs";
import objclass from "./objclass.h.mjs";
import objects from "./objects.c.mjs";
import options from "./options.c.mjs";
import optlist from "./optlist.h.mjs";
import pager from "./pager.c.mjs";
import permonst from "./permonst.h.mjs";
import role from "./role.c.mjs";
import spLev from "./sp_lev.c.mjs";
import version from "./version.c.mjs";
import apply from "./apply.c.mjs";
import dokick from "./dokick.c.mjs";
import lock from "./lock.c.mjs";
import mhitu from "./mhitu.c.mjs";
import monC from "./mon.c.mjs";
import pickup from "./pickup.c.mjs";
import sounds from "./sounds.c.mjs";
import uhitm from "./uhitm.c.mjs";
import zap from "./zap.c.mjs";
import potion from "./potion.c.mjs";
import read from "./read.c.mjs";
import doName from "./do_name.c.mjs";
import objnam from "./objnam.c.mjs";
import objH from "./obj.h.mjs";
import endC from "./end.c.mjs";
import bones from "./bones.c.mjs";
import mkmaze from "./mkmaze.c.mjs";
import dig from "./dig.c.mjs";
import plineC from "./pline.c.mjs";
import trap from "./trap.c.mjs";
import dothrow from "./dothrow.c.mjs";
import insight from "./insight.c.mjs";
import wintty from "./wintty.c.mjs";
import explode from "./explode.c.mjs";
import muse from "./muse.c.mjs";
import mthrowu from "./mthrowu.c.mjs";
import spell from "./spell.c.mjs";

export const extPatches = [
  global, externH, objH, decl, display, artilist, objclass, optlist, permonst,
  allmain, artifact, cmd, displayC, doC, dungeon, hack, mondata, monmove, monst, nhlua, objects, options, pager, role, spLev, version, wintty,
  apply, dokick, lock, mhitu, monC, pickup, sounds, uhitm, zap, potion, read, doName, objnam, endC, bones, mkmaze, insight, dig, plineC, trap, dothrow, explode, muse, mthrowu, spell,
];
