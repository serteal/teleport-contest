/* $NHDT-Header: NetHack 5.0 coord.h 2026/06/20_22:26:43 NetHack-5.0:1.16 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) Kenneth Lorber, Kensington, Maryland, 2015. */
/* NetHack may be freely redistributed.  See license for details. */

export const struct_nhcoord = struct("struct_nhcoord", {
    x: coordxy, y: coordxy,
});

import { coordxy } from "./global.h.js";
import { struct } from "../rt/struct.js";
