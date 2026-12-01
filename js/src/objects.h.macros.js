/* $NHDT-Header: NetHack 5.0 objects.h 2026/06/20_22:26:43 NetHack-5.0:1.41 $ */
/* Copyright (c) Mike Threepoint, 1989.                           */
/* NetHack may be freely redistributed.  See license for details. */

/*
   The data in this file is processed multiple times by its inclusion
   in several places in the code. The results depend on the definition
   of the following:
     OBJECTS_ENUM        to construct object onames enum entries (decl.h).
     OBJECTS_DESCR_INIT to construct obj_descr[] array entries (objects.c).
     OBJECTS_INIT       to construct objects[] array entries (objects.c).
*/

export function NoDes() { return 0; }

export function HARDGEM(n) { return +(n >= 8); }
