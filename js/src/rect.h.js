/* $NHDT-Header: NetHack 5.0 rect.h 2026/06/20_22:26:43 NetHack-5.0:1.15 $ */
/* Copyright (c) 1990 by Jean-Christophe Collet                   */
/* NetHack may be freely redistributed.  See license for details. */

export const struct_nhrect = struct("struct_nhrect", {
    lx: coordxy, ly: coordxy,
    hx: coordxy, hy: coordxy,
});

import { coordxy } from "./global.h.js";
import { struct } from "../rt/struct.js";
