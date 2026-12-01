/* $NHDT-Header: NetHack 5.0 apply.c 2026/06/20_16:30:40 NetHack-5.0:1.486 $ */
/* Copyright (c) Stichting Mathematisch Centrum, Amsterdam, 1985. */
/*-Copyright (c) Robert Patrick Rankin, 2012. */
/* NetHack may be freely redistributed.  See license for details. */

 /* occupation callback */

const no_elbow_room = init_string(static_array("no_elbow_room", char, sizeof_string("don't have enough elbow-room to maneuver.")), _("don't have enough elbow-room to maneuver."), true);

export function do_blinding_ray(obj$) { /* void */
    const $frame = stack_frame(); try {
    const obj = stack_var(ptr_to(struct_obj), obj$);
    let mtmp = bhit(u.dx, u.dy, COLNO, FLASHED_LIGHT,
                              null,
                              null, obj);

    obj[0].ox = u.ux, obj[0].oy = u.uy; /* flash_hits_mon() wants this */
    if (mtmp) {
        flash_hits_mon(mtmp, obj[0]);
        if (obj[0].otyp == EXPENSIVE_CAMERA)
            see_monster_closeup(mtmp, TRUE); /* TRUE for photo */
    }
    /* normally bhit() would do this but for FLASHED_LIGHT we want it
       to be deferred until after flash_hits_mon() */
    transient_light_cleanup();
    } finally { stack_pop($frame); }
}

function use_camera(obj) { /* int */
    if (Underwater()) {
        pline(_("Using your camera underwater would void the warranty."));
        return ECMD_OK;
    }
    if (!getdir(0))
        return ECMD_CANCEL;

    if (obj.spe <= 0) {
        pline1(nothing_happens());
        return ECMD_TIME;
    }
    consume_obj_charge(obj, TRUE);

    if (obj.cursed && !rn2(2)) {
        zapyourself(obj, TRUE);
    } else if (u.uswallow) {
        You(_("take a picture of %s %s."), s_suffix(mon_nam(u.ustuck)),
            mbodypart(u.ustuck, STOMACH));
    } else if (u.dz) {
        You(_("take a picture of the %s."),
            (u.dz > 0) ? surface(u.ux, u.uy) : ceiling(u.ux, u.uy));
    } else if (!u.dx && !u.dy) {
        /* TODO:  we ought to have a "selfie" joke here... */
        zapyourself(obj, TRUE);
    } else {
        do_blinding_ray(obj);
    }
    return ECMD_TIME;
}

function use_towel(obj) { /* int */
    let drying_feedback = +(obj == uwep);

    if (!freehand()) {
        You(_("have no free %s!"), body_part(HAND));
        return ECMD_OK;
    } else if (obj == ublindf) {
        You(_("cannot use it while you're wearing it!"));
        return ECMD_OK;
    } else if (obj.cursed) {
        let old;

        switch (rn2(3)) {
        case 2:
            old = (Glib() & TIMEOUT);
            make_glib(int(old) + rn1(10, 3)); /* + 3..12 */
            Your(_("%s %s!"), makeplural(body_part(HAND)),
                 (old ? _("are filthier than ever") : _("get slimy")));
            if (is_wet_towel(obj))
                dry_a_towel(obj, -1, drying_feedback);
            return ECMD_TIME;
        case 1:
            if (!ublindf) {
                old = u.ucreamed;
                u.ucreamed += unsigned(rn1(10, 3));
                pline(_("Yecch!  Your %s %s gunk on it!"), body_part(FACE),
                      (old ? _("has more") : _("now has")));
                make_blinded(BlindedTimeout() + u.ucreamed - old, TRUE);
            } else {
                let what;

                what = (ublindf.otyp == LENSES)
                           ? _("lenses")
                           : (obj.otyp == ublindf.otyp) ? _("other towel")
                                                          : _("blindfold");
                if (ublindf.cursed) {
                    You(_("push your %s %s."), what,
                        rn2(2) ? _("cock-eyed") : _("crooked"));
                } else {
                    let saved_ublindf = ublindf;
                    You(_("push your %s off."), what);
                    Blindf_off(ublindf);
                    dropx(saved_ublindf);
                }
            }
            if (is_wet_towel(obj))
                dry_a_towel(obj, -1, drying_feedback);
            return ECMD_TIME;
        case 0:
            break;
        }
    }

    if (Glib()) {
        make_glib(0);
        You(_("wipe off your %s."),
            !uarmg ? makeplural(body_part(HAND)) : gloves_simple_name(uarmg));
        if (is_wet_towel(obj))
            dry_a_towel(obj, -1, drying_feedback);
        return ECMD_TIME;
    } else if (u.ucreamed) {
        incr_itimeout(ref_of(u.uprops[BLINDED], "intrinsic"), (-1 * int(u.ucreamed)));
        u.ucreamed = 0;
        if (!Blinded()) {
            pline(_("You've got the glop off."));
            if (!gulp_blnd_check()) {
                set_itimeout(ref_of(u.uprops[BLINDED], "intrinsic"), 1);
                make_blinded(0, TRUE);
            }
        } else {
            Your(_("%s feels clean now."), body_part(FACE));
        }
        if (is_wet_towel(obj))
            dry_a_towel(obj, -1, drying_feedback);
        return ECMD_TIME;
    }

    Your(_("%s and %s are already clean."), body_part(FACE),
         makeplural(body_part(HAND)));

    return ECMD_OK;
}

/* maybe give a stethoscope message based on floor objects */
function its_dead(rx, ry, resp) { /* boolean */
    const $frame = stack_frame(); try {
    let buf = stack_array(char, BUFSZ);
    let more_corpses;
    let mptr;
    let corpse = sobj_at(CORPSE, rx, ry),
               statue = sobj_at(STATUE, rx, ry);

    if (!can_reach_floor(TRUE)) { /* levitation or unskilled riding */
        corpse = null;               /* can't reach corpse on floor */
        /* you can't reach tiny statues (even though you can fight
           tiny monsters while levitating--consistency, what's that?) */
        while (statue && mons[statue.corpsenm].msize == MZ_TINY)
            statue = nxtobj(statue, STATUE, TRUE);
    }
    /* when both corpse and statue are present, pick the uppermost one */
    if (corpse && statue) {
        if (nxtobj(statue, CORPSE, TRUE) == corpse)
            corpse = null; /* corpse follows statue; ignore it */
        else
            statue = null; /* corpse precedes statue; ignore statue */
    }
    more_corpses = (corpse && nxtobj(corpse, CORPSE, TRUE) ? 1 : 0);

    /* additional stethoscope messages from jyoung@apanix.apana.org.au */
    if (!corpse && !statue) {
        ; /* nothing to do */
    } else if (Hallucination()) {
        if (!corpse) {
            /* it's a statue */
            strcpy(buf, _("You're both stoned"));
        } else if (corpse.quan == 1 && !more_corpses) {
            let gndr = 2; /* neuter: "it" */
            let mtmp = get_mtraits(corpse, FALSE);

            /* (most corpses don't retain the monster's sex, so
               we're usually forced to use generic pronoun here) */
            if (mtmp) {
                mtmp.data = mons[mtmp.mnum];
                gndr = pronoun_gender(mtmp, PRONOUN_NO_IT);
            } else {
                mptr = mons[corpse.corpsenm];
                if (is_female(mptr))
                    gndr = 1;
                else if (is_male(mptr))
                    gndr = 0;
            }
            sprintf(buf, _("%s's dead"), genders[gndr].he); /* "he"/"she"/"it" */
            chars[buf + 0] = highc(chars[buf + 0]);
        } else { /* plural */
            strcpy(buf, _("They're dead"));
        }
        /* variations on "He's dead, Jim." (Star Trek's Dr McCoy) */
        You_hear(_("a voice say, \"%s, Jim.\""), buf);
        resp[0] = ECMD_TIME;
        return TRUE;
    } else if (corpse) {
        let here = u_at(rx, ry),
                one = +(corpse.quan == 1 && !more_corpses), reviver = FALSE;
        let visglyph, corpseglyph;

        visglyph = glyph_at(rx, ry);
        corpseglyph = obj_to_glyph(corpse, rn2);

        if (Blind() && (visglyph != corpseglyph))
            map_object(corpse, TRUE);

        if (Role_if(PM_HEALER)) {
            /* ok to reset `corpse' here; we're done with it */
            do {
                if (obj_has_timer(corpse, REVIVE_MON))
                    reviver = TRUE;
                else
                    corpse = nxtobj(corpse, CORPSE, TRUE);
            } while (corpse && !reviver);
        }
        You(_("determine that %s unfortunate being%s %s%s dead."),
            one ? (here ? _("this") : _("that")) : (here ? _("these") : _("those")),
            one ? _("") : _("s"), one ? _("is") : _("are"), reviver ? _(" mostly") : _(""));
        return TRUE;
    } else { /* statue */
        let what, how;

        mptr = mons[statue.corpsenm];
        if (Blind()) { /* ignore statue->dknown; it'll always be set */
            sprintf(buf, _("%s %s"), u_at(rx, ry) ? _("This") : _("That"), humanoid(mptr) ? _("person") : _("creature"))

;
            what = buf;
        } else {
            what = obj_pmname(statue);
            if (!type_is_pname(mptr))
                what = The(what);
        }
        how = _("fine");
        if (Role_if(PM_HEALER)) {
            let ttmp = t_at(rx, ry);

            if (ttmp && ttmp.ttyp == STATUE_TRAP)
                how = _("extraordinary");
            else if (Has_contents(statue))
                how = _("remarkable");
        }

        pline(_("%s is in %s health for a statue."), what, how);
        return TRUE;
    }
    return FALSE; /* no corpse or statue */
    } finally { stack_pop($frame); }
}

const hollow_str = init_string(static_array("hollow_str", char, sizeof_string("a hollow sound.  This must be a secret %s!")), _("a hollow sound.  This must be a secret %s!"), true);

/* Strictly speaking it makes no sense for usage of a stethoscope to
   not take any time; however, unless it did, the stethoscope would be
   almost useless.  As a compromise, one use per turn is free, another
   uses up the turn; this makes curse status have a tangible effect. */
function use_stethoscope(obj) { /* int */
    const $frame = stack_frame(); try {
    let mtmp;
    let lev;
    let res = stack_var(int);
    let rx, ry;
    let interference = (u.uswallow && is_whirly(u.ustuck.data)
                            && !rn2(Role_if(PM_HEALER) ? 10 : 3) ? 1 : 0);

    if (nohands(gy.youmonst.data)) {
        You(_("have no hands!")); /* not `body_part(HAND)' */
        return ECMD_OK;
    } else if (Deaf()) {
        You_cant(_("hear anything!"));
        return ECMD_OK;
    } else if (!freehand()) {
        You(_("have no free %s."), body_part(HAND));
        return ECMD_OK;
    }
    if (!getdir(0))
        return ECMD_CANCEL;

    res[0] = (gh.hero_seq == svc.context.stethoscope_seq) ? ECMD_TIME : ECMD_OK;
    svc.context.stethoscope_seq = gh.hero_seq;

    gb.bhitpos.x = u.ux, gb.bhitpos.y = u.uy; /* tentative, reset below */
    gn.notonhead = u.uswallow;
    if (u.usteed && u.dz > 0) {
        if (interference) {
            pline(_("%s interferes."), Monnam(u.ustuck));
            mstatusline(u.ustuck);
        } else
            mstatusline(u.usteed);
        return res[0];
    } else if (u.uswallow && (u.dx || u.dy || u.dz)) {
        mstatusline(u.ustuck);
        return res[0];
    } else if (u.uswallow && interference) {
        pline(_("%s interferes."), Monnam(u.ustuck));
        mstatusline(u.ustuck);
        return res[0];
    } else if (u.dz) {
        if (Underwater()) {
             ;
            You_hear(_("faint splashing."));
        } else if (u.dz < 0 || !can_reach_floor(TRUE)) {
            cant_reach_floor(u.ux, u.uy, +(u.dz < 0), TRUE, FALSE);
        } else if (its_dead(u.ux, u.uy, res)) {
            ; /* message already given */
        } else if (Is_stronghold(u.uz)) {
             ;
            You_hear(_("the crackling of hellfire."));
        } else {
            pline_The(_("%s seems healthy enough."), surface(u.ux, u.uy));
        }
        return res[0];
    } else if (obj.cursed && !rn2(2)) {
         ;
        You_hear(_("your heart beat."));
        return res[0];
    }
    confdir(FALSE);
    if (!u.dx && !u.dy) {
        ustatusline();
        return res[0];
    }
    rx = u.ux + u.dx;
    ry = u.uy + u.dy;
    if (!isok(rx, ry)) {
         ;
        You_hear(_("a faint typing noise."));
        return ECMD_OK;
    }
    if ((mtmp = m_at(rx, ry)) != null) {
        let mnm = x_monnam(mtmp, ARTICLE_A, 0,
                                   (SUPPRESS_IT | SUPPRESS_INVISIBLE
                                    /* stethoscope reveals true form; seemimic
                                       below will clear mtmp->mappearance */
                                    | SUPPRESS_MAPPEARANCE), FALSE);

        /* gb.bhitpos needed by mstatusline() iff mtmp is a long worm */
        gb.bhitpos.x = rx, gb.bhitpos.y = ry;
        gn.notonhead = +(mtmp.mx != rx || mtmp.my != ry);

        if (mtmp.mundetected) {
            if (!canspotmon(mtmp))
                There(_("is %s hidden there."), mnm);
            mtmp.mundetected = 0;
            newsym(mtmp.mx, mtmp.my);
        } else if (mtmp.mappearance) {
            let what = _("thing");
            let use_plural = FALSE;
            let dummyobj = stack_struct(struct_obj), odummy;

            switch (M_AP_TYPE(mtmp)) {
            case M_AP_OBJECT:
                /* FIXME?
                 *  we should probably be using object_from_map() here
                 */
                odummy = init_dummyobj(dummyobj, short(mtmp.mappearance), 1);
                /* simple_typename() yields "fruit" for any named fruit;
                   we want the same thing '//' or ';' shows: "slime mold"
                   or "grape" or "slice of pizza" */
                if (odummy.otyp == SLIME_MOLD && has_mcorpsenm(mtmp)) {
                    odummy.spe = MCORPSENM(mtmp);
                    what = simpleonames(odummy);
                } else {
                    what = simple_typename(odummy.otyp);
                }
                use_plural = +(is_boots(odummy) || is_gloves(odummy)
                              || odummy.otyp == LENSES);
                break;
            case M_AP_MONSTER: /* ignore Hallucination here */
                what = pmname(mons[mtmp.mappearance], Mgender(mtmp));
                break;
            case M_AP_FURNITURE:
                what = defsyms[mtmp.mappearance].explanation;
                break;
            }
            seemimic(mtmp);
            pline(_("%s %s %s really %s."),
                  use_plural ? _("Those") : _("That"), what,
                  use_plural ? _("are") : _("is"), mnm);
        } else if (flags.verbose && !canspotmon(mtmp)) {
            There(_("is %s there."), mnm);
        }

        mstatusline(mtmp);
        if (!canspotmon(mtmp))
            map_invisible(rx, ry);
        return res[0];
    }
    if (unmap_invisible(rx,ry))
        pline_The(_("invisible monster must have moved."));

    lev = levl()[rx][ry];
    switch (lev.typ) {
    case SDOOR:
        ;
        You_hear(hollow_str, _("door"));
        cvt_sdoor_to_door(lev); /* ->typ = DOOR */
        recalc_block_point(rx, ry);
        feel_newsym(rx, ry);
        return res[0];
    case SCORR:
        You_hear(hollow_str, _("passage"));
        lev.typ = CORR, lev.flags = 0;
        unblock_point(rx, ry);
        feel_newsym(rx, ry);
        return res[0];
    }

    if (!its_dead(rx, ry, res))
        You(_("hear nothing special.")); /* not You_hear()  */
    return res[0];
    } finally { stack_pop($frame); }
}

const whistle_str = init_string(static_array("whistle_str", char, sizeof_string("produce a %s whistling sound.")), _("produce a %s whistling sound."), true);
const alt_whistle_str = init_string(static_array("alt_whistle_str", char, sizeof_string("produce a %s, sharp vibration.")), _("produce a %s, sharp vibration."), true);

function use_whistle(obj) { /* void */
    if (!can_blow(gy.youmonst)) {
        You(_("are incapable of using the whistle."));
    } else if (Underwater()) {
        You(_("blow bubbles through %s."), yname(obj));
    } else {
        if (Deaf())
            You_feel(_("rushing air tickle your %s."), body_part(NOSE));
        else
            You(whistle_str, obj.cursed ? _("shrill") : _("high"));
         ;
        wake_nearby(TRUE);
        if (obj.cursed)
            vault_summon_gd();
    }
}

function use_magic_whistle(obj) { /* void */
    if (!can_blow(gy.youmonst)) {
        You(_("are incapable of using the whistle."));
    } else if (obj.cursed && !rn2(2)) {
        You(_("produce a %shigh-%s."), Underwater() ? _("very ") : _(""),
            Deaf() ? _("frequency vibration") : _("pitched humming noise"));
        wake_nearby(TRUE);
        if (!rn2(2) && !noteleport_level(gy.youmonst))
            tele_to_rnd_pet();
    } else {
        /* it's magic!  it works underwater too (at a higher pitch) */
        You(Deaf() ? alt_whistle_str : whistle_str,
            Hallucination() ? _("normal")
            : (Underwater() && !Deaf()) ? _("strange, high-pitched")
              : _("strange"));
         ;
        magic_whistled(obj);
    }
}

/* 'obj' is assumed to be a magic whistle */
function magic_whistled(obj) { /* void */
    const $frame = stack_frame(); try {
    let mtmp, nextmon;
    let buf = stack_array(char, BUFSZ), mnam = 0,
         shiftbuf = stack_array(char, BUFSZ + sizeof_string("shifts location")),
         appearbuf = stack_array(char, BUFSZ + sizeof_string("appears")),
         disappearbuf = stack_array(char, BUFSZ + sizeof_string("disappears"));
    let oseen, nseen,
            already_discovered = +(objects[obj.otyp].oc_name_known != 0);
    let omx, omy, shift = 0, appear = 0, disappear = 0, trapped = 0;

    /* stasis prevents magic-whistling */
    if (svl.level.flags.stasis_until >= svm.moves)
        return;

    /* need to copy (up to 3) names as they're collected rather than just
       save pointers to them, otherwise churning through every mbuf[] might
       clobber the ones we care about */
    chars[shiftbuf + 0] = chars[appearbuf + 0] = chars[disappearbuf + 0] = ord('\0');

    for (mtmp = fmon(); mtmp; mtmp = nextmon) {
        nextmon = mtmp.nmon; /* trap might kill mon */
        if (DEADMONSTER(mtmp))
            continue;
        /* only tame monsters are affected;
           steed is already at your location, so not affected;
           this avoids trap issues if you're on a trap location */
        if (!mtmp.mtame || mtmp == u.usteed)
            continue;
        if (mtmp.mtrapped) {
            /* no longer in previous trap (affects mintrap) */
            mtmp.mtrapped = 0;
            fill_pit(mtmp.mx, mtmp.my);
        }

        oseen = canspotmon(mtmp); /* old 'seen' status */
        if (oseen) /* get name in case it's one we'll remember */
            mnam = y_monnam(mtmp); /* before mnexto(); it might disappear */
        /* mimic must be revealed before we know whether it
           actually moves because line-of-sight may change */
        if (M_AP_TYPE(mtmp))
            seemimic(mtmp);
        omx = mtmp.mx, omy = mtmp.my;
        mnexto(mtmp, !already_discovered ? RLOC_MSG : RLOC_NONE);

        if (mtmp.mx != omx || mtmp.my != omy) {
            if (mtmp.mundetected) { /* reveal non-mimic hider that moved */
                mtmp.mundetected = 0;
                newsym(mtmp.mx, mtmp.my);
            }
            /*
             * FIXME:
             *  All relocated monsters should change positions essentially
             *  simultaneously but we're dealing with them sequentially.
             *  That could kill some off in the process, each time leaving
             *  their target position (which should be occupied at least
             *  momentarily) available as a potential death trap for others.
             *
             *  Also, teleporting onto a trap introduces message sequencing
             *  issues.  We try to avoid the most obvious non sequiturs by
             *  checking whether pline() got called during mintrap().
             *  iflags.last_msg will be changed from the value we set here
             *  to PLNMSG_UNKNOWN in that situation.
             */
            iflags.last_msg = PLNMSG_enum; /* not a specific message */
            if (mintrap(mtmp, NO_TRAP_FLAGS) == Trap_Killed_Mon)
                change_luck(-1);
            if (iflags.last_msg != PLNMSG_enum) {
                ++trapped;
                continue;
            }
            /* dying while seen would have issued a message and not get here;
               being sent to an unseen location and dying there should be
               included in the disappeared case */
            nseen = DEADMONSTER(mtmp) ? FALSE : canspotmon(mtmp);

            if (nseen) {
                mnam = y_monnam(mtmp);
                if (oseen) {
                    if (++shift == 1)
                        sprintf(shiftbuf, _("%s shifts location"), mnam);
                } else {
                    if (++appear == 1)
                        sprintf(appearbuf, _("%s appears"), mnam);
                }
            } else if (oseen) {
                if (++disappear == 1)
                    sprintf(disappearbuf, _("%s disappears"), mnam);
            }
        }
    }

    /*
     * If any pets changed location, (1) they might have been in view
     * before and still in view after, (2) out of view before but in
     * view after, (3) in view before but out of view after (perhaps
     * on the far side of a boulder/door/wall), or (4) out of view
     * before and still out of view after.  The first two cases are
     * the usual ones; the fourth will happen if the hero can't see.
     *
     * If the magic whistle hasn't been discovered yet, rloc() issued
     * any applicable vanishing and/or appearing messages, and we make
     * it become discovered now if any pets moved within or into view.
     * If it has already been discovered, we told rloc() not to issue
     * messages and will issue one cumulative message now (for any of
     * the first three cases, not the fourth) to reduce verbosity for
     * the first case of a single pet (avoid "vanishes and reappears")
     * and greatly reduce verbosity for multiple pets regardless of
     * each one's case.
     */
    chars[buf + 0] = ord('\0');
    if (!already_discovered) {
        /* message(s) were handled by rloc(); if only noticeable change was
           pet(s) disappearing, the magic whistle won't become discovered */
        if (shift + appear + trapped > 0)
            makeknown(obj.otyp);
    } else {
        /* could use array of cardinal number names like wishcmdassist() but
           extra precision above 3 or 4 seems pedantic; not used for 0 or 1 */

        /* magic whistle is already discovered so rloc() message(s)
           were suppressed above; if any discernible relocation occurred,
           construct a message now and issue it below */
        if (shift > 0) {
            if (shift > 1)
                sprintf(shiftbuf, _("%s creatures shift locations"), HowMany(shift))
;
            copynchars(buf, upstart(shiftbuf), sizeof(array_of(char, BUFSZ)) - 1);
        }
        if (appear > 0) {
            if (appear > 1)
                /* shift==0: N creatures appear;
                   shift==1: Foo shifts location and N other creatures appear;
                   shift >1: M creatures shift locations and N others appear */
                sprintf(appearbuf, _("%s %s appear"), HowMany(appear), (shift == 0) ? _("creatures")
                        : (shift == 1) ? _("other creatures")
                          : _("others"))
;
            if (shift == 0)
                copynchars(buf, upstart(appearbuf), sizeof(array_of(char, BUFSZ)) - 1);
            else
                Snprintf(eos(buf), unsigned(sizeof(array_of(char, BUFSZ)) - strlen(buf)), _("%s %s"), disappear ? _(",") : _(" and"), appearbuf)

;
        }
        if (disappear > 0) {
            if (disappear > 1)
                sprintf(disappearbuf, _("%s %s disappear"), HowMany(disappear), (shift == 0 && appear == 0) ? _("creatures")
                        : (shift < 2 && appear < 2) ? _("other creatures")
                          : _("others"))
;
            if (shift + appear == 0)
                copynchars(buf, upstart(disappearbuf), sizeof(array_of(char, BUFSZ)) - 1);
            else
                Snprintf(eos(buf), unsigned(sizeof(array_of(char, BUFSZ)) - strlen(buf)), _("%s and %s"), (shift && appear) ? _(",") : _(""), disappearbuf)
;
        }
    }
    if (chars[buf])
        pline(_("%s."), buf);
    return;
    } finally { stack_pop($frame); }
}
export function HowMany(n) { return ((n < 2) ? _("sqrt(-1)") : (n == 2) ? _("two") : (n == 3) ? _("three") : (n == 4) ? _("four") : (n <= 7) ? _("several") : _("many")); }

export function um_dist(x, y, n) { /* boolean */
    return (+(abs(u.ux - x) > n || abs(u.uy - y) > n));
}

export function number_leashed() { /* int */
    let i = 0;
    let obj;

    for (obj = gi.invent; obj; obj = obj.nobj)
        if (obj.otyp == LEASH && obj.corpsenm != 0)
            i++;
    return i;
}

/* otmp is about to be destroyed or stolen */
export function o_unleash(otmp) { /* void */
    let mtmp;

    for (mtmp = fmon(); mtmp; mtmp = mtmp.nmon)
        if (mtmp.m_id == unsigned(otmp.corpsenm)) {
            mtmp.mleashed = 0;
            break;
        }
    otmp.corpsenm = 0;
    update_inventory();
}

/* mtmp is about to die, or become untame */
export function m_unleash(mtmp, feedback) { /* void */
    let otmp;

    if (feedback) {
        if (canseemon(mtmp))
            pline_mon(mtmp, _("%s pulls free of %s leash!"),
                      Monnam(mtmp), mhis(mtmp));
        else
            Your(_("leash falls slack."));
    }
    if ((otmp = get_mleash(mtmp)) != null) {
        otmp.corpsenm = 0;
        update_inventory();
    }
    mtmp.mleashed = 0;
}

/* player is about to die (for bones) */
export function unleash_all() { /* void */
    let otmp;
    let mtmp;

    for (otmp = gi.invent; otmp; otmp = otmp.nobj)
        if (otmp.otyp == LEASH)
            otmp.corpsenm = 0;
    for (mtmp = fmon(); mtmp; mtmp = mtmp.nmon)
        mtmp.mleashed = 0;
}

export const MAXLEASHED = 2;

export function leashable(mtmp) { /* boolean */
    return (+(mtmp.mnum != PM_LONG_WORM
                       && !unsolid(mtmp.data)
                       && (!nolimbs(mtmp.data) || has_head(mtmp.data))));
}

function use_leash(obj) { /* int */
    const $frame = stack_frame(); try {
    let cc = stack_struct(struct_nhcoord);
    let mtmp;

    if (u.uswallow) {
        /* if the leash isn't in use, assume we're trying to leash
           the engulfer; if it is use, distinguish between removing
           it from the engulfer versus from some other creature
           (note: the two in-use cases can't actually occur; all
           leashes are released when the hero gets engulfed) */
        You_cant((!obj.corpsenm
                  ? _("leash %s from inside.")
                  : (obj.corpsenm == int(u.ustuck.m_id))
                    ? _("unleash %s from inside.")
                    : _("unleash anything from inside %s.")),
                 noit_mon_nam(u.ustuck));
        return ECMD_OK;
    }
    if (!obj.corpsenm && number_leashed() >= MAXLEASHED) {
        You(_("cannot leash any more pets."));
        return ECMD_OK;
    }

    if (!get_adjacent_loc(0, 0, u.ux, u.uy, cc))
        return ECMD_OK;

    if (u_at(cc.x, cc.y)) {
        if (u.usteed && u.dz > 0) {
            mtmp = u.usteed;
            use_leash_core(obj, mtmp, cc, 1);
            return ECMD_TIME;
        }
        pline(_("Leash yourself?  Very funny..."));
        return ECMD_OK;
    }

    /*
     * From here on out, return value is 1 == a move is used.
     */

    if (!(mtmp = m_at(cc.x, cc.y))) {
        There(_("is no creature there."));
        unmap_invisible(cc.x, cc.y);
        return ECMD_TIME;
    }

    use_leash_core(obj, mtmp, cc, canspotmon(mtmp));
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

function use_leash_core(obj, mtmp, cc, spotmon) { /* void */
    const $frame = stack_frame(); try {
    if (!spotmon && !glyph_is_invisible(levl()[cc.x][cc.y].glyph)) {
        /* for the unleash case, we don't verify whether this unseen
           monster is the creature attached to the current leash */
        You(_("fail to %sleash something."), obj.corpsenm ? _("un") : _(""));
        /* trying again will work provided the monster is tame
           (and also that it doesn't change location by retry time) */
        map_invisible(cc.x, cc.y);
    } else if (!mtmp.mtame) {
        pline(_("%s %s leashed!"), Monnam(mtmp),
              (!obj.corpsenm) ? _("cannot be") : _("is not"));
    } else if (!obj.corpsenm) {
        /* applying a leash which isn't currently in use */
        if (mtmp.mleashed) {
            pline(_("This %s is already leashed."),
                  spotmon ? l_monnam(mtmp) : _("creature"));
        } else if (unsolid(mtmp.data)) {
            pline(_("The leash would just fall off."));
        } else if (nolimbs(mtmp.data) && !has_head(mtmp.data)) {
            pline(_("%s has no extremities the leash would fit."),
                  Monnam(mtmp));
        } else if (!leashable(mtmp)) {
            let lmonbuf = stack_array(char, BUFSZ);
            let lmonnam = l_monnam(mtmp);

            if (cc.x != mtmp.mx || cc.y != mtmp.my) {
                sprintf(lmonbuf, _("%s tail"), s_suffix(lmonnam));
                lmonnam = lmonbuf;
            }
            pline(_("The leash won't fit onto %s%s."), spotmon ? _("your ") : _(""),
                  lmonnam);
        } else {
            You(_("slip the leash around %s%s."), spotmon ? _("your ") : _(""),
                l_monnam(mtmp));
            mtmp.mleashed = 1;
            obj.corpsenm = int(mtmp.m_id);
            mtmp.msleeping = 0;
            update_inventory();
        }
    } else {
        /* applying a leash which is currently in use */
        if (obj.corpsenm != int(mtmp.m_id)) {
            pline(_("This leash is not attached to that creature."));
        } else if (obj.cursed) {
            pline_The(_("leash would not come off!"));
            set_bknown(obj, 1);
        } else {
            mtmp.mleashed = 0;
            obj.corpsenm = 0;
            update_inventory();
            You(_("remove the leash from %s%s."),
                spotmon ? _("your ") : _(""), l_monnam(mtmp));
        }
    }
    } finally { stack_pop($frame); }
}

/* assuming mtmp->mleashed has been checked */
export function get_mleash(mtmp) { /* struct obj * */
    let otmp;

    for (otmp = gi.invent; otmp; otmp = otmp.nobj)
        if (otmp.otyp == LEASH && unsigned(otmp.corpsenm) == mtmp.m_id)
            break;
    return otmp;
}

function mleashed_next2u(mtmp) { /* boolean */
    if (mtmp.mleashed) {
        if (!m_next2u(mtmp))
            mnexto(mtmp, RLOC_NOMSG);
        if (!m_next2u(mtmp)) {
            let otmp = get_mleash(mtmp);

            if (!otmp) {
                impossible(_("leashed-unleashed mon?"));
                return TRUE;
            }

            if (otmp.cursed)
                return TRUE;
            mtmp.mleashed = 0;
            otmp.corpsenm = 0;
            update_inventory();
            You_feel(_("%s leash go slack."),
                     (number_leashed() > 1) ? _("a") : _("the"));
        }
    }
    return FALSE;
}

export function next_to_u() { /* boolean */
    if (get_iter_mons(mleashed_next2u))
        return FALSE;

    /* no pack mules for the Amulet */
    if (u.usteed && mon_has_amulet(u.usteed))
        return FALSE;
    return TRUE;
}

export function check_leash(x, y) { /* void */
    let otmp;
    let mtmp;

    for (otmp = gi.invent; otmp; otmp = otmp.nobj) {
        if (otmp.otyp != LEASH || otmp.corpsenm == 0)
            continue;
        mtmp = find_mid(unsigned(otmp.corpsenm), FM_FMON);
        if (!mtmp) {
            impossible(_("leash in use isn't attached to anything?"));
            otmp.corpsenm = 0;
            continue;
        }
        if (dist2(u.ux, u.uy, mtmp.mx, mtmp.my)
            > dist2(x, y, mtmp.mx, mtmp.my)) {
            if (!um_dist(mtmp.mx, mtmp.my, 3)) {
                ; /* still close enough */
            } else if (otmp.cursed && !breathless(mtmp.data)) {
                if (um_dist(mtmp.mx, mtmp.my, 5)
                    || (mtmp.mhp -= rnd(2)) <= 0) {
                    let save_pacifism = u.uconduct.killer;

                    Your(_("leash chokes %s to death!"), mon_nam(mtmp));
                    /* hero might not have intended to kill pet, but
                       that's the result of his actions; gain experience,
                       lose pacifism, take alignment and luck hit, make
                       corpse less likely to remain tame after revival */
                    xkilled(mtmp, XKILL_NOMSG);
                    /* life-saving doesn't ordinarily reset this */
                    if (!DEADMONSTER(mtmp))
                        u.uconduct.killer = save_pacifism;
                } else {
                    pline_mon(mtmp, _("%s is choked by the leash!"),
                              Monnam(mtmp));
                    /* tameness eventually drops to 1 here (never 0) */
                    if (mtmp.mtame && rn2(mtmp.mtame))
                        mtmp.mtame--;
                }
            } else {
                if (um_dist(mtmp.mx, mtmp.my, 5)) {
                    pline(_("%s leash snaps loose!"), s_suffix(Monnam(mtmp)));
                    m_unleash(mtmp, FALSE);
                } else {
                    You(_("pull on the leash."));
                    if (mtmp.data.msound != MS_SILENT)
                        switch (rn2(3)) {
                        case 0:
                            growl(mtmp);
                            break;
                        case 1:
                            yelp(mtmp);
                            break;
                        default:
                            whimper(mtmp);
                            break;
                        }
                }
            }
        }
    }
}

/* charisma is supposed to include qualities like leadership and personal
   magnetism rather than just appearance, but it has devolved to this... */
export function beautiful() { /* const char * */
    let res;
    let cha = ACURR(A_CHA);

    /* don't bother complaining about the sexism; NetHack is not real life */
    res = ((cha >= 25) ? _("sublime") /* 25 is the maximum possible */
           : (cha >= 19) ? _("splendorous") /* note: not "splendiferous" */
             : (cha >= 16) ? ((poly_gender() == 1) ? _("beautiful") : _("handsome"))
               : (cha >= 14) ? ((poly_gender() == 1) ? _("winsome") : _("amiable"))
                 : (cha >= 11) ? _("cute")
                   : (cha >= 9) ? _("plain")
                     : (cha >= 6) ? _("homely")
                       : (cha >= 4) ? _("ugly")
                         : _("hideous")); /* 3 is the minimum possible */
    return res;
}

const look_str = init_string(static_array("look_str", char, sizeof_string("look %s.")), _("look %s."), true);

function use_mirror(obj$) { /* int */
    const $frame = stack_frame(); try {
    const obj = stack_var(ptr_to(struct_obj), obj$);
    let mirror, uvisage;
    let mtmp;
    let how_seen;
    let mlet;
    let vis, invis_mirror, useeit, monable;

    if (!getdir(0))
        return ECMD_CANCEL;
    invis_mirror = Invis();
    useeit = (!Blind() && (!invis_mirror || See_invisible()) ? 1 : 0);
    uvisage = beautiful();
    mirror = simpleonames(obj[0]); /* "mirror" or "looking glass" */
    if (obj[0].cursed && !rn2(2)) {
        if (!Blind())
            pline_The(_("%s fogs up and doesn't reflect!"), mirror);
        else
            pline(_("%s"), nothing_seems_to_happen());
        return ECMD_TIME;
    }
    if (!u.dx && !u.dy && !u.dz) {
        if (!useeit) {
            You_cant(_("see your %s %s."), uvisage, body_part(FACE));
        } else {
            if (u.umonnum == PM_FLOATING_EYE) {
                if (Free_action()) {
                    You(_("stiffen momentarily under your gaze."));
                } else {
                    if (Hallucination())
                        pline(_("Yow!  The %s stares back!"), mirror);
                    else
                        pline(_("Yikes!  You've frozen yourself!"));
                    if (!Hallucination() || !rn2(4)) {
                        nomul(-rnd(MAXULEV + 6 - u.ulevel));
                        gm.multi_reason = _("gazing into a mirror");
                    }
                    gn.nomovemsg = 0; /* default, "you can move again" */
                }
            } else if (is_vampire(gy.youmonst.data)
                       || is_vampshifter(gy.youmonst)) {
                You(_("don't have a reflection."));
            } else if (u.umonnum == PM_UMBER_HULK) {
                pline(_("Huh?  That doesn't look like you!"));
                make_confused(HConfusion() + d(3, 4), FALSE);
            } else if (Hallucination()) {
                You(look_str, hcolor(0));
            } else if (Sick()) {
                You(look_str, _("peaked"));
            } else if (u.uhs >= WEAK) {
                You(look_str, _("undernourished"));
            } else if (Upolyd()) {
                You(_("look like %s."), an(pmname(mons[u.umonnum], Ugender())));
            } else {
                You(_("look as %s as ever."), uvisage);
            }
        }
        return ECMD_TIME;
    }
    if (u.uswallow) {
        if (useeit)
            You(_("reflect %s %s."), s_suffix(mon_nam(u.ustuck)),
                mbodypart(u.ustuck, STOMACH));
        return ECMD_TIME;
    }
    if (Underwater()) {
        if (useeit)
            You(_("%s."),
                Hallucination() ? _("give the fish a chance to fix their makeup")
                              : _("reflect the murky water"));
        return ECMD_TIME;
    }
    if (u.dz) {
        if (useeit)
            You(_("reflect the %s."),
                (u.dz > 0) ? surface(u.ux, u.uy) : ceiling(u.ux, u.uy));
        return ECMD_TIME;
    }
    mtmp = bhit(u.dx, u.dy, COLNO, INVIS_BEAM,
                null,
                null, obj);
    if (!mtmp || !haseyes(mtmp.data) || gn.notonhead)
        return ECMD_TIME;

    /* couldsee(mtmp->mx, mtmp->my) is implied by the fact that bhit()
       targeted it, so we can ignore possibility of X-ray vision */
    vis = canseemon(mtmp);
    /* ways to directly see monster (excludes X-ray vision, telepathy,
       extended detection, type-specific warning) */

    how_seen = vis ? howmonseen(mtmp) : 0;
    /* whether monster is able to use its vision-based capabilities */
    monable = +(!mtmp.mcan && (!mtmp.minvis || perceives(mtmp.data)));
    mlet = mtmp.data.mlet;
    if (mtmp.msleeping) {
        if (vis)
            pline(_("%s is too tired to look at your %s."), Monnam(mtmp),
                  mirror);
    } else if (!mtmp.mcansee) {
        if (vis)
            pline(_("%s can't see anything right now."), Monnam(mtmp));
    } else if (invis_mirror && !perceives(mtmp.data)) {
        if (vis)
            pline(_("%s fails to notice your %s."), Monnam(mtmp), mirror);
        /* infravision doesn't produce an image in the mirror */
    } else if ((how_seen & SEENMON) == MONSEEN_INFRAVIS) {
        if (vis) /* (redundant) */
            pline(_("%s in the dark."),
                  monverbself(mtmp, Monnam(mtmp), _("are"),
                              _("too far away to see")));
        /* some monsters do special things */
    } else if (mlet == S_VAMPIRE || mlet == S_GHOST || is_vampshifter(mtmp)) {
        if (vis)
            pline(_("%s doesn't have a reflection."), Monnam(mtmp));
    } else if (monable && mtmp.data == mons[PM_MEDUSA]) {
        if (mon_reflects(mtmp, _("The gaze is reflected away by %s %s!")))
            return ECMD_TIME;
        if (vis)
            pline(_("%s is turned to stone!"), Monnam(mtmp));
        gs.stoned = TRUE;
        killed(mtmp);
    } else if (monable && mtmp.data == mons[PM_FLOATING_EYE]) {
        let tmp = d(mtmp.m_lev, (mtmp.data.mattk[0].damd));
        if (!rn2(4))
            tmp = 120;
        if (vis)
            pline(_("%s is frozen by its reflection."), Monnam(mtmp));
        else
            You_hear(_("%s stop moving."), something());
        paralyze_monst(mtmp, mtmp.mfrozen + tmp);
    } else if (monable && mtmp.data == mons[PM_UMBER_HULK]) {
        if (vis)
            pline(_("%s confuses itself!"), Monnam(mtmp));
        mtmp.mconf = 1;
    } else if (monable && (mlet == S_NYMPH
                           || mtmp.data == mons[PM_AMOROUS_DEMON])) {
        if (vis) {
            let buf = stack_array(char, BUFSZ); /* "She" or "He" */

            pline(_("%s in your %s."), /* "<mon> admires self in your mirror " */
                  monverbself(mtmp, Monnam(mtmp), _("admire"), 0),
                  mirror);
            pline(_("%s takes it!"), upstart(strcpy(buf, mhe(mtmp))));
        } else
            pline(_("It steals your %s!"), mirror);
        setnotworn(obj[0]); /* in case mirror was wielded */
        freeinv(obj[0]);
        mpickobj(mtmp, obj[0]);
        if (!tele_restrict(mtmp))
            rloc(mtmp, RLOC_MSG);
    } else if (!is_unicorn(mtmp.data) && !humanoid(mtmp.data)
               && !is_demon(mtmp.data)
               && (!mtmp.minvis || perceives(mtmp.data)) && rn2(5)) {
        let do_react = TRUE;

        if (mtmp.mfrozen) {
            if (vis)
                You(_("discern no obvious reaction from %s."), mon_nam(mtmp));
            else
                You_feel(
                       _("a bit silly gesturing the mirror in that direction."));
            do_react = FALSE;
        }
        if (do_react) {
            if (vis)
                pline(_("%s is frightened by its reflection."), Monnam(mtmp));
            monflee(mtmp, d(2, 4), FALSE, FALSE);
        }
    } else if (!Blind()) {
        if (mtmp.minvis && !See_invisible())
            ;
        else if ((mtmp.minvis && !perceives(mtmp.data))
                 /* redundant: can't get here if these are true */
                 || !haseyes(mtmp.data) || gn.notonhead || !mtmp.mcansee)
            pline(_("%s doesn't seem to notice %s reflection."), Monnam(mtmp),
                  mhis(mtmp));
        else
            pline(_("%s ignores %s reflection."), Monnam(mtmp), mhis(mtmp));
    }
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}
export const SEENMON = (MONSEEN_NORMAL | MONSEEN_SEEINVIS | MONSEEN_INFRAVIS);

function use_bell(optr) { /* void */
    const $frame = stack_frame(); try {
    let obj = optr[0];
    let mtmp;
    let wakem = FALSE, learno = FALSE,
            ordinary = +(obj.otyp != BELL_OF_OPENING || !obj.spe),
            invoking = (obj.otyp == BELL_OF_OPENING
                        && invocation_pos(u.ux, u.uy)
                        && !On_stairs(u.ux, u.uy) ? 1 : 0);

     "C" ;
    You(_("ring %s."), the(xname(obj)));

    if (Underwater() || (u.uswallow && ordinary)) {
        pline(_("But the sound is muffled."));
    } else if (invoking && ordinary) {
        /* needs to be recharged... */
        pline(_("But it makes no sound."));
        learno = TRUE; /* help player figure out why */
    } else if (ordinary) {
        if (obj.cursed && !rn2(4)
            /* note: once any of them are gone, we stop all of them */
            && !(svm.mvitals[PM_WOOD_NYMPH].mvflags & G_GONE)
            && !(svm.mvitals[PM_WATER_NYMPH].mvflags & G_GONE)
            && !(svm.mvitals[PM_MOUNTAIN_NYMPH].mvflags & G_GONE)
            && (mtmp = makemon(mkclass(S_NYMPH, 0), u.ux, u.uy,
                               NO_MINVENT | MM_NOMSG)) != null) {
            You(_("summon %s!"), a_monnam(mtmp));
            if (!obj_resists(obj, 93, 100)) {
                pline(_("%s shattered!"), Tobjnam(obj, _("have")));
                useup(obj);
                optr[0] = null;
            } else
                switch (rn2(3)) {
                default:
                    break;
                case 1:
                    mon_adjust_speed(mtmp, 2, null);
                    break;
                case 2: /* no explanation; it just happens... */
                    gn.nomovemsg = _("");
                    gm.multi_reason = 0;
                    nomul(-rnd(2));
                    break;
                }
        }
        wakem = TRUE;
    } else {
        /* charged Bell of Opening */
        consume_obj_charge(obj, TRUE);

        if (u.uswallow) {
            if (!obj.cursed)
                openit();
            else
                pline1(nothing_happens());
        } else if (obj.cursed) {
            let mm = stack_struct(struct_nhcoord);

            mm.x = u.ux;
            mm.y = u.uy;
            mkundead(mm, FALSE, NO_MINVENT);
            wakem = TRUE;
        } else if (invoking) {
            pline(_("%s an unsettling shrill sound..."), Tobjnam(obj, _("issue")));
            obj.age = svm.moves;
            learno = TRUE;
            wakem = TRUE;
        } else if (obj.blessed) {
            let res = 0;

            if (uchain) {
                unpunish();
                res = 1;
            } else if (u.utrap && u.utraptype == TT_BURIEDBALL) {
                buried_ball_to_freedom();
                res = 1;
            }
            res += openit();
            switch (res) {
            case 0:
                pline1(nothing_happens());
                break;
            case 1:
                pline(_("%s opens..."), Something());
                learno = TRUE;
                break;
            default:
                pline(_("Things open around you..."));
                learno = TRUE;
                break;
            }
        } else { /* uncursed */
            if (findit() != 0)
                learno = TRUE;
            else
                pline1(nothing_happens());
        }
    } /* charged BofO */

    if (learno) {
        makeknown(BELL_OF_OPENING);
        obj.known = 1;
    }
    if (wakem)
        wake_nearby(TRUE);
    } finally { stack_pop($frame); }
}

function use_candelabrum(obj) { /* void */
    let s = (obj.spe != 1) ? _("candles") : _("candle");

    if (obj.lamplit) {
        You(_("snuff the %s."), s);
        end_burn(obj, TRUE);
        return;
    }
    if (obj.spe <= 0) {
        let otmp;

        pline(_("This %s has no %s."), xname(obj), s);
        /* only output tip if candles are in inventory */
        for (otmp = gi.invent; otmp; otmp = otmp.nobj)
            if (Is_candle(otmp))
                break;
        if (otmp)
            pline(_("To attach candles, apply them instead of the %s."),
                  xname(obj));
        return;
    }
    if (Underwater()) {
        You(_("cannot make fire under water."));
        return;
    }
    if (u.uswallow || obj.cursed) {
        if (!Blind())
            pline_The(_("%s %s for a moment, then %s."), s, vtense(s, _("flicker")),
                      vtense(s, _("die")));
        return;
    }
    if (obj.spe < 7) {
        There(_("%s only %d %s in %s."), vtense(s, _("are")), obj.spe, s,
              the(xname(obj)));
        if (!Blind())
            pline(_("%s lit.  %s dimly."), obj.spe == 1 ? _("It is") : _("They are"),
                  Tobjnam(obj, _("shine")));
    } else {
        pline(_("%s's %s burn%s"), The(xname(obj)), s,
              (Blind() ? _(".") : _(" brightly!")));
    }
    if (!invocation_pos(u.ux, u.uy) || On_stairs(u.ux, u.uy)) {
        pline_The(_("%s %s being rapidly consumed!"), s, vtense(s, _("are")));
        /* this used to be obj->age /= 2, rounding down; an age of
           1 would yield 0, confusing begin_burn() and producing an
           unlightable, unrefillable candelabrum; round up instead */
        obj.age = Math.trunc((obj.age + 1) / 2);

        /* to make absolutely sure the game doesn't become unwinnable as
           a consequence of a broken candelabrum */
        if (obj.age == 0) {
            impossible(_("Candelabrum with candles but no fuel?"));
            obj.age = 1;
        }
    } else {
        if (obj.spe == 7) {
            if (Blind())
                pline(_("%s a strange warmth!"), Tobjnam(obj, _("radiate")));
            else
                pline(_("%s with a strange light!"), Tobjnam(obj, _("glow")));
        }
        obj.known = 1;
    }
    begin_burn(obj, FALSE);
}

function use_candle(optr) { /* void */
    const $frame = stack_frame(); try {
    let obj = optr[0];
    let otmp;
    let s = (obj.quan != 1) ? _("candles") : _("candle");
    let qbuf = stack_array(char, QBUFSZ), qsfx = stack_array(char, QBUFSZ), q;
    let was_lamplit;

    if (u.uswallow) {
        You(no_elbow_room);
        return;
    }

    /* obj is the candle; otmp is the candelabrum */
    otmp = carrying(CANDELABRUM_OF_INVOCATION);
    if (!otmp || otmp.spe == 7) {
        use_lamp(obj);
        return;
    }

    /* first, minimal candelabrum suffix for formatting candles */
    sprintf(qsfx, _(" to\x1b%s?"), thesimpleoname(otmp));
    /* next, format the candles as a prefix for the candelabrum */
    safe_qbuf(qbuf, _("Attach "), qsfx, obj, yname, thesimpleoname, s);
    /* strip temporary candelabrum suffix */
    if ((q = strstri(qbuf, _(" to\x1b"))) != 0)
        strcpy(q, _(" to "));
    /* last, format final "attach candles to candelabrum?" query */
    if (yn_function(safe_qbuf(qbuf, qbuf, _("?"), otmp, yname, thesimpleoname, _("it")), ynchars, ord("n"), TRUE)
        == ord('n')) {
        use_lamp(obj);
        return;
    } else {
        if (otmp.spe + obj.quan > 7) {
            obj = splitobj(obj, 7 - otmp.spe);
            /* avoid a grammatical error if obj->quan gets
               reduced to 1 candle from more than one */
            s = (obj.quan != 1) ? _("candles") : _("candle");
        } else
            optr[0] = null;

        /* The candle's age field doesn't correctly reflect the amount
           of fuel in it while it's lit, because the fuel is measured
           by the timer. So to get accurate age updating, we need to
           end the burn temporarily while attaching the candle. */
        was_lamplit = obj.lamplit;
        if (was_lamplit)
            end_burn(obj, TRUE);

        You(_("attach %lld%s %s to %s."), obj.quan, !otmp.spe ? _("") : _(" more"), s,
            the(xname(otmp)));
        if (!otmp.spe || otmp.age > obj.age)
            otmp.age = obj.age;
        otmp.spe += int(obj.quan);
        if (otmp.lamplit && !was_lamplit)
            pline_The(_("new %s magically %s!"), s, vtense(s, _("ignite")));
        else if (!otmp.lamplit && was_lamplit)
            pline(_("%s out."), (obj.quan > 1) ? _("They go") : _("It goes"));
        if (obj.unpaid) {
            let shkp = shop_keeper(chars[in_rooms(u.ux, u.uy, SHOPBASE)]);

               ;
            verbalize(_("You %s %s, you bought %s!"),
                      otmp.lamplit ? _("burn") : _("use"),
                      (obj.quan > 1) ? _("them") : _("it"),
                      (obj.quan > 1) ? _("them") : _("it"));
        }
        if (obj.quan < 7 && otmp.spe == 7)
            pline(_("%s now has seven%s candles attached."), The(xname(otmp)),
                  otmp.lamplit ? _(" lit") : _(""));
        /* candelabrum's light range might increase */
        if (otmp.lamplit)
            obj_merge_light_sources(otmp, otmp);
        /* candles are no longer a separate light source */
        /* candles are now gone */
        useupall(obj);
        /* candelabrum's weight is changing */
        otmp.owt = unsigned(weight(otmp));
        update_inventory();
    }
    } finally { stack_pop($frame); }
}

/* call in drop, throw, and put in box, etc. */
export function snuff_candle(otmp) { /* boolean */
    const $frame = stack_frame(); try {
    let candle = Is_candle(otmp);

    if ((candle || otmp.otyp == CANDELABRUM_OF_INVOCATION)
        && otmp.lamplit) {
        let buf = stack_array(char, BUFSZ);
        let x = stack_var(coordxy), y = stack_var(coordxy);
        let many = candle ? +(otmp.quan > 1) : +(otmp.spe > 1);

        get_obj_location(otmp, x, y, 0);
        if (otmp.where == OBJ_MINVENT ? cansee(x[0], y[0]) : !Blind())
            pline(_("%s%scandle%s flame%s extinguished."), Shk_Your(buf, otmp),
                  (candle ? _("") : _("candelabrum's ")), (many ? _("s'") : _("'s")),
                  (many ? _("s are") : _(" is")));
        end_burn(otmp, TRUE);
        return TRUE;
    }
    return FALSE;
    } finally { stack_pop($frame); }
}

/* called when lit lamp is hit by water or put into a container or
   you've been swallowed by a monster; obj might be in transit while
   being thrown or dropped so don't assume that its location is valid */
export function snuff_lit(obj) { /* boolean */
    const $frame = stack_frame(); try {
    let x = stack_var(coordxy), y = stack_var(coordxy);

    if (obj.lamplit) {
        if (obj.otyp == OIL_LAMP || obj.otyp == MAGIC_LAMP
            || obj.otyp == BRASS_LANTERN || obj.otyp == POT_OIL) {
            get_obj_location(obj, x, y, 0);
            if (obj.where == OBJ_MINVENT ? cansee(x[0], y[0]) : !Blind())
                pline(_("%s %s out!"), Yname2(obj), otense(obj, _("go")));
            end_burn(obj, TRUE);
            return TRUE;
        }
        if (snuff_candle(obj))
            return TRUE;
    }
    return FALSE;
    } finally { stack_pop($frame); }
}

/* called when lit object is hit by water */
export function splash_lit(obj) { /* boolean */
    const $frame = stack_frame(); try {
    let result, dunk = FALSE;

    /* lantern won't be extinguished by a rust trap or rust monster attack
       but will be if submerged or placed into a container or swallowed by
       a monster (for mobile light source handling, not because it ought
       to stop being lit in all those situations...) */
    if (obj.lamplit && obj.otyp == BRASS_LANTERN) {
        let mtmp;
        let useeit = FALSE, uhearit = FALSE, snuff = TRUE;

        if (obj.where == OBJ_INVENT) {
            useeit = +!Blind();
            uhearit = +!Deaf();
            /* underwater light sources aren't allowed but if hero
               is just entering water, Underwater won't be set yet */
            dunk = (is_pool(u.ux, u.uy)
                    && ((!Levitation() && !Flying() && !Wwalking())
                        || Is_waterlevel(u.uz)) ? 1 : 0);
            snuff = FALSE;
        } else if (obj.where == OBJ_MINVENT
                   /* don't assume that lit lantern has been swallowed;
                      a nymph might have stolen it or picked it up */
                   && (mtmp = obj.v.v_ocarry, humanoid(mtmp.data))) {
            let x = stack_var(coordxy), y = stack_var(coordxy);

            useeit = (get_obj_location(obj, x, y, 0) && cansee(x[0], y[0]) ? 1 : 0);
            uhearit = +(couldsee(x[0], y[0]) && distu(x[0], y[0]) < 5 * 5);
            dunk = (is_pool(mtmp.mx, mtmp.my)
                    && ((!is_flyer(mtmp.data) && !is_floater(mtmp.data))
                        || Is_waterlevel(u.uz)) ? 1 : 0);
            snuff = FALSE;
            if (useeit)
                set_msg_xy(x[0], y[0]);
        }

        if (useeit || uhearit)
            pline(_("%s %s%s%s."), Yname2(obj),
                  uhearit ? _("crackles") : _(""),
                  (uhearit && useeit) ? _(" and ") : _(""),
                  useeit ? _("flickers") : _(""));
        if (!dunk && !snuff)
            return FALSE;
    }

    result = snuff_lit(obj);

    /* this is simpler when we wait until after lantern has been snuffed */
    if (dunk) {
        /* drain some of the battery but don't short it out entirely */
        obj.age -= (obj.age > 200) ? 100 : Math.trunc(obj.age / 2);
    }
    return result;
    } finally { stack_pop($frame); }
}

/* Called when potentially lightable object is affected by fire_damage().
   Return TRUE if object becomes lit and FALSE otherwise --ALI */
export function catch_lit(obj) { /* boolean */
    const $frame = stack_frame(); try {
    let x = stack_var(coordxy), y = stack_var(coordxy);

    if (!obj.lamplit && ignitable(obj) && get_obj_location(obj, x, y, 0)) {
        if (((obj.otyp == MAGIC_LAMP /* spe==0 => no djinni inside */
              /* spe==0 => no candles attached */
              || obj.otyp == CANDELABRUM_OF_INVOCATION) && obj.spe == 0)
            /* age_is_relative && age==0 && still-exists means out of fuel */
            || (age_is_relative(obj) && obj.age == 0)
            /* lantern is classified as ignitable() but not by fire */
            || obj.otyp == BRASS_LANTERN)
            return FALSE;
        if (obj.otyp == CANDELABRUM_OF_INVOCATION && obj.cursed)
            return FALSE;
        if ((obj.otyp == OIL_LAMP || obj.otyp == MAGIC_LAMP)
            /* once lit, cursed lamp is as good as non-cursed one, so failure
               to light is a minor inconvenience to make cursed be worse */
            && obj.cursed && !rn2(2))
            return FALSE;

        if (obj.where == OBJ_INVENT || cansee(x[0], y[0])) {
            if (obj.where == OBJ_FLOOR && cansee(x[0], y[0]))
                set_msg_xy(x[0], y[0]);
            pline(_("%s %s %s"), Yname2(obj),
                  /* "catches light!" or "feels warm." */
                  otense(obj, Blind() ? _("feel") : _("catch")),
                  Blind() ? _("warm.") : _("light!"));
        }
        if (obj.otyp == POT_OIL)
            makeknown(obj.otyp);
        if (carried(obj) && obj.unpaid && costly_spot(u.ux, u.uy)) {
            let shkp = shop_keeper(chars[in_rooms(u.ux, u.uy, SHOPBASE)]);

            /* if it catches while you have it, then it's your tough luck */
            check_unpaid(obj);
               ;
            verbalize(_("That's in addition to the cost of %s %s, of course."),
                      yname(obj),
                      (obj.quan == 1) ? _("itself") : _("themselves"));
            bill_dummy_object(obj);
        }
        begin_burn(obj, FALSE);
        return TRUE;
    }
    return FALSE;
    } finally { stack_pop($frame); }
}

/* light a lamp or candle */
function use_lamp(obj) { /* void */
    const $frame = stack_frame(); try {
    let buf = stack_array(char, BUFSZ);
    let lamp = (obj.otyp == OIL_LAMP
                        || obj.otyp == MAGIC_LAMP) ? _("lamp")
                       : (obj.otyp == BRASS_LANTERN) ? _("lantern")
                         : 0;

    /*
     * When blind, lamps' and candles' on/off state can be distinguished
     * by heat.  For brass lantern assume that there is an on/off switch
     * that can be felt.
     */

    if (obj.lamplit) {
        if (lamp) /* lamp or lantern */
            pline(_("%s%s is now off."), Shk_Your(buf, obj), lamp);
        else
            You(_("snuff out %s."), yname(obj));
        end_burn(obj, TRUE);
        return;
    }
    if (Underwater()) {
        pline(_("%s."),
              !Is_candle(obj) ? _("This is not a diving lamp")
                              : _("Sorry, fire and water don't mix"));
        return;
    }
    /* magic lamps with an spe == 0 (wished for) cannot be lit */
    if ((!Is_candle(obj) && obj.age == 0)
        || (obj.otyp == MAGIC_LAMP && obj.spe == 0)) {
        if (obj.otyp == BRASS_LANTERN) {
            if (!Blind())
                Your(_("lantern is out of power."));
            else
                pline(_("%s"), nothing_seems_to_happen());
        } else {
            pline(_("This %s has no oil."), xname(obj));
        }
        return;
    }
    if (obj.cursed && !rn2(2)) {
        if ((obj.otyp == OIL_LAMP || obj.otyp == MAGIC_LAMP) && !rn2(3)) {
            pline_The(_("lamp spills and covers your %s with oil."),
                      fingers_or_gloves(TRUE));
            make_glib((Glib() & TIMEOUT) + d(2, 10));
        } else if (!Blind()) {
            pline(_("%s for a moment, then %s."), Tobjnam(obj, _("flicker")),
                  otense(obj, _("die")));
        } else {
            pline(_("%s"), nothing_seems_to_happen());
        }
    } else {
        if (lamp) { /* lamp or lantern */
            check_unpaid(obj);
            pline(_("%s%s is now on."), Shk_Your(buf, obj), lamp);
        } else { /* candle(s) */
            pline(_("%s flame%s %s%s"), s_suffix(Yname2(obj)), plur(obj.quan),
                  otense(obj, _("burn")), Blind() ? _(".") : _(" brightly!"));
            if (obj.unpaid && costly_spot(u.ux, u.uy)
                && obj.age == 20 * (objects[obj.otyp].oc_cost)) {
                let ithem = (obj.quan > 1) ? _("them") : _("it");
                let shkp = shop_keeper(chars[in_rooms(u.ux, u.uy, SHOPBASE)]);

                   ;
                verbalize(_("You burn %s, you bought %s!"), ithem, ithem);
                bill_dummy_object(obj);
            }
        }
        begin_burn(obj, FALSE);
    }
    } finally { stack_pop($frame); }
}

function light_cocktail(optr) { /* void */
    const $frame = stack_frame(); try {
    let obj = optr[0]; /* obj is a potion of oil */
    let buf = stack_array(char, BUFSZ);
    let split1off;

    if (u.uswallow) {
        You(no_elbow_room);
        return;
    }

    if (obj.lamplit) {
        You(_("snuff the lit potion."));
        end_burn(obj, TRUE);
        /*
         * Free & add to re-merge potion.  This will average the
         * age of the potions.  Not exactly the best solution,
         * but its easy.  Don't do that unless obj is not worn (uwep,
         * uswapwep, or uquiver) because if wielded and other oil is
         * quivered a "null obj after quiver merge" panic will occur.
         */
        if (!obj.owornmask) {
            freeinv(obj);
            optr[0] = addinv(obj);
        }
        return;
    } else if (Underwater()) {
        There(_("is not enough oxygen to sustain a fire."));
        return;
    }

    split1off = +(obj.quan > 1);
    if (split1off)
        obj = splitobj(obj, 1);

    You(_("light %spotion.%s"), shk_your(buf, obj),
        Blind() ? _("") : _("  It gives off a dim light."));

    if (obj.unpaid && costly_spot(u.ux, u.uy)) {
        let shkp = shop_keeper(chars[in_rooms(u.ux, u.uy,
                                                             SHOPBASE)]);

        /* Normally, we shouldn't both partially and fully charge
         * for an item, but (Yendorian Fuel) Taxes are inevitable...
         */
        check_unpaid(obj);
           ;
        verbalize(_("That's in addition to the cost of the potion, of course."));
        bill_dummy_object(obj);
    }
    makeknown(obj.otyp);

    begin_burn(obj, FALSE); /* after shop billing */
    if (split1off) {
        obj_extract_self(obj); /* free from inv */
        obj.nomerge = 1;
        obj = hold_another_object(obj, _("You drop %s!"), doname(obj),
                                  0);
        if (obj)
            obj.nomerge = 0;
    }
    optr[0] = obj;
    } finally { stack_pop($frame); }
}

/* getobj callback for object to be rubbed - not selecting a secondary object
   to rub on a gray stone or rub jelly on */
function rub_ok(obj) { /* int */
    if (!obj)
        return GETOBJ_EXCLUDE;

    if (obj.otyp == OIL_LAMP || obj.otyp == MAGIC_LAMP
        || obj.otyp == BRASS_LANTERN || is_graystone(obj)
        || obj.otyp == LUMP_OF_ROYAL_JELLY)
        return GETOBJ_SUGGEST;

    return GETOBJ_EXCLUDE;
}

/* the #rub command */
export function dorub() { /* int */
    const $frame = stack_frame(); try {
    let obj = stack_var(ptr_to(struct_obj));

    if (nohands(gy.youmonst.data)) {
        You(_("aren't able to rub anything without hands."));
        return ECMD_OK;
    }
    obj[0] = getobj(_("rub"), rub_ok, GETOBJ_NOFLAGS);
    if (!obj[0])
        return ECMD_CANCEL;
    if (obj[0].oclass == GEM_CLASS || obj[0].oclass == FOOD_CLASS) {
        if (is_graystone(obj[0])) {
            return use_stone(obj[0]);
        } else if (obj[0].otyp == LUMP_OF_ROYAL_JELLY) {
            return use_royal_jelly(obj);
        } else {
            pline(_("Sorry, I don't know how to use that."));
            return ECMD_OK;
        }
    }
    if (obj[0] != uwep) {
        if (wield_tool(obj[0], _("rub"))) {
            cmdq_add_ec(CQ_CANNED, dorub);
            cmdq_add_key(CQ_CANNED, obj[0].invlet);
            return ECMD_TIME;
        }
        return ECMD_OK;
    }

    /* now uwep is obj */
    if (uwep.otyp == MAGIC_LAMP) {
        if (uwep.spe > 0 && !rn2(3)) {
            check_unpaid_usage(uwep, TRUE); /* unusual item use */
            /* bones preparation:  perform the lamp transformation
               before releasing the djinni in case the latter turns out
               to be fatal (a hostile djinni has no chance to attack yet,
               but an indebted one who grants a wish might bestow an
               artifact which blasts the hero with lethal results) */
            uwep.otyp = OIL_LAMP;
            uwep.spe = 0; /* for safety */
            uwep.age = rn1(500, 1000);
            if (uwep.lamplit)
                begin_burn(uwep, TRUE);
            djinni_from_bottle(uwep);
            makeknown(MAGIC_LAMP);
            update_inventory();
        } else if (rn2(2)) {
            You(_("%s smoke."), !Blind() ? _("see a puff of") : _("smell"));
        } else
            pline1(nothing_happens());
    } else if (obj[0].otyp == BRASS_LANTERN) {
        /* message from Adventure */
        pline(_("Rubbing the electric lamp is not particularly rewarding."));
        pline(_("Anyway, nothing exciting happens."));
    } else
        pline1(nothing_happens());
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

/* the #jump command */
export function dojump() { /* int */
    /* Physical jump */
    return jump(0);
}

    const jAny = 0;
    const jHorz = 1;
    const jVert = 2;
    const jDiag = 3;

/* callback routine for walk_path() */
function check_jump(arg, x, y) { /* boolean */
    let traj = ref_to(int, arg)[0];
    let lev = levl()[x][y];

    if (Passes_walls())
        return TRUE;
    if (IS_STWALL(lev.typ))
        return FALSE;
    if (IS_DOOR(lev.typ)) {
        if (closed_door(x, y))
            return FALSE;
        if ((lev.flags & D_ISOPEN) != 0 && traj != jAny
            /* reject diagonal jump into or out-of or through open door */
            && (traj == jDiag
                /* reject horizontal jump through horizontal open door
                   and non-horizontal (ie, vertical) jump through
                   non-horizontal (vertical) open door */
                || +((traj & jHorz) != 0) == +(lev.horizontal != 0)))
            return FALSE;
        /* empty doorways aren't restricted */
    }
    /* let giants jump over boulders (what about Flying?
       and is there really enough head room for giants to jump
       at all, let alone over something tall?) */
    if (sobj_at(BOULDER, x, y) && !throws_rocks(gy.youmonst.data))
        return FALSE;
    return TRUE;
}

function is_valid_jump_pos(x, y, magic, showmsg) { /* boolean */
    const $frame = stack_frame(); try {
    if (!magic && !(HJumping() & ~INTRINSIC) && !EJumping() && distu(x, y) != 5) {
        /* The Knight jumping restriction still applies when riding a
         * horse.  After all, what shape is the knight piece in chess?
         */
        if (showmsg)
            pline(_("Illegal move!"));
        return FALSE;
    } else if (distu(x, y) > (magic ? 6 + magic * 3 : 9)) {
        if (showmsg)
            pline(_("Too far!"));
        return FALSE;
    } else if (!isok(x, y)) {
        if (showmsg)
            You(_("cannot jump there!"));
        return FALSE;
    } else if (!cansee(x, y)) {
        if (showmsg)
            You(_("cannot see where to land!"));
        return FALSE;
    } else {
        let uc = stack_struct(struct_nhcoord), tc = stack_struct(struct_nhcoord);
        let lev = levl()[u.ux][u.uy];
        /* we want to categorize trajectory for use in determining
           passage through doorways: horizontal, vertical, or diagonal;
           since knight's jump and other irregular directions are
           possible, we flatten those out to simplify door checks */
        let diag, traj = stack_var(int);
        let dx = x - u.ux, dy = y - u.uy,
                ax = abs(dx), ay = abs(dy);

        /* diag: any non-orthogonal destination classified as diagonal */
        diag = (magic || Passes_walls() || (!dx && !dy)) ? jAny
               : !dy ? jHorz : !dx ? jVert : jDiag;
        /* traj: flatten out the trajectory => some diagonals re-classified */
        if (ax >= 2 * ay)
            ay = 0;
        else if (ay >= 2 * ax)
            ax = 0;
        traj[0] = (magic || Passes_walls() || (!ax && !ay)) ? jAny
               : !ay ? jHorz : !ax ? jVert : jDiag;
        /* walk_path doesn't process the starting spot;
           this is iffy:  if you're starting on a closed door spot,
           you _can_ jump diagonally from doorway (without needing
           Passes_walls); that's intentional but is it correct? */
        if (diag == jDiag && IS_DOOR(lev.typ)
            && (lev.flags & D_ISOPEN) != 0
            && (traj[0] == jDiag
                || +((traj[0] & jHorz) != 0) == +(lev.horizontal != 0))) {
            if (showmsg)
                You_cant(_("jump diagonally out of a doorway."));
            return FALSE;
        }
        uc.x = u.ux, uc.y = u.uy;
        tc.x = x, tc.y = y; /* target */
        if (!walk_path(uc, tc, check_jump, addr_of(traj))) {
            if (showmsg)
                There(_("is an obstacle preventing that jump."));
            return FALSE;
        }
    }
    return TRUE;
    } finally { stack_pop($frame); }
}

function get_valid_jump_position(x, y) { /* boolean */
    return (isok(x, y)
            && (ACCESSIBLE(levl()[x][y].typ) || Passes_walls())
            && is_valid_jump_pos(x, y, gj.jumping_is_magic, FALSE) ? 1 : 0);
}

function display_jump_positions(on_off) { /* void */
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        tmp_at(DISP_BEAM, cmap_to_glyph(S_goodpos));
        for (dx = -4; dx <= 4; dx++)
            for (dy = -4; dy <= 4; dy++) {
                x = dx + u.ux;
                y = dy + u.uy;
                if (get_valid_jump_position(x, y) && !u_at(x, y))
                    tmp_at(x, y);
            }
    } else {
        /* off */
        tmp_at(DISP_END, 0);
    }
}

export function jump(magic) { /* int */ /* 0=Physical, otherwise skill level */
    const $frame = stack_frame(); try {
    let cc = stack_struct(struct_nhcoord);

    /* attempt "jumping" spell if hero has no innate jumping ability */
    if (!magic && !Jumping() && known_spell(SPE_JUMPING) >= spe_Fresh)
        return spelleffects(SPE_JUMPING, FALSE, FALSE);

    if (!magic && (nolimbs(gy.youmonst.data) || slithy(gy.youmonst.data))) {
        /* normally (nolimbs || slithy) implies !Jumping,
           but that isn't necessarily the case for knights */
        You_cant(_("jump; you have no legs!"));
        return ECMD_OK;
    } else if (!magic && !Jumping()) {
        You_cant(_("jump very far."));
        return ECMD_OK;

    /* if steed is immobile, can't do physical jump but can do spell one */
    } else if (!magic && u.usteed && stucksteed(FALSE)) {
        /* stucksteed gave "<steed> won't move" message */
        return ECMD_OK;
    } else if (u.uswallow) {
        if (magic) {
            You(_("bounce around a little."));
            return ECMD_TIME;
        }
        pline(_("You've got to be kidding!"));
        return ECMD_OK;
    } else if (u.uinwater) {
        if (magic) {
            You(_("swish around a little."));
            return ECMD_TIME;
        }
        pline(_("This calls for swimming, not jumping!"));
        return ECMD_OK;
    } else if (u.ustuck) {
        if (u.ustuck.mtame && !Conflict() && !u.ustuck.mconf) {
            let mtmp = u.ustuck;

            set_ustuck(null);
            You(_("pull free from %s."), mon_nam(mtmp));
            return ECMD_TIME;
        }
        if (magic) {
            You(_("writhe a little in the grasp of %s!"), mon_nam(u.ustuck));
            return ECMD_TIME;
        }
        You(_("cannot escape from %s!"), mon_nam(u.ustuck));
        return ECMD_OK;
    } else if (Levitation() || Is_airlevel(u.uz) || Is_waterlevel(u.uz)) {
        if (magic) {
            You(_("flail around a little."));
            return ECMD_TIME;
        }
        You(_("don't have enough traction to jump."));
        return ECMD_OK;
    } else if (!magic && near_capacity() > UNENCUMBERED) {
        You(_("are carrying too much to jump!"));
        return ECMD_OK;
    } else if (!magic && (u.uhunger <= 100 || ACURR(A_STR) < 6)) {
        You(_("lack the strength to jump!"));
        return ECMD_OK;
    } else if (!magic && Wounded_legs()) {
        legs_in_no_shape(_("jumping"), +(u.usteed != null));
        return ECMD_OK;
    } else if (u.usteed && u.utrap) {
        pline(_("%s is stuck in a trap."), Monnam(u.usteed));
        return ECMD_OK;
    }

    pline(_("Where do you want to jump?"));
    cc.x = u.ux;
    cc.y = u.uy;
    gj.jumping_is_magic = magic;
    getpos_sethilite(display_jump_positions, get_valid_jump_position);
    if (getpos(cc, TRUE, _("the desired position")) < 0)
        return ECMD_CANCEL; /* user pressed ESC */
    if (!is_valid_jump_pos(cc.x, cc.y, magic, TRUE)) {
        return ECMD_FAIL;
    } else if (u.usteed && u_at(cc.x, cc.y)) {
        pline(_("%s isn't capable of jumping in place."), YMonnam(u.usteed));
        return ECMD_FAIL;
    } else {
        let uc = stack_struct(struct_nhcoord);
        let side;
        let range = stack_var(int), temp;
        let wastrapped = FALSE;

        if (u.utrap) {
            wastrapped = TRUE;
            switch (u.utraptype) {
            case TT_BEARTRAP:
                side = rn2(3) ? LEFT_SIDE : RIGHT_SIDE;
                You(_("rip yourself free of the bear trap!  Ouch!"));
                losehp(((Half_physical_damage()) ? (Math.trunc((((rnd(10)) + 1) / 2))) : (rnd(10))), _("jumping out of a bear trap"),
                       KILLED_BY);
                set_wounded_legs(side, rn1(1000, 500));
                break;
            case TT_PIT:
                You(_("leap from the pit!"));
                break;
            case TT_WEB:
                You(_("tear the web apart as you pull yourself free!"));
                deltrap(t_at(u.ux, u.uy));
                break;
            case TT_LAVA:
                You(_("pull yourself above the %s!"), hliquid(_("lava")));
                cc.x = u.ux, cc.y = u.uy; /* take u_at() 'if' below */
                break;
            case TT_BURIEDBALL:
            case TT_INFLOOR:
                You(_("strain your %s, but you're still %s."),
                    makeplural(body_part(LEG)),
                    (u.utraptype == TT_INFLOOR)
                        ? _("stuck in the floor")
                        : _("attached to the buried ball"));
                set_wounded_legs(LEFT_SIDE, rn1(10, 11));
                set_wounded_legs(RIGHT_SIDE, rn1(10, 11));
                return ECMD_TIME;
            default:
                impossible(_("Jumping out of strange trap (%d)?"), u.utraptype);
                break;
            }
            /* if we reach here, hero is no longer trapped */
            reset_utrap(TRUE);
        }
        /* jumping on hero's same spot doesn't use walk_path() and isn't
           allowed when riding (handled above) */
        if (u_at(cc.x, cc.y)) {
            let t;

            /* escaping from a trap takes precedence over jumping in place */
            if (wastrapped) {
                morehungry(rnd(10));
                return ECMD_TIME;
            }
            /* jumping in place on a trap will trigger it */
            if ((t = t_at(cc.x, cc.y)) != null) {
                You(_("jump up and %s back down."), !Flying() ? _("come") : _("fly"));
                dotrap(t, FORCETRAP | TOOKPLUNGE);
                return ECMD_TIME;
            }
            /* jumping in place takes no time and doesn't exercise anything */
            You(_("%s."), Hallucination() ? _("hop up and down a bit")
                                     : _("decide not to jump after all"));
            return ECMD_OK;
        }

        /*
         * Check the path from uc to cc, calling hurtle_step at each
         * location.  The final position actually reached will be
         * in cc.
         */
        uc.x = u.ux;
        uc.y = u.uy;
        /* calculate max(abs(dx), abs(dy)) as the range */
        range[0] = cc.x - uc.x;
        if (range[0] < 0)
            range[0] = -range[0];
        temp = cc.y - uc.y;
        if (temp < 0)
            temp = -temp;
        if (range[0] < temp)
            range[0] = temp;
        walk_path(uc, cc, hurtle_jump, addr_of(range));
        /* hurtle_jump -> hurtle_step results in <u.ux,u.uy> == <cc.x,cc.y>
         * and usually moves the ball if punished, but does not handle all
         * the effects of landing on the final position.
         */
        teleds(cc.x, cc.y, TELEDS_NO_FLAGS);
        nomul(-1);
        gm.multi_reason = _("jumping around");
        gn.nomovemsg = _("");
        morehungry(rnd(25));
        return ECMD_TIME;
    }
    } finally { stack_pop($frame); }
}

export function tinnable(corpse) { /* boolean */
    if (corpse.oeaten)
        return 0;
    if (!mons[corpse.corpsenm].cnutrit)
        return 0;
    return 1;
}

function use_tinning_kit(obj) { /* void */
    const $frame = stack_frame(); try {
    let corpse, can;
    let mptr;

    /* This takes only 1 move.  If this is to be changed to take many
     * moves, we've got to deal with decaying corpses...
     */
    if (obj.spe <= 0) {
        You(_("seem to be out of tins."));
        return;
    }
    if (!(corpse = floorfood(_("tin"), 2)))
        return;
    if (corpse.oeaten) {
        You(_("cannot tin %s which is partly eaten."), something());
        return;
    }
    mptr = mons[corpse.corpsenm];
    if (touch_petrifies(mptr) && !Stone_resistance() && !uarmg) {
        let kbuf = stack_array(char, BUFSZ);
        let corpse_name = an(cxname(corpse));

        if (poly_when_stoned(gy.youmonst.data)) {
            You(_("tin %s without wearing gloves."), corpse_name);
            chars[kbuf + 0] = ord('\0');
        } else {
            pline(_("Tinning %s without wearing gloves is a fatal mistake..."),
                  corpse_name);
            sprintf(kbuf, _("trying to tin %s without gloves"), corpse_name);
        }
        instapetrify(kbuf);
    }
    if (is_rider(mptr)) {
        if (revive_corpse(corpse))
            verbalize(_("Yes...  But War does not preserve its enemies..."));
        else
            pline_The(_("corpse evades your grasp."));
        return;
    }
    if (mptr.cnutrit == 0) {
        pline(_("That's too insubstantial to tin."));
        return;
    }
    consume_obj_charge(obj, TRUE);

    if ((can = mksobj(TIN, FALSE, FALSE)) != null) {
        let you_buy_it = init_string(static_array("use_tinning_kit.you_buy_it", char, sizeof_string("You tin it, you bought it!")), _("You tin it, you bought it!"), true);

        can.corpsenm = corpse.corpsenm;
        can.cursed = obj.cursed;
        can.blessed = obj.blessed;
        can.owt = unsigned(weight(can));
        can.known = 1;
        /* Mark tinned tins. No spinach allowed... */
        set_tin_variety(can, HOMEMADE_TIN);
        if (carried(corpse)) {
            if (corpse.unpaid) {
                let shkp = shop_keeper(chars[in_rooms(
                                                       u.ux, u.uy, SHOPBASE)]);

                   ;
                verbalize(you_buy_it);
            }
            useup(corpse);
        } else {
            if (costly_spot(corpse.ox, corpse.oy) && !corpse.no_charge) {
                let shkp = shop_keeper(chars[in_rooms(corpse.ox, corpse.oy, SHOPBASE)]);

                   ;
                verbalize(you_buy_it);
            }
            useupf(corpse, 1);
        }
        hold_another_object(can, _("You make, but cannot pick up, %s."),
                                   doname(can), 0);
    } else
        impossible(_("Tinning failed."));
    } finally { stack_pop($frame); }
}

export function use_unicorn_horn(optr) { /* void */
    const $frame = stack_frame(); try {
    let idx, val, val_limit, trouble_count, unfixable_trbl, did_prop;
    let trouble_list = stack_array(int, PROP_COUNT);
    let obj = (optr ? optr[0] : null);

    if (obj && obj.cursed) {
        let lcount = rn1(90, 10);

        switch (Math.trunc(rn2(13) / 2)) { /* case 6 is half as likely as the others */
        case 0:
            make_sick((Sick() & TIMEOUT) ? Math.trunc((Sick() & TIMEOUT) / 3) + 1
                                       : (rn2(ACURR(A_CON)) + (20)),
                      xname(obj), TRUE, SICK_NONVOMITABLE);
            break;
        case 1:
            make_blinded(BlindedTimeout() + lcount, TRUE);
            break;
        case 2:
            if (!Confusion())
                You(_("suddenly feel %s."),
                    Hallucination() ? _("trippy") : _("confused"));
            make_confused((HConfusion() & TIMEOUT) + lcount, TRUE);
            break;
        case 3:
            make_stunned((HStun() & TIMEOUT) + lcount, TRUE);
            break;
        case 4:
            if (Vomiting())
                vomit();
            else
                make_vomiting(14, FALSE);
            break;
        case 5:
            make_hallucinated((HHallucination() & TIMEOUT) + lcount,
                                     TRUE, 0);
            break;
        case 6:
            if (Deaf()) /* make_deaf() won't give feedback when already deaf */
                pline(_("%s"), nothing_seems_to_happen());
            make_deaf((HDeaf() & TIMEOUT) + lcount, TRUE);
            break;
        }
        return;
    }

    trouble_count = unfixable_trbl = did_prop = 0;

    /* collect property troubles */
    if (TimedTrouble(Sick()))
        trouble_list[trouble_count++] = (SICK);
    if (TimedTrouble(HBlinded()) > u.ucreamed
        && !(u.uswallow
             && attacktype_fordmg(u.ustuck.data, AT_ENGL, AD_BLND)))
        trouble_list[trouble_count++] = (BLINDED);
    if (TimedTrouble(HHallucination()))
        trouble_list[trouble_count++] = (HALLUC);
    if (TimedTrouble(Vomiting()))
        trouble_list[trouble_count++] = (VOMITING);
    if (TimedTrouble(HConfusion()))
        trouble_list[trouble_count++] = (CONFUSION);
    if (TimedTrouble(HStun()))
        trouble_list[trouble_count++] = (STUNNED);
    if (TimedTrouble(HDeaf()))
        trouble_list[trouble_count++] = (DEAF);

    if (trouble_count == 0) {
        pline1(nothing_happens());
        return;
    } else if (trouble_count > 1)
        shuffle_int_array(trouble_list, trouble_count);

    /*
     *  Chances for number of troubles to be fixed
     *               0      1      2      3      4      5      6      7
     *   blessed:  22.7%  22.7%  19.5%  15.4%  10.7%   5.7%   2.6%   0.8%
     *  uncursed:  35.4%  35.4%  22.9%   6.3%    0      0      0      0
     */
    val_limit = rn2(d(2, (obj && obj.blessed) ? 4 : 2));
    if (val_limit > trouble_count)
        val_limit = trouble_count;

    /* fix [some of] the troubles */
    for (val = 0; val < val_limit; val++) {
        idx = trouble_list[val];

        switch (idx) {
        case SICK:
            make_sick(0, 0, TRUE, SICK_ALL);
            did_prop++;
            break;
        case BLINDED:
            make_blinded(u.ucreamed, TRUE);
            did_prop++;
            break;
        case HALLUC:
            make_hallucinated(0, TRUE, 0);
            did_prop++;
            break;
        case VOMITING:
            make_vomiting(0, TRUE);
            did_prop++;
            break;
        case CONFUSION:
            make_confused(0, TRUE);
            did_prop++;
            break;
        case STUNNED:
            make_stunned(0, TRUE);
            did_prop++;
            break;
        case DEAF:
            make_deaf(0, TRUE);
            did_prop++;
            break;
        default:
            impossible(_("use_unicorn_horn: bad trouble? (%d)"), idx);
            break;
        }
    }

    if (did_prop)
        disp.botl = TRUE;
    else
        pline(_("%s"), nothing_seems_to_happen());
    } finally { stack_pop($frame); }
}
export const PROP_COUNT = 7;
export function TimedTrouble(P) { return ((P && !(P & ~TIMEOUT)) ? (P & TIMEOUT) : 0); }

/*
 * Timer callback routine: turn figurine into monster
 */
export function fig_transform(arg, timeout) { /* void */
    const $frame = stack_frame(); try {
    let figurine = arg.a_obj;
    let mtmp;
    let cc = stack_struct(struct_nhcoord);
    let cansee_spot, silent, okay_spot;
    let redraw = FALSE;
    let suppress_see = FALSE;
    let monnambuf = stack_array(char, BUFSZ), carriedby = stack_array(char, BUFSZ);

    if (!figurine) {
        impossible(_("null figurine in fig_transform()"));
        return;
    }
    silent = +(timeout != svm.moves); /* happened while away */
    okay_spot = get_obj_location(figurine, ref_of(cc, "x"), ref_of(cc, "y"), 0);
    if (figurine.where == OBJ_INVENT || figurine.where == OBJ_MINVENT)
        okay_spot = enexto(cc, cc.x, cc.y, mons[figurine.corpsenm]);
    if (!okay_spot || !figurine_location_checks(figurine, cc, TRUE)) {
        /* reset the timer to try again later */
        start_timer(rnd(5000), TIMER_OBJECT, FIG_TRANSFORM,
                           obj_to_any(figurine));
        return;
    }

    cansee_spot = cansee(cc.x, cc.y);
    mtmp = make_familiar(figurine, cc.x, cc.y, TRUE);
    if (mtmp) {
        let and_vanish = stack_array(char, BUFSZ);
        let mshelter = svl.level.objects[mtmp.mx][mtmp.my];

        /* [m_monnam() yields accurate mon type, overriding hallucination] */
        sprintf(monnambuf, _("%s"), an(m_monnam(mtmp)));
        chars[and_vanish + 0] = ord('\0');
        if ((mtmp.minvis && !See_invisible())
            || (mtmp.data.mlet == S_MIMIC
                && M_AP_TYPE(mtmp) != M_AP_NOTHING))
            suppress_see = TRUE;

        if (mtmp.mundetected) {
            if (hides_under(mtmp.data) && mshelter) {
                sprintf(and_vanish, _(" and %s under %s"), locomotion(mtmp.data, _("crawl")), doname(mshelter))
;
            } else if (mtmp.data.mlet == S_MIMIC
                       || mtmp.data.mlet == S_EEL) {
                suppress_see = TRUE;
            } else
                strcpy(and_vanish, _(" and vanish"));
        }

        switch (figurine.where) {
        case OBJ_INVENT:
            if (Blind() || suppress_see)
                You_feel(_("%s %s from your pack!"), something(),
                         locomotion(mtmp.data, _("drop")));
            else
                You_see(_("%s %s out of your pack%s!"), monnambuf,
                        locomotion(mtmp.data, _("drop")), and_vanish);
            break;

        case OBJ_FLOOR:
            if (cansee_spot && !silent) {
                set_msg_xy(cc.x, cc.y);
                if (suppress_see)
                    pline(_("%s suddenly vanishes!"), an(xname(figurine)));
                else
                    You_see(_("a figurine transform into %s%s!"), monnambuf,
                            and_vanish);
                redraw = TRUE; /* update figurine's map location */
            }
            break;

        case OBJ_MINVENT:
            if (cansee_spot && !silent && !suppress_see) {
                let mon;

                mon = figurine.v.v_ocarry;
                /* figurine carrying monster might be invisible */
                if (canseemon(figurine.v.v_ocarry)
                    && (!mon.wormno || cansee(mon.mx, mon.my)))
                    sprintf(carriedby, _("%s pack"), s_suffix(a_monnam(mon)));
                else if (is_pool(mon.mx, mon.my))
                    strcpy(carriedby, _("empty water"));
                else
                    strcpy(carriedby, _("thin air"));
                You_see(_("%s %s out of %s%s!"), monnambuf,
                        locomotion(mtmp.data, _("drop")), carriedby,
                        and_vanish);
            }
            break;

        default:
            impossible(_("figurine came to life where? (%d)"),
                       figurine.where);
            break;
        }
    }
    /* free figurine now */
    if (carried(figurine)) {
        useup(figurine);
    } else {
        obj_extract_self(figurine);
        obfree(figurine, null);
    }
    if (redraw)
        newsym(cc.x, cc.y);
    } finally { stack_pop($frame); }
}

function figurine_location_checks(obj, cc, quietly) { /* boolean */
    let x, y;

    if (carried(obj) && u.uswallow) {
        if (!quietly)
            You(_("don't have enough room in here."));
        return FALSE;
    }
    x = cc ? cc.x : u.ux;
    y = cc ? cc.y : u.uy;
    if (!isok(x, y)) {
        if (!quietly)
            You(_("cannot put the figurine there."));
        return FALSE;
    }
    if (IS_OBSTRUCTED(levl()[x][y].typ)
        && !(passes_walls(mons[obj.corpsenm]) && may_passwall(x, y))) {
        if (!quietly)
            You(_("cannot place a figurine in %s!"),
                IS_TREE(levl()[x][y].typ) ? _("a tree") : _("solid rock"));
        return FALSE;
    }
    if (sobj_at(BOULDER, x, y) && !passes_walls(mons[obj.corpsenm])
        && !throws_rocks(mons[obj.corpsenm])) {
        if (!quietly)
            You(_("cannot fit the figurine on the boulder."));
        return FALSE;
    }
    return TRUE;
}

function use_figurine(optr) { /* int */
    const $frame = stack_frame(); try {
    let obj = optr[0];
    let x, y;
    let cc = stack_struct(struct_nhcoord);

    if (u.uswallow) {
        /* can't activate a figurine while swallowed */
        if (!figurine_location_checks(obj, null, FALSE))
            return ECMD_OK;
    }
    if (!getdir(0)) {
        svc.context.move = gm.multi = 0;
        return ECMD_CANCEL;
    }
    x = u.ux + u.dx;
    y = u.uy + u.dy;
    cc.x = x;
    cc.y = y;
    /* Passing FALSE arg here will result in messages displayed */
    if (!figurine_location_checks(obj, cc, FALSE))
        return ECMD_TIME;
    You(_("%s and it %stransforms."),
        (u.dx || u.dy) ? _("set the figurine beside you")
                       : (Is_airlevel(u.uz) || Is_waterlevel(u.uz)
                          || is_pool(cc.x, cc.y))
                             ? _("release the figurine")
                             : (u.dz < 0 ? _("toss the figurine into the air")
                                         : _("set the figurine on the ground")),
        Blind() ? _("supposedly ") : _(""));
    make_familiar(obj, cc.x, cc.y, FALSE);
    stop_timer(FIG_TRANSFORM, obj_to_any(obj));
    useup(obj);
    if (Blind())
        map_invisible(cc.x, cc.y);
    optr[0] = null;
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

/* getobj callback for object to apply grease to */
function grease_ok(obj) { /* int */
    if (!obj)
        return GETOBJ_SUGGEST;

    /* note: if changing the list of ungreasable objects, also change
       special_throne_effect in sit.c */
    if (obj.oclass == COIN_CLASS)
        return GETOBJ_EXCLUDE;

    if (inaccessible_equipment(obj, 0, FALSE))
        return GETOBJ_EXCLUDE_INACCESS;

    /* Possible extension: don't suggest greasing objects which are already
     * greased. */
    return GETOBJ_SUGGEST;
}

function use_grease(obj) { /* int */
    let otmp;

    if (Glib()) {
        pline(_("%s from your %s."), Tobjnam(obj, _("slip")),
              fingers_or_gloves(FALSE));
        dropx(obj);
        return ECMD_TIME;
    }

    if (obj.spe > 0) {
        let oldglib;

        if ((obj.cursed || Fumbling()) && !rn2(2)) {
            consume_obj_charge(obj, TRUE);

            pline(_("%s from your %s."), Tobjnam(obj, _("slip")),
                  fingers_or_gloves(FALSE));
            dropx(obj);
            return ECMD_TIME;
        }
        otmp = getobj(_("grease"), grease_ok, GETOBJ_PROMPT);
        if (!otmp)
            return ECMD_CANCEL;
        if (inaccessible_equipment(otmp, _("grease"), FALSE))
            return ECMD_OK;
        consume_obj_charge(obj, TRUE);

        oldglib = (Glib() & TIMEOUT);
        if (otmp != hands_obj) {
            You(_("cover %s with a thick layer of grease."), yname(otmp));
            otmp.greased = 1;
            if (obj.cursed && !nohands(gy.youmonst.data)) {
                make_glib(oldglib + rn1(6, 10)); /* + 10..15 */
                pline(_("Some of the grease gets all over your %s."),
                      fingers_or_gloves(TRUE));
            }
        } else {
            make_glib(oldglib + rn1(11, 5)); /* + 5..15 */
            You(_("coat your %s with grease."), fingers_or_gloves(TRUE));
        }
    } else {
        if (obj.known)
            pline(_("%s empty."), Tobjnam(obj, _("are")));
        else
            pline(_("%s to be empty."), Tobjnam(obj, _("seem")));
    }
    update_inventory();
    return ECMD_TIME;
}

/* getobj callback for object to rub on a known touchstone */
function touchstone_ok(obj) { /* int */
    if (!obj)
        return GETOBJ_EXCLUDE;

    /* Gold being suggested as a rub target is questionable - it fits the
     * real-world historic use of touchstones, but doesn't do anything
     * significant in the game. */
    if (obj.oclass == COIN_CLASS)
        return GETOBJ_SUGGEST;

    /* don't suggest identified gems */
    if (obj.oclass == GEM_CLASS
        && !(obj.dknown && objects[obj.otyp].oc_name_known))
        return GETOBJ_SUGGEST;

    return GETOBJ_DOWNPLAY;
}

/* touchstones - by Ken Arnold */
function use_stone(tstone) { /* int */
    const $frame = stack_frame(); try {
    let scritch = init_string(static_array("use_stone.scritch", char, sizeof_string("\"scritch, scritch\"")), _("\"scritch, scritch\""), true);
    let obj;
    let do_scratch;
    let streak_color;
    let stonebuf = stack_array(char, QBUFSZ);
    let oclass;
    let known;

    /* in case it was acquired while blinded */
    if (!Blind())
        observe_object(tstone);
    known = (tstone.otyp == TOUCHSTONE && tstone.dknown
              && objects[TOUCHSTONE].oc_name_known ? 1 : 0);
    sprintf(stonebuf, _("rub on the stone%s"), plur(tstone.quan));
    /* when the touchstone is fully known, don't bother listing extra
       junk as likely candidates for rubbing */
    if ((obj = getobj(stonebuf, known ? touchstone_ok : any_obj_ok,
                      GETOBJ_PROMPT)) == null)
        return ECMD_CANCEL;

    if (obj == tstone && obj.quan == 1) {
        You_cant(_("rub %s on itself."), the(xname(obj)));
        return ECMD_OK;
    }

    if (tstone.otyp == TOUCHSTONE && tstone.cursed
        && obj.oclass == GEM_CLASS && !is_graystone(obj)
        && !obj_resists(obj, 80, 100)) {
        if (Blind())
            You_feel(_("something shatter."));
        else if (Hallucination())
            pline(_("Oh, wow, look at the pretty shards."));
        else
            pline(_("A sharp crack shatters %s%s."),
                  (obj.quan > 1) ? _("one of ") : _(""), the(xname(obj)));
        useup(obj);
        return ECMD_TIME;
    }

    if (Blind()) {
        pline(scritch);
        return ECMD_TIME;
    } else if (Hallucination()) {
        pline(_("Oh wow, man: Fractals!"));
        return ECMD_TIME;
    }

    do_scratch = FALSE;
    streak_color = 0;

    oclass = obj.oclass;
    /* prevent non-gemstone rings from being treated like gems */
    if (oclass == RING_CLASS
        && objects[obj.otyp].oc_material != GEMSTONE
        && objects[obj.otyp].oc_material != MINERAL)
        oclass = RANDOM_CLASS; /* something that's neither gem nor ring */

    switch (oclass) {
    case GEM_CLASS: /* these have class-specific handling below */
    case RING_CLASS:
        if (tstone.otyp != TOUCHSTONE) {
            do_scratch = TRUE;
        } else if (obj.oclass == GEM_CLASS
                   && (tstone.blessed
                       || (!tstone.cursed && (Role_if(PM_ARCHEOLOGIST)
                                               || Race_if(PM_GNOME))))) {
            makeknown(TOUCHSTONE);
            makeknown(obj.otyp);
            prinv(0, obj, 0);
            return ECMD_TIME;
        } else {
            /* either a ring or the touchstone was not effective */
            if (objects[obj.otyp].oc_material == GLASS) {
                do_scratch = TRUE;
                break;
            }
        }
        streak_color = c_obj_colors[objects[obj.otyp].oc_color];
        break; /* gem or ring */

    default:
        switch (objects[obj.otyp].oc_material) {
        case CLOTH:
            pline(_("%s a little more polished now."), Tobjnam(tstone, _("look")));
            return ECMD_TIME;
        case LIQUID:
            if (!obj.known) /* note: not "whetstone" */
                You(_("must think this is a wetstone, do you?"));
            else
                pline(_("%s a little wetter now."), Tobjnam(tstone, _("are")));
            return ECMD_TIME;
        case WAX:
            streak_color = _("waxy");
            break; /* okay even if not touchstone */
        case WOOD:
            streak_color = _("wooden");
            break; /* okay even if not touchstone */
        case GOLD:
            do_scratch = TRUE; /* scratching and streaks */
            streak_color = _("golden");
            break;
        case SILVER:
            do_scratch = TRUE; /* scratching and streaks */
            streak_color = _("silvery");
            break;
        default:
            /* Objects passing the is_flimsy() test will not
               scratch a stone.  They will leave streaks on
               non-touchstones and touchstones alike. */
            if (is_flimsy(obj))
                streak_color = c_obj_colors[objects[obj.otyp].oc_color];
            else
                do_scratch = +(tstone.otyp != TOUCHSTONE);
            break;
        }
        break; /* default oclass */
    }

    sprintf(stonebuf, _("stone%s"), plur(tstone.quan));
    if (do_scratch)
        You(_("make %s%sscratch marks on the %s."),
            streak_color ? streak_color : _(""),
            streak_color ? _(" ") : _(""), stonebuf);
    else if (streak_color)
        You_see(_("%s streaks on the %s."), streak_color, stonebuf);
    else
        pline(scritch);
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

export function reset_trapset() { /* void */
    gt.trapinfo.tobj = null;
    gt.trapinfo.force_bungle = 0;
}

/* Place a landmine/bear trap.  Helge Hafting */
function use_trap(otmp) { /* void */
    const $frame = stack_frame(); try {
    let ttyp, tmp;
    let what = 0;
    let buf = stack_array(char, BUFSZ);
    let levtyp = levl()[u.ux][u.uy].typ;
    let occutext = _("setting the trap");

    if (nohands(gy.youmonst.data))
        what = _("without hands");
    else if (Stunned())
        what = _("while stunned");
    else if (u.uswallow)
        what = digests(u.ustuck.data) ? _("while swallowed") : _("while engulfed");
    else if (Underwater())
        what = _("underwater");
    else if (Levitation())
        what = _("while levitating");
    else if (is_pool(u.ux, u.uy))
        what = _("in water");
    else if (is_lava(u.ux, u.uy))
        what = _("in lava");
    else if (On_stairs(u.ux, u.uy)) {
        let stway = stairway_at(u.ux, u.uy);
        what = stway.isladder ? _("on the ladder") : _("on the stairs");
    } else if (IS_FURNITURE(levtyp) || IS_OBSTRUCTED(levtyp)
             || closed_door(u.ux, u.uy) || t_at(u.ux, u.uy))
        what = _("here");
    else if (Is_airlevel(u.uz) || Is_waterlevel(u.uz))
        what = (levtyp == AIR)
                   ? _("in midair")
                   : (levtyp == CLOUD)
                         ? _("in a cloud")
                         : _("in this place"); /* Air/Water Plane catch-all */
    if (what) {
        You_cant(_("set a trap %s!"), what);
        reset_trapset();
        return;
    }
    ttyp = (otmp.otyp == LAND_MINE) ? LANDMINE : BEAR_TRAP;
    if (otmp == gt.trapinfo.tobj && u_at(gt.trapinfo.tx, gt.trapinfo.ty)) {
        You(_("resume setting %s%s."), shk_your(buf, otmp),
            trapname(ttyp, FALSE));
        set_occupation(set_trap, occutext, 0);
        return;
    }
    gt.trapinfo.tobj = otmp;
    gt.trapinfo.tx = u.ux, gt.trapinfo.ty = u.uy;
    tmp = ACURR(A_DEX);
    gt.trapinfo.time_needed =
        (tmp > 17) ? 2 : (tmp > 12) ? 3 : (tmp > 7) ? 4 : 5;
    if (Blind())
        gt.trapinfo.time_needed *= 2;
    tmp = ACURR(A_STR);
    if (ttyp == BEAR_TRAP && tmp < 18)
        gt.trapinfo.time_needed += (tmp > 12) ? 1 : (tmp > 7) ? 2 : 4;
    /*[fumbling and/or confusion and/or cursed object check(s)
       should be incorporated here instead of in set_trap]*/
    if (u.usteed && P_SKILL(P_RIDING) < P_BASIC) {
        let chance;

        if (Fumbling() || otmp.cursed)
            chance = +(rnl(10) > 3);
        else
            chance = +(rnl(10) > 5);
        You(_("aren't very skilled at reaching from %s."), mon_nam(u.usteed));
        sprintf(buf, _("Continue your attempt to set %s?"), the(trapname(ttyp, FALSE)))
;
        if (y_n(buf) == ord('y')) {
            if (chance) {
                switch (ttyp) {
                case LANDMINE: /* set it off */
                    gt.trapinfo.time_needed = 0;
                    gt.trapinfo.force_bungle = TRUE;
                    break;
                case BEAR_TRAP: /* drop it without arming it */
                    reset_trapset();
                    You(_("drop %s!"), the(trapname(ttyp, FALSE)));
                    dropx(otmp);
                    return;
                }
            }
        } else {
            reset_trapset();
            return;
        }
    }
    You(_("begin setting %s%s."), shk_your(buf, otmp), trapname(ttyp, FALSE));
    use_unpaid_trapobj(otmp, u.ux, u.uy);
    set_occupation(set_trap, occutext, 0);
    return;
    } finally { stack_pop($frame); }
}

/* occupation routine called each turn while arming a beartrap or landmine */
function set_trap() { /* int */
    let otmp = gt.trapinfo.tobj;
    let ttmp;
    let ttyp;

    if (!otmp || !carried(otmp) || !u_at(gt.trapinfo.tx, gt.trapinfo.ty)) {
        /* trap object might have been stolen or hero teleported */
        reset_trapset();
        return 0;
    }

    if (--gt.trapinfo.time_needed > 0)
        return 1; /* still busy */

    ttyp = (otmp.otyp == LAND_MINE) ? LANDMINE : BEAR_TRAP;
    ttmp = maketrap(u.ux, u.uy, ttyp);
    if (ttmp) {
        ttmp.madeby_u = 1;
        feeltrap(ttmp);
        if (chars[in_rooms(u.ux, u.uy, SHOPBASE)]) {
            add_damage(u.ux, u.uy, 0); /* schedule removal */
        }
        if (!gt.trapinfo.force_bungle)
            You(_("finish arming %s."), the(trapname(ttyp, FALSE)));
        if (((otmp.cursed || Fumbling()) && (rnl(10) > 5))
            || gt.trapinfo.force_bungle)
            dotrap(ttmp,
                   (gt.trapinfo.force_bungle ? FORCEBUNGLE : 0));
    } else {
        /* this shouldn't happen */
        Your(_("trap setting attempt fails."));
    }
    useup(otmp);
    reset_trapset();
    return 0;
}

export function use_whip(obj) { /* int */
    const $frame = stack_frame(); try {
    let $goto = null; var buf = stack_array(char, BUFSZ), cc = stack_struct(struct_nhcoord), onambuf = stack_array(char, BUFSZ), kbuf = stack_array(char, BUFSZ);

    var mtmp;
    var otmp;
    var rx, ry, proficient, res = ECMD_OK;
    var msg_slipsfree = _("The bullwhip slips free.");
    var msg_snap = _("Snap!");

    if (obj != uwep) {
        if (wield_tool(obj, _("lash"))) {
            cmdq_add_ec(CQ_CANNED, doapply);
            cmdq_add_key(CQ_CANNED, obj.invlet);
            return ECMD_TIME;
        }
        return ECMD_OK;
    }
    if (!getdir(0))
        return (res|ECMD_CANCEL);

    if (u.uswallow) {
        mtmp = u.ustuck;
        rx = mtmp.mx;
        ry = mtmp.my;
    } else {
        confdir(FALSE);
        rx = u.ux + u.dx;
        ry = u.uy + u.dy;
        if (!isok(rx, ry)) {
            You(_("miss."));
            return res;
        }
        mtmp = m_at(rx, ry);
    }

    /* fake some proficiency checks */
    proficient = 0;
    if (Role_if(PM_ARCHEOLOGIST))
        ++proficient;
    if (ACURR(A_DEX) < 6)
        proficient--;
    else if (ACURR(A_DEX) >= 14)
        proficient += (ACURR(A_DEX) - 14);
    if (Fumbling())
        --proficient;
    if (proficient > 3)
        proficient = 3;
    if (proficient < 0)
        proficient = 0;

    $goto_whipattack: for (;;) { switch ($goto) { default: case "whipattack": if (!$goto && (u.uswallow)) {
        There(_("is not enough room to flick your bullwhip."));
    } else if (!$goto && (Underwater())) {
        There(_("is too much resistance to flick your bullwhip."));
    } else if (!$goto && (u.dz < 0)) {
        You(_("flick a bug off of the %s."), ceiling(u.ux, u.uy));
    } else if (!$goto && (!u.dz && (IS_WATERWALL(levl()[rx][ry].typ)
                         || levl()[rx][ry].typ == LAVAWALL))) {
        You(_("cause a small splash."));
        if (levl()[rx][ry].typ == LAVAWALL)
            fire_damage(uwep, FALSE, rx, ry);
        return ECMD_TIME;
    } else if (!$goto && ((!u.dx && !u.dy) || (u.dz > 0))) {
        var dam;

        /* Sometimes you hit your steed by mistake */
        if (u.usteed && !rn2(proficient + 2)) {
            You(_("whip %s!"), mon_nam(u.usteed));
            kick_steed();
            return ECMD_TIME;
        }
        if (is_pool_or_lava(u.ux, u.uy)
            || IS_WATERWALL(levl()[rx][ry].typ)
            || levl()[rx][ry].typ == LAVAWALL) {
            You(_("cause a small splash."));
            if (is_lava(u.ux, u.uy))
                fire_damage(uwep, FALSE, u.ux, u.uy);
            return ECMD_TIME;
        }
        if (Levitation() || u.usteed || Flying()) {
            /* Have a shot at snaring something on the floor.  A flyer
               can reach the floor so could just pick an item up, but
               allow snagging by whip too. */
            otmp = svl.level.objects[u.ux][u.uy];
            if (otmp && otmp.otyp == CORPSE
                && (otmp.corpsenm == PM_HORSE
                    || otmp.corpsenm == little_to_big(PM_HORSE) /* warhorse */
                    || otmp.corpsenm == big_to_little(PM_HORSE))) { /* pony */
                pline(_("Why beat a dead horse?"));
                return ECMD_TIME;
            }
            if (otmp && proficient) {
                You(_("wrap your bullwhip around %s on the %s."),
                    an(singular(otmp, xname)), surface(u.ux, u.uy));
                if (rnl(6) || pickup_object(otmp, 1, TRUE) < 1)
                    pline1(msg_slipsfree);
                return ECMD_TIME;
            }
        }
        dam = rnd(2) + dbon() + obj.spe;
        if (dam <= 0)
            dam = 1;
        You(_("hit your %s with your bullwhip."), body_part(FOOT));
        sprintf(buf, _("killed %sself with %s bullwhip"), uhim(), uhis());
        losehp(Maybe_Half_Phys(dam), buf, NO_KILLER_PREFIX);
        return ECMD_TIME;
    } else if (!$goto && ((Fumbling() || Glib()) && !rn2(5))) {
        pline_The(_("bullwhip slips out of your %s."), body_part(HAND));
        dropx(obj);
    } else if (!$goto && (u.utrap && u.utraptype == TT_PIT)) {
        /*
         * Assumptions:
         *
         * if you're in a pit
         *    - you are attempting to get out of the pit
         *    - if there is no suitable boulder or furniture to target,
         *      target a big monster for that, or if a small or medium
         *      monster is present, attack it
         *      [if both boulder and furniture are present, target the
         *      former because it is on top of the latter]
         * else if you are applying it towards a monster
         *    - if monster is concealed, reveal it and proceed;
         *    - if it was not concealed and is wielding a weapon, attempt
         *      to disarm it;
         *    - otherwise attack it.
         *
         * if you're confused (and thus off the mark)
         *    - you only end up hitting.
         */
        var wrapped_what = sobj_at(BOULDER, rx, ry) ? _("a boulder")
                                   : IS_FURNITURE(levl()[rx][ry].typ)
                                     ? something() : 0;

        if (mtmp) {
            /* if a big monster is known to be present, target it in
               preference to boulder or furniture; if any small or medium
               monster is present, or an unseen big one, use the boulder
               or furniture if available, otherwise attack */
            if (bigmonst(mtmp.data) && canspotmon(mtmp))
                wrapped_what = strcpy(buf, mon_nam(mtmp));

            if (!wrapped_what)
                { $goto = "whipattack"; continue $goto_whipattack; };
        }
        if (wrapped_what) {
            cc.x = rx;
            cc.y = ry;
            You(_("wrap your bullwhip around %s."), wrapped_what);
            if (proficient && rn2(proficient + 2)) {
                if (!mtmp || enexto(cc, rx, ry, gy.youmonst.data)) {
                    You(_("yank yourself out of the pit!"));
                    reset_utrap(TRUE); /* [was after teleds(); do this before
                                        * in case it has no alternative other
                                        * than to put hero in another trap] */
                    teleds(cc.x, cc.y, TELEDS_ALLOW_DRAG);
                    gv.vision_full_recalc = 1;
                }
            } else {
                pline1(msg_slipsfree);
            }
            if (mtmp)
                wakeup(mtmp, TRUE);
        } else
            pline1(msg_snap);
    } else if ($goto || (mtmp)) {
 $goto = null;
        otmp = null; /* if monster is unseen, can't attempt to disarm it */
        if (!canspotmon(mtmp)) {
            var spotitnow;

            mtmp.mundetected = 0; /* bring non-mimic hider out of hiding */
            /* check visibility again after mundetected=0 in case being
               brought out of hiding has exposed it (might not if hero is
               blind or formerly hidden monster is also invisible) */
            spotitnow = canspotmon(mtmp);
            if (spotitnow || !glyph_is_invisible(levl()[rx][ry].glyph)) {
                pline(_("%s is there that you %s."),
                      !spotitnow ? _("A monster") : Amonnam(mtmp),
                      !Blind() ? _("couldn't see") : _("hadn't noticed"));
                if (!spotitnow)
                    map_invisible(rx, ry);
                else
                    newsym(rx, ry);
            }
        } else {
            /* monster is known so if it is wielding something, try to
               disarm it rather than make a direct attack */
            otmp = MON_WEP(mtmp);
        }

        if (otmp) {
            var mon_hand;
            var gotit = (proficient && (!Fumbling() || !rn2(10)) ? 1 : 0);

            strcpy(onambuf, cxname(otmp));
            if (gotit) {
                mon_hand = mbodypart(mtmp, HAND);
                if (bimanual(otmp))
                    mon_hand = makeplural(mon_hand);
            } else
                mon_hand = 0; /* lint suppression */

            You(_("wrap your bullwhip around %s."), yname(otmp));
            if (gotit && mwelded(otmp)) {
                pline(_("%s welded to %s %s%c"),
                      (otmp.quan == 1) ? _("It is") : _("They are"), mhis(mtmp),
                      mon_hand, !otmp.bknown ? ord('!') : ord('.'));
                set_bknown(otmp, 1);
                gotit = FALSE; /* can't pull it free */
            }
            if (gotit) {
                obj_extract_self(otmp);
                possibly_unwield(mtmp, FALSE);
                setmnotwielded(mtmp, otmp);

                switch (rn2(proficient + 1)) {
                case 2:
                    /* to floor near you */
                    You(_("yank %s to the %s!"), yname(otmp),
                        surface(u.ux, u.uy));
                    place_object(otmp, u.ux, u.uy);
                    stackobj(otmp);
                    break;
                case 3:
                    /* #if 0: not in this build */

                    /* right into your inventory */
                    You(_("snatch %s!"), yname(otmp));
                    if (otmp.otyp == CORPSE
                        && touch_petrifies(mons[otmp.corpsenm]) && !uarmg
                        && !Stone_resistance()
                        && !(poly_when_stoned(gy.youmonst.data)
                             && polymon(PM_STONE_GOLEM))) {
                        strcpy(kbuf, (otmp.quan == 1) ? an(onambuf)
                                                        : onambuf);
                        pline(_("Snatching %s is a fatal mistake."), kbuf);
                        /* corpse probably has a rot timer but is now
                           OBJ_FREE; end of game cleanup will panic if
                           it isn't part of current level; plus it would
                           be missing from bones, so put it on the floor */
                        place_object(otmp, u.ux, u.uy); /* but don't stack */

                        instapetrify(kbuf);
                        /* life-saved; free the corpse again */
                        obj_extract_self(otmp);
                    }
                    hold_another_object(otmp, _("You drop %s!"),
                                               doname(otmp), 0);
                    break;
                default:
                    /* to floor beneath mon */
                    You(_("yank %s from %s %s!"), the(onambuf),
                        s_suffix(mon_nam(mtmp)), mon_hand);
                    obj_no_longer_held(otmp);
                    place_object(otmp, mtmp.mx, mtmp.my);
                    stackobj(otmp);
                    break;
                }
            } else {
                pline1(msg_slipsfree);
            }
        } else { /* mtmp isn't wielding a weapon; attack it */
            var do_snap = TRUE;

            if (M_AP_TYPE(mtmp) && !Protection_from_shape_changers()
                && !sensemon(mtmp)) {
                stumble_onto_mimic(mtmp);
                do_snap = FALSE;
            } else {
                You(_("flick your bullwhip towards %s."), mon_nam(mtmp));
            }
            if (proficient && force_attack(mtmp, FALSE))
                return ECMD_TIME;
            if (do_snap)
                pline1(msg_snap);
        }
        /* regardless of mtmp's weapon or hero's proficiency */
        wakeup(mtmp, TRUE);
    } else if (Is_airlevel(u.uz) || Is_waterlevel(u.uz)) {
        /* it must be air -- water checked above */
        You(_("snap your whip through thin air."));
    } else {
        pline1(msg_snap);
    } } break; }
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

const not_enough_room = init_string(static_array("not_enough_room", char, sizeof_string("There's not enough room here to use that.")), _("There's not enough room here to use that."), true);
const where_to_hit = init_string(static_array("where_to_hit", char, sizeof_string("Where do you want to hit?")), _("Where do you want to hit?"), true);
const cant_see_spot = init_string(static_array("cant_see_spot", char, sizeof_string("won't hit anything if you can't see that spot.")), _("won't hit anything if you can't see that spot."), true);
const cant_reach = init_string(static_array("cant_reach", char, sizeof_string("can't reach that spot from here.")), _("can't reach that spot from here."), true);

export function glyph_is_poleable(G) { return +(glyph_is_monster(G) || glyph_is_invisible(G) || glyph_is_statue(G)); }

/* find pos of monster in range, if only one monster */
function find_poleable_mon(pos) { /* boolean */
    const $frame = stack_frame(); try {
    let mtmp;
    let mpos = init_list(stack_struct(struct_nhcoord), { x: 0, y: 0 }); /* no candidate location yet */
    let impaired;
    let x, y, lo_x, hi_x, lo_y, hi_y, rt;
    let glyph;

    impaired = (Confusion() || Stunned() || Hallucination() ? 1 : 0);
    rt = isqrt(gp.polearm_range_max);
    lo_x = max(u.ux - rt, 1), hi_x = min(u.ux + rt, COLNO - 1);
    lo_y = max(u.uy - rt, 0), hi_y = min(u.uy + rt, ROWNO - 1);
    for (x = lo_x; x <= hi_x; ++x) {
        for (y = lo_y; y <= hi_y; ++y) {
            if (!get_valid_polearm_position(x, y))
                continue;
            glyph = glyph_at(x, y);
            if (!impaired
                && glyph_is_monster(glyph)
                && (mtmp = m_at(x, y)) != null
                && (mtmp.mtame || (mtmp.mpeaceful && flags.confirm)))
                continue;
            if (glyph_is_poleable(glyph)
                && (!glyph_is_statue(glyph) || impaired)) {
                if (mpos.x)
                    return FALSE; /* more than one candidate location */
                mpos.x = x, mpos.y = y;
            }
        }
    }
    if (!mpos.x)
        return FALSE; /* no candidate location */
    struct_assign(pos, mpos);
    return TRUE;
    } finally { stack_pop($frame); }
}

function get_valid_polearm_position(x, y) { /* boolean */
    let glyph;

    glyph = glyph_at(x, y);

    return (isok(x, y) && distu(x, y) >= gp.polearm_range_min
            && distu(x, y) <= gp.polearm_range_max
            && (cansee(x, y) || (couldsee(x, y)
                                 && glyph_is_poleable(glyph))) ? 1 : 0);
}

function display_polearm_positions(on_off) { /* void */
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        tmp_at(DISP_BEAM, cmap_to_glyph(S_goodpos));
        for (dx = -3; dx <= 3; dx++)
            for (dy = -3; dy <= 3; dy++) {
                x = dx + u.ux;
                y = dy + u.uy;
                if (get_valid_polearm_position(x, y)) {
                    tmp_at(x, y);
                }
            }
    } else {
        /* off */
        tmp_at(DISP_END, 0);
    }
}

/*
 * Calculate allowable range (pole's reach is always 2 steps):
 *  unskilled and basic: orthogonal direction, 4..4;
 *  skilled: as basic, plus knight's jump position, 4..5;
 *  expert: as skilled, plus diagonal, 4..8.
 *      ...9...
 *      .85458.
 *      .52125.
 *      9410149
 *      .52125.
 *      .85458.
 *      ...9...
 *  (Note: no roles in NetHack can become expert or better
 *  for polearm skill; Yeoman in slash'em can become expert.)
 */
function calc_pole_range(min_range, max_range) { /* void */
    let typ = uwep_skill_type();

    min_range[0] = 4;
    if (typ == P_NONE || P_SKILL(typ) <= P_BASIC)
        max_range[0] = 4;
    else if (P_SKILL(typ) == P_SKILLED)
        max_range[0] = 5;
    else
        max_range[0] = 8; /* (P_SKILL(typ) >= P_EXPERT) */

    gp.polearm_range_min = min_range[0];
    gp.polearm_range_max = max_range[0];
}

/* return TRUE if hero is wielding a polearm and there's
   at least one monster they could hit with it */
export function could_pole_mon() { /* boolean */
    const $frame = stack_frame(); try {
    let min_range = stack_var(int), max_range = stack_var(int);
    let cc = stack_struct(struct_nhcoord);
    let hitm = svc.context.polearm.hitmon;

    if (!uwep || !is_pole(uwep))
        return FALSE;

    calc_pole_range(min_range, max_range);

    cc.x = u.ux;
    cc.y = u.uy;
    if (!find_poleable_mon(cc)) {
        if (hitm && !DEADMONSTER(hitm) && sensemon(hitm)
            && mdistu(hitm) <= max_range[0] && mdistu(hitm) >= min_range[0])
            return TRUE;
    } else {
        return TRUE;
    }
    return FALSE;
    } finally { stack_pop($frame); }
}

/* was Snickersnee used to attack at distance this turn already? */
function snickersnee_used_dist_attk(obj) { /* boolean */
    if (obj && obj == uwep && u_wield_art(ART_SNICKERSNEE)
        && svc.context.snickersnee_turn == svm.moves)
        return TRUE;
    return FALSE;
}

/* Distance attacks by pole-weapons */
export function use_pole(obj, autohit) { /* int */
    const $frame = stack_frame(); try {
    let thump = init_string(stack_array(char, sizeof_string("Thump!  Your blow bounces harmlessly off the %s.")), _("Thump!  Your blow bounces harmlessly off the %s."));
    let res = ECMD_OK, max_range = stack_var(int), min_range = stack_var(int), glyph;
    let cc = stack_struct(struct_nhcoord);
    let mtmp;
    let hitm = svc.context.polearm.hitmon;
    let freehit = FALSE;

    /* Are you allowed to use the pole? */
    if (u.uswallow) {
        pline(not_enough_room);
        return ECMD_OK;
    }
    if (obj != uwep) {
        if (wield_tool(obj, _("swing"))) {
            cmdq_add_ec(CQ_CANNED, doapply);
            cmdq_add_key(CQ_CANNED, obj.invlet);
            return ECMD_TIME;
        }
        return ECMD_OK;
    }
    /* assert(obj == uwep); */

    calc_pole_range(min_range, max_range);

    /* Prompt for a location */
    if (!autohit)
        pline(where_to_hit);
    cc.x = u.ux;
    cc.y = u.uy;
    if (!find_poleable_mon(cc) && hitm
        && !DEADMONSTER(hitm) && sensemon(hitm)
        && mdistu(hitm) <= max_range[0] && mdistu(hitm) >= min_range[0]) {
        cc.x = hitm.mx;
        cc.y = hitm.my;
    }
    if (!autohit) {
        getpos_sethilite(display_polearm_positions,
                         get_valid_polearm_position);
        if (getpos(cc, TRUE, _("the spot to hit")) < 0)
            /* ESC; uses turn iff polearm became wielded */
            return (res | ECMD_CANCEL);
    }

    glyph = glyph_at(cc.x, cc.y);
    if (distu(cc.x, cc.y) > max_range[0]) {
        pline(_("Too far!"));
        return ECMD_FAIL;
    } else if (distu(cc.x, cc.y) < min_range[0]) {
        if (autohit && u_at(cc.x, cc.y))
            pline(_("Don't know what to hit."));
        else
            pline(_("Too close!"));
        return ECMD_FAIL;
    } else if (!cansee(cc.x, cc.y) && !glyph_is_poleable(glyph)) {
        You(cant_see_spot);
        return ECMD_FAIL;
    } else if (!couldsee(cc.x, cc.y)) { /* Eyes of the Overworld */
        You(cant_reach);
        return ECMD_FAIL;
    }

    svc.context.polearm.hitmon = null;
    /* Attack the monster there */
    struct_assign(gb.bhitpos, cc);
    if ((mtmp = m_at(gb.bhitpos.x, gb.bhitpos.y)) != null) {
        if (attack_checks(mtmp, uwep)) /* can attack proceed? */
            /* no, abort the attack attempt; result depends on
               res: 1 => polearm became wielded, 0 => already wielded;
               svc.context.move: 1 => discovered hidden monster at target spot,
               0 => answered 'n' to "Really attack?" prompt */
            return res | (svc.context.move ? ECMD_TIME : ECMD_OK);
        if (overexertion())
            return ECMD_TIME; /* burn nutrition; maybe pass out */
        svc.context.polearm.hitmon = mtmp;

        if (snickersnee_used_dist_attk(obj)) {
            pline_The(_("blade doesn't reach there!"));
            return ECMD_FAIL;
        }

        gn.notonhead = +(gb.bhitpos.x != mtmp.mx || gb.bhitpos.y != mtmp.my);

        /* Snickersnee allows one free hit from a distance per turn */
        if (obj == uwep && u_wield_art(ART_SNICKERSNEE)) {
            freehit = +(svm.moves != svc.context.snickersnee_turn);
            svc.context.snickersnee_turn = svm.moves;
            if (freehit && !Deaf()) {
                 ;
                pline(_("Shkinng!")); /* /sha-kin!/ */
            }
        }

        thitmonst(mtmp, uwep);
    } else if (glyph_is_statue(glyph) /* might be hallucinatory */
               && sobj_at(STATUE, gb.bhitpos.x, gb.bhitpos.y)) {
        let t = t_at(gb.bhitpos.x, gb.bhitpos.y);

        if (t && t.ttyp == STATUE_TRAP
            && activate_statue_trap(t, t.tx, t.ty, FALSE)) {
            ; /* feedback has been give by animate_statue() */
        } else {
            /* Since statues look like monsters now, we say something
               different from "you miss" or "there's nobody there".
               Note:  we only do this when a statue is displayed here,
               because the player is probably attempting to attack it;
               other statues obscured by anything are just ignored. */
            pline(thump, _("statue"));
            wake_nearto(gb.bhitpos.x, gb.bhitpos.y, 25);
        }
    } else {
        /* no monster here and no statue seen or remembered here */
        unmap_invisible(gb.bhitpos.x, gb.bhitpos.y);

        if (glyph_to_obj(glyph) == BOULDER
            && sobj_at(BOULDER, gb.bhitpos.x, gb.bhitpos.y)) {
            pline(thump, _("boulder"));
            wake_nearto(gb.bhitpos.x, gb.bhitpos.y, 25);
        } else if (!accessible(gb.bhitpos.x, gb.bhitpos.y)
                   || IS_FURNITURE(levl()[gb.bhitpos.x][gb.bhitpos.y].typ)) {
            /* similar to 'F'orcefight with a melee weapon; we know that
               the spot can be seen or we wouldn't have gotten this far */
            You(_("uselessly attack %s."),
                (levl()[gb.bhitpos.x][gb.bhitpos.y].typ == STONE
                 || levl()[gb.bhitpos.x][gb.bhitpos.y].typ == SCORR)
                ? _("stone")
                : glyph_is_cmap(glyph)
                  ? the(defsyms[glyph_to_cmap(glyph)].explanation)
                  : _("an unknown obstacle"));
        } else {
            You(_("miss; there is no one there to hit."));
        }
    }
    u_wipe_engr(2); /* same as for melee or throwing */
    return freehit ? ECMD_OK : ECMD_TIME;
    } finally { stack_pop($frame); }
}

function use_cream_pie(obj) { /* int */
    let wasblind = Blind();
    let wascreamed = schar(u.ucreamed);
    let several = FALSE;

    if (obj.quan > 1) {
        several = TRUE;
        obj = splitobj(obj, 1);
    }
    if (Hallucination())
        You(_("give yourself a facial."));
    else
        You(_("immerse your %s in %s%s."), body_part(FACE),
              several ? _("one of ") : _(""),
              several ? makeplural(the(xname(obj))) : the(xname(obj)));
    if (can_blnd(null, gy.youmonst, AT_WEAP, obj)) {
        let blindinc = rnd(25);

        u.ucreamed += unsigned(blindinc);
        make_blinded(BlindedTimeout() + blindinc, FALSE);
        if (!Blind() || (Blind() && wasblind))
            pline(_("There's %ssticky goop all over your %s."),
                  wascreamed ? _("more ") : _(""), body_part(FACE));
        else /* Blind  && !wasblind */
            You_cant(_("see through all the sticky goop on your %s."),
                     body_part(FACE));
    }

    setnotworn(obj);
    /* useup() is appropriate, but we want costly_alteration()'s message */
    costly_alteration(obj, COST_SPLAT);
    obj_extract_self(obj);
    delobj(obj);
    return ECMD_OK;
}

/* getobj callback for object to rub royal jelly on */
function jelly_ok(obj) { /* int */
    if (obj && obj.otyp == EGG)
        return GETOBJ_SUGGEST;

    return GETOBJ_EXCLUDE;
}

function use_royal_jelly(optr) { /* int */
    var oldcorpsenm;
    var was_timed;
    var eobj, obj = optr[0];
    var splitit = +(obj.quan > 1);

    if (splitit)
        obj = splitobj(obj, 1);
    /* remove from inventory so that it won't be offered as a choice
       to rub on itself */
    freeinv(obj);

    /* right now you can rub one royal jelly on an entire stack of eggs */
    eobj = getobj(_("rub the royal jelly on"), jelly_ok, GETOBJ_PROMPT);
    if (!eobj) {
        if (splitit) {
            unsplitobj(obj);
            update_inventory(); /* freeinv() updated perminv w/ obj omitted */
        } else {
            /* this lump was already separate; pervent merge */
            addinv_nomerge(obj); /* put unused lump back; updates perminv */
        }
        return ECMD_CANCEL;
    }

    You(_("smear royal jelly all over %s."), yname(eobj));
    useup_jelly: { if (eobj.otyp != EGG) {
        pline1(nothing_happens());
        break useup_jelly;
    }

    oldcorpsenm = eobj.corpsenm;
    if (eobj.corpsenm == PM_KILLER_BEE)
        eobj.corpsenm = PM_QUEEN_BEE;

    if (obj.cursed) {
        if (eobj.timed || eobj.corpsenm != oldcorpsenm)
            pline(_("The %s %s feebly."), xname(eobj), otense(eobj, _("quiver")));
        else
            pline(_("%s"), nothing_seems_to_happen());
        kill_egg(eobj);
        break useup_jelly;
    }

    was_timed = unsigned(eobj.timed);
    if (eobj.corpsenm != NON_PM) {
        if (!eobj.timed)
            attach_egg_hatch_timeout(eobj, 0);
        /* blessed royal jelly will make the hatched creature think
           you're the parent - but has no effect if you laid the egg */
        if (obj.blessed && !eobj.spe)
            eobj.spe = 2;
    }

    if ((eobj.timed && !was_timed) || eobj.spe == 2
        || eobj.corpsenm != oldcorpsenm)
        pline(_("The %s %s briefly."), xname(eobj), otense(eobj, _("quiver")));
    else
        pline(_("%s"), nothing_seems_to_happen());
 }
    /* not useup() because we've already done freeinv() */
    setnotworn(obj);
    obfree(obj, null);
    optr[0] = null;
    return ECMD_TIME;
}

function grapple_range() { /* int */
    let typ = uwep_skill_type();
    let max_range = 4;

    if (typ == P_NONE || P_SKILL(typ) <= P_BASIC)
        max_range = 4;
    else if (P_SKILL(typ) == P_SKILLED)
        max_range = 5;
    else
        max_range = 8;
    return max_range;
}

function can_grapple_location(x, y) { /* boolean */
    return (isok(x, y) && cansee(x, y) && distu(x, y) <= grapple_range() ? 1 : 0);
}

function display_grapple_positions(on_off) { /* void */
    let x, y, dx, dy;

    if (on_off) {
        /* on */
        tmp_at(DISP_BEAM, cmap_to_glyph(S_goodpos));
        for (dx = -3; dx <= 3; dx++)
            for (dy = -3; dy <= 3; dy++) {
                x = dx + u.ux;
                y = dy + u.uy;
                if (can_grapple_location(x, y) && !u_at(x, y)) {
                    tmp_at(x, y);
                }
            }
    } else {
        /* off */
        tmp_at(DISP_END, 0);
    }
}

function use_grapple(obj) { /* int */
    const $frame = stack_frame(); try {
    let res = ECMD_OK, typ, tohit;
    let save_confirm;
    let cc = stack_struct(struct_nhcoord);
    let mtmp;
    let otmp;

    /* Are you allowed to use the hook? */
    if (u.uswallow) {
        pline(not_enough_room);
        return ECMD_OK;
    }
    if (obj != uwep) {
        /* "cast": grappling hook evolved from slash'em's fishing pole */
        if (wield_tool(obj, _("cast"))) {
            cmdq_add_ec(CQ_CANNED, doapply);
            cmdq_add_key(CQ_CANNED, obj.invlet);
            return ECMD_TIME;
        }
        return ECMD_OK;
    }
    /* assert(obj == uwep); */

    /* Prompt for a location */
    pline(where_to_hit);
    cc.x = u.ux;
    cc.y = u.uy;
    getpos_sethilite(display_grapple_positions, can_grapple_location);
    if (getpos(cc, TRUE, _("the spot to hit")) < 0)
        /* ESC; uses turn iff grapnel became wielded */
        return (res | ECMD_CANCEL);

    /* Calculate range; unlike use_pole(), there's no minimum for range */
    typ = uwep_skill_type();
    if (distu(cc.x, cc.y) > grapple_range()) {
        pline(_("Too far!"));
        return res;
    } else if (!cansee(cc.x, cc.y)) {
        You(cant_see_spot);
        return res;
    } else if (!couldsee(cc.x, cc.y)) { /* Eyes of the Overworld */
        You(cant_reach);
        return res;
    }

    /* What do you want to hit? */
    tohit = rn2(5);
    if (typ != P_NONE && P_SKILL(typ) >= P_SKILLED) {
        let tmpwin = create_nhwindow()(NHW_MENU);
        let any = stack_struct(struct_any);
        let buf = stack_array(char, BUFSZ);
        let selected = stack_var(ptr_to(struct_mi));
        let clr = NO_COLOR;

        struct_assign(any, cg.zeroany); /* set all bits to zero */
        any.a_int = 1; /* use index+1 (can't use 0) as identifier */
        start_menu()(tmpwin, MENU_BEHAVE_STANDARD);
        any.a_int++;
        sprintf(buf, _("an object on the %s"), surface(cc.x, cc.y));
        add_menu(tmpwin, nul_glyphinfo, any, 0, 0, ATR_NONE,
                 clr, buf, MENU_ITEMFLAGS_NONE);
        any.a_int++;
        add_menu(tmpwin, nul_glyphinfo, any, 0, 0, ATR_NONE,
                 clr, _("a monster"), MENU_ITEMFLAGS_NONE);
        any.a_int++;
        sprintf(buf, _("the %s"), surface(cc.x, cc.y));
        add_menu(tmpwin, nul_glyphinfo, any, 0, 0, ATR_NONE, clr,
                 buf, MENU_ITEMFLAGS_NONE);
        end_menu()(tmpwin, _("Aim for what?"));
        tohit = rn2(4);
        if (select_menu(tmpwin, PICK_ONE, selected) > 0
            && rn2(P_SKILL(typ) > P_SKILLED ? 20 : 2))
            tohit = ptr_add(selected[0], 0).item.a_int - 1;
        free(addr_of(selected[0]));
        destroy_nhwindow()(tmpwin);
    }

    /* possibly scuff engraving at your feet;
       any engraving at the target location is unaffected */
    if (tohit == 2 || !rn2(2))
        u_wipe_engr(rnd(2));

    /* What did you hit? */
    switch (tohit) {
    case 0: /* Trap */
        /* FIXME -- untrap needs to deal with non-adjacent traps */
        break;
    case 1: /* Object */
        if ((otmp = svl.level.objects[cc.x][cc.y]) != null) {
            You(_("snag an object from the %s!"), surface(cc.x, cc.y));
            pickup_object(otmp, 1, FALSE);
            /* If pickup fails, leave it alone */
            newsym(cc.x, cc.y);
            return ECMD_TIME;
        }
        break;
    case 2: /* Monster */
        struct_assign(gb.bhitpos, cc);
        if ((mtmp = m_at(cc.x, cc.y)) == null)
            break;
        gn.notonhead = +(gb.bhitpos.x != mtmp.mx || gb.bhitpos.y != mtmp.my);
        save_confirm = flags.confirm;
        if (verysmall(mtmp.data) && !rn2(4)
            && enexto(cc, u.ux, u.uy, null)) {
            flags.confirm = FALSE;
            attack_checks(mtmp, uwep);
            flags.confirm = save_confirm;
            check_caitiff(mtmp); /* despite fact there's no damage */
            You(_("pull in %s!"), mon_nam(mtmp));
            mtmp.mundetected = 0;
            rloc_to(mtmp, cc.x, cc.y);
            return ECMD_TIME;
        } else if ((!bigmonst(mtmp.data) && !strongmonst(mtmp.data))
                   || rn2(4)) {
            flags.confirm = FALSE;
            attack_checks(mtmp, uwep);
            flags.confirm = save_confirm;
            thitmonst(mtmp, uwep);
            return ECMD_TIME;
        }
        /* FALLTHROUGH */;
    /*FALLTHRU*/
    case 3: /* Surface */
        if (IS_AIR(levl()[cc.x][cc.y].typ) || is_pool(cc.x, cc.y))
            pline_The(_("hook slices through the %s."), surface(cc.x, cc.y));
        else {
            You(_("are yanked toward the %s!"), surface(cc.x, cc.y));
            hurtle(sgn(cc.x - u.ux), sgn(cc.y - u.uy), 1, FALSE);
            spoteffects(TRUE);
        }
        return ECMD_TIME;
    default: /* Yourself (oops!) */
        if (P_SKILL(typ) <= P_BASIC) {
            You(_("hook yourself!"));
            losehp(((Half_physical_damage()) ? (Math.trunc((((rn1(10, 10)) + 1) / 2))) : (rn1(10, 10))), _("a grappling hook"),
                   KILLED_BY);
            return ECMD_TIME;
        }
        break;
    }
    pline1(nothing_happens());
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}

function discard_broken_wand() { /* void */
    let obj;

    obj = gc.current_wand; /* [see dozap() and destroy_items()] */
    gc.current_wand = null;
    if (obj)
        delobj(obj);
    nomul(0);
}

function broken_wand_explode(obj, dmg, expltype) { /* void */
    explode(u.ux, u.uy, -obj.otyp, dmg, WAND_CLASS, expltype);
    makeknown(obj.otyp); /* explode describes the effect */
    discard_broken_wand();
}

/* if x,y has lava or water, dunk any boulders at that location into it */
export function maybe_dunk_boulders(x, y) { /* void */
    let otmp;

    while (is_pool_or_lava(x, y) && (otmp = sobj_at(BOULDER, x, y)) != null) {
        obj_extract_self(otmp);
        boulder_hits_pool(otmp, x,y, FALSE);
    }
}

/* return 1 if the wand is broken, hence some time elapsed */
function do_break_wand(obj) { /* int */
    const $frame = stack_frame(); try {
    let nothing_else_happens = init_string(static_array("do_break_wand.nothing_else_happens", char, sizeof_string("But nothing else happens...")), _("But nothing else happens..."), true);
    let i;
    let x, y;
    let mon;
    let dmg, damage;
    let affects_objects;
    let shop_damage = FALSE;
    let fillmsg = FALSE;
    let confirm = stack_array(char, QBUFSZ), buf = stack_array(char, BUFSZ);
    let is_fragile = (objdescr_is(obj, _("balsa"))
                          || objdescr_is(obj, _("glass")) ? 1 : 0);

    if (nohands(gy.youmonst.data)) {
        You_cant(_("break %s without hands!"), yname(obj));
        return ECMD_OK;
    } else if (!freehand()) {
        Your(_("%s are occupied!"), makeplural(body_part(HAND)));
        return ECMD_OK;
    } else if (ACURR(A_STR) < (is_fragile ? 5 : 10)) {
        You(_("don't have the strength to break %s!"), yname(obj));
        return ECMD_OK;
    }
    if (!paranoid_query(ParanoidBreakwand(),
                        safe_qbuf(confirm,
                                  _("Are you really sure you want to break "),
                                  _("?"), obj, yname, ysimple_name, _("the wand"))))
        return ECMD_OK;
    pline(_("Raising %s high above your %s, you %s it in two!"), yname(obj),
          body_part(HEAD), is_fragile ? _("snap") : _("break"));

    /* [ALI] Do this first so that wand is removed from bill. Otherwise,
     * the freeinv() below also hides it from setpaid() which causes problems.
     */
    if (obj.unpaid) {
        check_unpaid(obj); /* Extra charge for use */
        costly_alteration(obj, COST_DSTROY);
    }

    gc.current_wand = obj; /* destroy_items might reset this */
    freeinv(obj);       /* hide it from destroy_items instead... */
    setnotworn(obj);    /* so we need to do this ourselves */

    if (!zappable(obj)) {
        pline(nothing_else_happens);
        discard_broken_wand();
        return ECMD_TIME;
    }
    /* successful call to zappable() consumes a charge; put it back */
    obj.spe++;
    /* might have "wrested" a final charge, taking it from 0 to -1;
       if so, we just brought it back up to 0, which wouldn't do much
       below so give it 1..3 charges now, usually making it stronger
       than an ordinary last charge (the wand is already gone from
       inventory, so perm_invent can't accidentally reveal this) */
    if (!obj.spe)
        obj.spe = rnd(3);

    obj.ox = u.ux;
    obj.oy = u.uy;
    dmg = obj.spe * 4;
    affects_objects = FALSE;

    switch (obj.otyp) {
    case WAN_OPENING:
        if (u.ustuck) {
            release_hold();
            if (obj.dknown)
                makeknown(WAN_OPENING);
            discard_broken_wand();
            return ECMD_TIME;
        }
        /* FALLTHROUGH */;
        /*FALLTHRU*/
    case WAN_WISHING:
    case WAN_NOTHING:
    case WAN_LOCKING:
    case WAN_PROBING:
    case WAN_ENLIGHTENMENT:
    case WAN_SECRET_DOOR_DETECTION:
    case WAN_STASIS:
        pline(nothing_else_happens);
        discard_broken_wand();
        return ECMD_TIME;
    case WAN_DEATH:
    case WAN_LIGHTNING:
        broken_wand_explode(obj, dmg * 4, EXPL_MAGICAL);
        return ECMD_TIME;
    case WAN_FIRE:
        broken_wand_explode(obj, dmg * 2, EXPL_FIERY);
        return ECMD_TIME;
    case WAN_COLD:
        broken_wand_explode(obj, dmg * 2, EXPL_FROSTY);
        return ECMD_TIME;
    case WAN_MAGIC_MISSILE:
        broken_wand_explode(obj, dmg, EXPL_MAGICAL);
        return ECMD_TIME;
    case WAN_STRIKING:
        /* we want this before the explosion instead of at the very end */
        ;
        pline(_("A wall of force smashes down around you!"));
        dmg = d(1 + obj.spe, 6); /* normally 2d12 */
        /* FALLTHROUGH */;
        /*FALLTHRU*/
    case WAN_CANCELLATION:
    case WAN_POLYMORPH:
    case WAN_TELEPORTATION:
    case WAN_UNDEAD_TURNING:
        affects_objects = TRUE;
        break;
    default:
        break;
    }

    /* magical explosion and its visual effect occur before specific effects
     */
    /* [TODO?  This really ought to prevent the explosion from being
       fatal so that we never leave a bones file where none of the
       surrounding targets (or underlying objects) got affected yet.] */
    explode(obj.ox, obj.oy, -obj.otyp, rnd(dmg), WAND_CLASS,
            EXPL_MAGICAL);

    /* prepare for potential feedback from polymorph... */
    zapsetup();

    /* this makes it hit us last, so that we can see the action first */
    for (i = 0; i <= N_DIRS; i++) {
        gb.bhitpos.x = x = obj.ox + chars[xdir + i];
        gb.bhitpos.y = y = obj.oy + chars[ydir + i];
        if (!isok(x, y))
            continue;

        if (obj.otyp == WAN_DIGGING) {
            let typ;
            let dcres = dig_check(BY_OBJECT(), x, y);

            if (dcres < DIGCHECK_FAILED || dcres == DIGCHECK_FAIL_BOULDER) {
                if (IS_WALL(levl()[x][y].typ) || IS_DOOR(levl()[x][y].typ)) {
                    /* normally, pits and holes don't anger guards, but they
                     * do if it's a wall or door that's being dug */
                    watch_dig(null, x, y, TRUE);
                    if (chars[in_rooms(x, y, SHOPBASE)])
                        shop_damage = TRUE;
                }
                if (levl()[x][y].typ == ICE)
                    spot_stop_timers(x, y, MELT_ICE_AWAY);
                /*
                 * Let liquid flow into the newly created pits.
                 * Adjust corresponding code in music.c for
                 * drum of earthquake if you alter this sequence.
                 */
                typ = fillholetyp(x, y, FALSE);
                if (typ != ROOM) {
                    levl()[x][y].typ = typ, levl()[x][y].flags = 0;
                    liquid_flow(x, y, typ, t_at(x, y),
                                fillmsg
                                  ? 0
                                  : _("Some holes are quickly filled with %s!"));
                    fillmsg = TRUE;
                } else {
                    digactualhole(x, y, BY_OBJECT(),
                                  (rn2(obj.spe) < 3
                                   || (!Can_dig_down(u.uz)
                                       && !levl()[x][y].candig)) ? PIT : HOLE);
                }
            }
            fill_pit(x, y);
            maybe_dunk_boulders(x, y);
            recalc_block_point(x, y);
            continue;
        } else if (obj.otyp == WAN_CREATE_MONSTER) {
            /* u.ux,u.uy creates it near you--x,y might create it in rock */
            makemon(null, u.ux, u.uy, NO_MM_FLAGS);
            continue;
        } else if (x != u.ux || y != u.uy) {
            /*
             * Wand breakage is targeting a square adjacent to the hero,
             * which might contain a monster or a pile of objects or both.
             * Handle objects last; avoids having undead turning raise an
             * undead's corpse and then attack resulting undead monster.
             * obj->bypass in bhitm() prevents the polymorphing of items
             * dropped due to monster's polymorph and prevents undead
             * turning that kills an undead from raising resulting corpse.
             */
            if ((mon = m_at(x, y)) != null) {
                bhitm(mon, obj);
                /* if (disp.botl) bot(); */
            }
            if (affects_objects && svl.level.objects[x][y]) {
                bhitpile(obj, bhito, x, y, 0);
                if (disp.botl)
                    bot(); /* potion effects */
            }
        } else {
            /*
             * Wand breakage is targeting the hero.  Using xdir[]+ydir[]
             * deltas for location selection causes this case to happen
             * after all the surrounding squares have been handled.
             * Process objects first, in case damage is fatal and leaves
             * bones, or teleportation sends one or more of the objects to
             * same destination as hero (lookhere/autopickup); also avoids
             * the polymorphing of gear dropped due to hero's transformation.
             * (Unlike with monsters being hit by zaps, we can't rely on use
             * of obj->bypass in the zap code to accomplish that last case
             * since it's also used by retouch_equipment() for polyself.)
             */
            if (affects_objects && svl.level.objects[x][y]) {
                bhitpile(obj, bhito, x, y, 0);
                if (disp.botl)
                    bot(); /* potion effects */
            }
            damage = zapyourself(obj, FALSE);
            if (damage) {
                sprintf(buf, _("killed %sself by breaking a wand"), uhim());
                losehp(Maybe_Half_Phys(damage), buf, NO_KILLER_PREFIX);
            }
            if (disp.botl)
                bot(); /* blindness */
        }
    }

    /* potentially give post zap/break feedback */
    zapwrapup();

    /* Note: if player fell thru, this call is a no-op.
       Damage is handled in digactualhole in that case */
    if (shop_damage)
        pay_for_damage(_("dig into"), FALSE);

    if (obj.otyp == WAN_LIGHT)
        litroom(TRUE, obj); /* only needs to be done once */

    discard_broken_wand();
    return ECMD_TIME;
    } finally { stack_pop($frame); }
}
export function BY_OBJECT() { return null; }

/* getobj callback for object to apply - this is more complex than most other
 * callbacks because there are a lot of appliables */
function apply_ok(obj) { /* int */
    if (!obj)
        return GETOBJ_EXCLUDE;

    /* all tools, all wands (breaking), all spellbooks (flipping through -
       including blank/novel/Book of the Dead) */
    if (obj.oclass == TOOL_CLASS || obj.oclass == WAND_CLASS
        || obj.oclass == SPBOOK_CLASS)
        return GETOBJ_SUGGEST;

    /* applying coins to flip them is a minor easter egg, so do not suggest
       coin application to the player */
    if (obj.oclass == COIN_CLASS)
        return GETOBJ_DOWNPLAY;

    /* certain weapons */
    if (obj.oclass == WEAPON_CLASS
        && (is_pick(obj) || is_axe(obj) || is_pole(obj)
            || obj.otyp == BULLWHIP))
        return GETOBJ_SUGGEST;

    if (obj.oclass == POTION_CLASS) {
        /* permit applying unknown potions, but don't suggest them */
        if (!obj.dknown || !objects[obj.otyp].oc_name_known)
            return GETOBJ_DOWNPLAY;

        /* only applicable potion is oil, and it will only be suggested as a
           choice when already discovered */
        if (obj.otyp == POT_OIL)
            return GETOBJ_SUGGEST;
    }

    /* certain foods */
    if (obj.otyp == CREAM_PIE || obj.otyp == EUCALYPTUS_LEAF
        || obj.otyp == LUMP_OF_ROYAL_JELLY)
        return GETOBJ_SUGGEST;

    if (obj.otyp == BANANA && Hallucination())
        return GETOBJ_DOWNPLAY;

    if (is_graystone(obj)) {
        /* The only case where we don't suggest a gray stone is if we KNOW it
           isn't a touchstone. */
        if (!obj.dknown)
            return GETOBJ_SUGGEST;

        if (obj.otyp != TOUCHSTONE
            && (objects[TOUCHSTONE].oc_name_known
                || objects[obj.otyp].oc_name_known))
            return GETOBJ_EXCLUDE_SELECTABLE;

        return GETOBJ_SUGGEST;
    }

    /* item can't be applied; if picked anyway,
       _EXCLUDE would yield "That is a silly thing to apply.",
       _EXCLUDE_SELECTABLE yields "Sorry, I don't know how to use that." */
    return GETOBJ_EXCLUDE_SELECTABLE;
}

/* the #apply command, 'a' */
export function doapply() { /* int */
    const $frame = stack_frame(); try {
    let obj = stack_var(ptr_to(struct_obj));
    let res = ECMD_TIME;

    if (nohands(gy.youmonst.data)) {
        You(_("aren't able to use or apply tools in your current form."));
        return ECMD_OK;
    }
    if (check_capacity(0))
        return ECMD_OK;

    obj[0] = getobj(_("use or apply"), apply_ok, GETOBJ_NOFLAGS);
    if (!obj[0])
        return ECMD_CANCEL;

    if (!retouch_object(obj, FALSE))
        return ECMD_TIME; /* evading your grasp costs a turn; just be
                             grateful that you don't drop it as well */

    {
        let used = ext_object_used(obj[0], _("apply")); /* extension hook object_used apply (API.md §3), js/ext/host.js; -1 for NetHack's own #apply, else the command's ECMD_ result */

        if (used >= 0)
            return used;
    }
    if (obj[0].oclass == WAND_CLASS)
        return do_break_wand(obj[0]);

    if (obj[0].oclass == SPBOOK_CLASS)
        return flip_through_book(obj[0]);

    if (obj[0].oclass == COIN_CLASS)
        return flip_coin(obj[0]);

    switch (obj[0].otyp) {
    case BLINDFOLD:
    case LENSES:
        if (obj[0] == ublindf) {
            if (!cursed(obj[0]))
                Blindf_off(obj[0]);
        } else if (!ublindf) {
            Blindf_on(obj[0]);
        } else {
            You(_("are already %s."),
                (ublindf.otyp == TOWEL) ? _("covered by a towel")
                : (ublindf.otyp == BLINDFOLD) ? _("wearing a blindfold")
                  : _("wearing lenses"));
        }
        break;
    case CREAM_PIE:
        res = use_cream_pie(obj[0]);
        obj[0] = null;
        break;
    case LUMP_OF_ROYAL_JELLY:
        res = use_royal_jelly(obj);
        break;
    case BULLWHIP:
        res = use_whip(obj[0]);
        break;
    case GRAPPLING_HOOK:
        res = use_grapple(obj[0]);
        break;
    case LARGE_BOX:
    case CHEST:
    case ICE_BOX:
    case SACK:
    case BAG_OF_HOLDING:
    case OILSKIN_SACK:
        res = use_container(obj, TRUE, FALSE);
        break;
    case BAG_OF_TRICKS:
        bagotricks(obj[0], FALSE, null);
        break;
    case CAN_OF_GREASE:
        res = use_grease(obj[0]);
        break;
    case LOCK_PICK:
    case CREDIT_CARD:
    case SKELETON_KEY:
        res = (pick_lock(obj[0], 0, 0, null) != 0) ? ECMD_TIME : ECMD_OK;
        break;
    case PICK_AXE:
    case DWARVISH_MATTOCK:
        res = use_pick_axe(obj[0]);
        break;
    case TINNING_KIT:
        use_tinning_kit(obj[0]);
        break;
    case LEASH:
        res = use_leash(obj[0]);
        break;
    case SADDLE:
        res = use_saddle(obj[0]);
        break;
    case MAGIC_WHISTLE:
        use_magic_whistle(obj[0]);
        break;
    case TIN_WHISTLE:
        use_whistle(obj[0]);
        break;
    case EUCALYPTUS_LEAF:
        /* MRKR: Every Australian knows that a gum leaf makes an excellent
         * whistle, especially if your pet is a tame kangaroo named Skippy.
         */
        if (obj[0].blessed) {
            use_magic_whistle(obj[0]);
            /* sometimes the blessing will be worn off */
            if (!rn2(49)) {
                if (!Blind()) {
                    pline(_("%s %s."), Yobjnam2(obj[0], _("glow")), hcolor(_("brown")));
                    set_bknown(obj[0], 1);
                }
                unbless(obj[0]);
            }
        } else {
            use_whistle(obj[0]);
        }
        break;
    case STETHOSCOPE:
        res = use_stethoscope(obj[0]);
        break;
    case MIRROR:
        res = use_mirror(obj[0]);
        break;
    case BELL:
    case BELL_OF_OPENING:
        use_bell(obj);
        break;
    case CANDELABRUM_OF_INVOCATION:
        use_candelabrum(obj[0]);
        break;
    case WAX_CANDLE:
    case TALLOW_CANDLE:
        use_candle(obj);
        break;
    case OIL_LAMP:
    case MAGIC_LAMP:
    case BRASS_LANTERN:
        use_lamp(obj[0]);
        break;
    case POT_OIL:
        light_cocktail(obj);
        break;
    case EXPENSIVE_CAMERA:
        res = use_camera(obj[0]);
        break;
    case TOWEL:
        res = use_towel(obj[0]);
        break;
    case CRYSTAL_BALL:
        use_crystal_ball(obj);
        break;
    case MAGIC_MARKER:
        res = dowrite(obj[0]);
        break;
    case TIN_OPENER:
        res = use_tin_opener(obj[0]);
        break;
    case FIGURINE:
        res = use_figurine(obj);
        break;
    case UNICORN_HORN:
        use_unicorn_horn(obj);
        break;
    case WOODEN_FLUTE:
    case MAGIC_FLUTE:
    case TOOLED_HORN:
    case FROST_HORN:
    case FIRE_HORN:
    case WOODEN_HARP:
    case MAGIC_HARP:
    case BUGLE:
    case LEATHER_DRUM:
    case DRUM_OF_EARTHQUAKE:
        res = do_play_instrument(obj[0]);
        break;
    case HORN_OF_PLENTY: /* not a musical instrument */
        hornoplenty(obj[0], FALSE, null);
        break;
    case LAND_MINE:
    case BEARTRAP:
        use_trap(obj[0]);
        if (go.occupation == set_trap)
            obj[0] = null; /* not gone yet but behave as if it was */
        break;
    case FLINT:
    case LUCKSTONE:
    case LOADSTONE:
    case TOUCHSTONE:
        res = use_stone(obj[0]);
        break;
    case BANANA:
        if (Hallucination()) {
            pline(_("It rings! ... But no-one answers."));
            break;
        }
        /* FALLTHROUGH */;
        /*FALLTHRU*/
    default:
        /* Pole-weapons can strike at a distance */
        if (is_pole(obj[0])) {
            res = use_pole(obj[0], FALSE);
            break;
        } else if (is_pick(obj[0]) || is_axe(obj[0])) {
            res = use_pick_axe(obj[0]);
            break;
        }
        pline(_("Sorry, I don't know how to use that."));
        return ECMD_FAIL;
    }
    /* This assumes that anything that potentially destroyed obj has kept
     * track of it and set obj to null before this point. */
    if (obj[0] && obj[0].oartifact) {
        res |= arti_speak(obj[0]); /* sets ECMD_TIME bit if artifact speaks */
    }
    return res;
    } finally { stack_pop($frame); }
}

/* Keep track of unfixable troubles for purposes of messages saying you feel
 * great.
 */
export function unfixable_trouble_count(is_horn) { /* int */
    let unfixable_trbl = 0;

    if (Stoned())
        unfixable_trbl++;
    if (Slimed())
        unfixable_trbl++;
    if (Strangled())
        unfixable_trbl++;
    if (ATEMP(A_DEX) < 0 && Wounded_legs())
        unfixable_trbl++;
    if (ATEMP(A_STR) < 0 && u.uhs >= WEAK)
        unfixable_trbl++;
    /* lycanthropy is undesirable, but it doesn't actually make you feel bad
       so don't count it as a trouble which can't be fixed */

    /*
     * Unicorn horn can fix these when they're timed but not when
     * they aren't.  Potion of restore ability doesn't touch them,
     * so they're always unfixable for the not-unihorn case.
     * [Most of these are timed only, so always curable via horn.
     * An exception is Stunned, which can be forced On by certain
     * polymorph forms (stalker, bats).]
     */
    if (Sick() && (!is_horn || (Sick() & ~TIMEOUT) != 0))
        unfixable_trbl++;
    if (Stunned() && (!is_horn || (HStun() & ~TIMEOUT) != 0))
        unfixable_trbl++;
    if (Confusion() && (!is_horn || (HConfusion() & ~TIMEOUT) != 0))
        unfixable_trbl++;
    if (Hallucination() && (!is_horn || (HHallucination() & ~TIMEOUT) != 0))
        unfixable_trbl++;
    if (Vomiting() && (!is_horn || (Vomiting() & ~TIMEOUT) != 0))
        unfixable_trbl++;
    if (Deaf() && (!is_horn || (HDeaf() & ~TIMEOUT) != 0))
        unfixable_trbl++;

    return unfixable_trbl;
}

function flip_through_book(obj) { /* int */
    if (Underwater()) {
        You(_("don't want to get the pages even more soggy, do you?"));
        return ECMD_OK;
    }

    You(_("flip through the pages of %s."), thesimpleoname(obj));

    if (obj.otyp == SPE_BOOK_OF_THE_DEAD) {
        if (!Deaf()) {
            if (!Hallucination()) {
                 ;
            }
            You_hear(_("the pages make an unpleasant %s sound."),
                     Hallucination() ? _("chuckling")
                                   : _("rustling"));
        } else if (!Blind()) {
            You_see(_("the pages glow faintly %s."), hcolor(NH_RED()));
        } else {
            You_feel(_("the pages tremble."));
        }
    } else if (Blind()) {
        pline(_("The pages feel %s."),
              Hallucination() ? _("freshly picked")
                            : _("rough and dry"));
    } else if (obj.otyp == SPE_BLANK_PAPER) {
        pline(_("This spellbook %s."),
              Hallucination() ? _("doesn't have much of a plot")
                            : _("has nothing written in it"));
        makeknown(obj.otyp);
    } else if (Hallucination()) {
        You(_("enjoy the animated initials."));
    } else if (obj.otyp == SPE_NOVEL) {
        pline(_("This looks like it might be interesting to read."));
    } else {
        let fadeness = static_array("flip_through_book.fadeness", ptr_to(char), null, [
            _("fresh"),
            _("slightly faded"),
            _("very faded"),
            _("extremely faded"),
            _("barely visible")
        ]);
        let findx = min(obj.usecount, MAX_SPELL_STUDY);

        pline(_("The%s ink in this spellbook is %s."),
              objects[obj.otyp].oc_magic ? _(" magical") : _(""),
              fadeness[findx]);
    }

    return ECMD_TIME;
}

function flip_coin(obj) { /* int */
    let otmp = obj;
    let lose_coin = FALSE;

    You(_("flip %s."), an(singular(obj, xname)));
    if (Underwater()) {
        pline(_("It tumbles away."));
        lose_coin = TRUE;
    } else if (Glib() || Fumbling()
               || (ACURR(A_DEX) < 10 && !rn2(ACURR(A_DEX)))) {
        pline(_("It slips between your %s."), fingers_or_gloves(FALSE));
        lose_coin = TRUE;
    }

    if (lose_coin) {
        if (otmp.quan > 1)
            otmp = splitobj(otmp, 1);
        dropx(otmp);
        return ECMD_TIME;
    }
    if (Hallucination()) {
        pline(rn2(100) ? _("Wow, a double header!")
                        /* edge case */
                       : _("The coin miraculously lands on its edge!"));
    } else {
        pline(_("It comes up %s."), rn2(2) ? _("heads") : _("tails"));
    }
    return ECMD_TIME;
}

/*apply.c*/

import { ART_SNICKERSNEE } from "./artilist.h.js";
import { A_CHA, A_CON, A_DEX, A_STR } from "./attrib.h.js";
import { ACURR, ATEMP } from "./attrib.h.macros.js";
import { NO_COLOR } from "./color.h.js";
import { struct_nhcoord } from "./coord.h.js";
import {
    NH_RED, Something, nothing_happens, nothing_seems_to_happen, something,
} from "./decl.h.macros.js";
import {
    COIN_CLASS, FOOD_CLASS, GEM_CLASS, POTION_CLASS, RANDOM_CLASS, RING_CLASS, SPBOOK_CLASS, S_EEL,
    S_GHOST, S_MIMIC, S_NYMPH, S_VAMPIRE, S_goodpos, TOOL_CLASS, WAND_CLASS, WEAPON_CLASS,
} from "./defsym.h.js";
import { DISP_BEAM, DISP_END, EXPL_FIERY, EXPL_FROSTY, EXPL_MAGICAL } from "./display.h.js";
import {
    canspotmon, cmap_to_glyph, glyph_is_cmap, glyph_is_invisible, glyph_is_monster, glyph_is_statue,
    glyph_to_obj, obj_to_glyph,
} from "./display.h.macros.js";
import { Is_airlevel, Is_stronghold, Is_waterlevel } from "./dungeon.h.macros.js";
import { PLNMSG_enum } from "./flag.h.js";
import { ParanoidBreakwand } from "./flag.h.macros.js";
import { BUFSZ, COLNO, FALSE, MAXULEV, QBUFSZ, ROWNO, TRUE, coordxy } from "./global.h.js";
import {
    ARTICLE_A, COST_DSTROY, COST_SPLAT, CQ_CANNED, DIGCHECK_FAILED, DIGCHECK_FAIL_BOULDER,
    ECMD_CANCEL, ECMD_FAIL, ECMD_OK, ECMD_TIME, FACE, FLASHED_LIGHT, FM_FMON, FOOT, FORCEBUNGLE,
    FORCETRAP, GETOBJ_DOWNPLAY, GETOBJ_EXCLUDE, GETOBJ_EXCLUDE_INACCESS, GETOBJ_EXCLUDE_SELECTABLE,
    GETOBJ_NOFLAGS, GETOBJ_PROMPT, GETOBJ_SUGGEST, HAND, HEAD, HOMEMADE_TIN, INVIS_BEAM, KILLED_BY,
    LEG, MM_NOMSG, NOSE, NO_KILLER_PREFIX, NO_MINVENT, NO_MM_FLAGS, NO_TRAP_FLAGS, N_DIRS, RLOC_MSG,
    RLOC_NOMSG, RLOC_NONE, STOMACH, SUPPRESS_INVISIBLE, SUPPRESS_IT, TELEDS_ALLOW_DRAG,
    SUPPRESS_MAPPEARANCE,
    TELEDS_NO_FLAGS, TOOKPLUNGE, UNENCUMBERED, WEAK, XKILL_NOMSG,
} from "./hack.h.js";
import {
    Maybe_Half_Phys, distu, makeknown, max, mdistu, min, pline1, plur, rn1, y_n,
} from "./hack.h.macros.js";
import { Snprintf } from "./hacklib.h.macros.js";
import { MCORPSENM, has_mcorpsenm } from "./mextra.h.macros.js";
import { SHOPBASE } from "./mkroom.h.js";
import { AD_BLND, AT_ENGL, AT_WEAP } from "./monattk.h.js";
import {
    bigmonst, breathless, digests, has_head, haseyes, hides_under, humanoid, is_demon, is_female,
    is_floater, is_flyer, is_male, is_rider, is_unicorn, is_vampire, is_whirly, nohands, nolimbs,
    passes_walls, perceives, slithy, strongmonst, throws_rocks, touch_petrifies, type_is_pname,
    unsolid, verysmall,
} from "./mondata.h.macros.js";
import { G_GONE, MS_SILENT, MZ_TINY } from "./monflag.h.js";
import { M_AP_FURNITURE, M_AP_MONSTER, M_AP_NOTHING, M_AP_OBJECT } from "./monst.h.js";
import { DEADMONSTER, MON_WEP, M_AP_TYPE, is_vampshifter } from "./monst.h.macros.js";
import {
    NON_PM, PM_AMOROUS_DEMON, PM_ARCHEOLOGIST, PM_FLOATING_EYE, PM_GNOME, PM_HEALER, PM_HORSE,
    PM_KILLER_BEE, PM_LONG_WORM, PM_MEDUSA, PM_MOUNTAIN_NYMPH, PM_QUEEN_BEE, PM_STONE_GOLEM,
    PM_UMBER_HULK, PM_WATER_NYMPH, PM_WOOD_NYMPH,
} from "./monsters.h.js";
import { OBJ_FLOOR, OBJ_INVENT, OBJ_MINVENT, struct_obj } from "./obj.h.js";
import {
    Has_contents, Is_candle, age_is_relative, bimanual, carried, ignitable, is_axe, is_boots,
    is_flimsy, is_gloves, is_graystone, is_pick, is_pole, is_wet_towel, u_wield_art,
} from "./obj.h.macros.js";
import { CLOTH, GEMSTONE, GLASS, GOLD, LIQUID, MINERAL, SILVER, WAX, WOOD } from "./objclass.h.js";
import {
    BAG_OF_HOLDING, BAG_OF_TRICKS, BANANA, BEARTRAP, BELL, BELL_OF_OPENING, BLINDFOLD, BOULDER,
    BRASS_LANTERN, BUGLE, BULLWHIP, CANDELABRUM_OF_INVOCATION, CAN_OF_GREASE, CHEST, CORPSE,
    CREAM_PIE, CREDIT_CARD, CRYSTAL_BALL, DRUM_OF_EARTHQUAKE, DWARVISH_MATTOCK, EGG,
    EUCALYPTUS_LEAF, EXPENSIVE_CAMERA, FIGURINE, FIRE_HORN, FLINT, FROST_HORN, GRAPPLING_HOOK,
    HORN_OF_PLENTY, ICE_BOX, LAND_MINE, LARGE_BOX, LEASH, LEATHER_DRUM, LENSES, LOADSTONE,
    LOCK_PICK, LUCKSTONE, LUMP_OF_ROYAL_JELLY, MAGIC_FLUTE, MAGIC_HARP, MAGIC_LAMP, MAGIC_MARKER,
    MAGIC_WHISTLE, MIRROR, OILSKIN_SACK, OIL_LAMP, PICK_AXE, POT_OIL, SACK, SADDLE, SKELETON_KEY,
    SLIME_MOLD, SPE_BLANK_PAPER, SPE_BOOK_OF_THE_DEAD, SPE_JUMPING, SPE_NOVEL, STATUE, STETHOSCOPE,
    TALLOW_CANDLE, TIN, TINNING_KIT, TIN_OPENER, TIN_WHISTLE, TOOLED_HORN, TOUCHSTONE, TOWEL,
    UNICORN_HORN, WAN_CANCELLATION, WAN_COLD, WAN_CREATE_MONSTER, WAN_DEATH, WAN_DIGGING,
    WAN_ENLIGHTENMENT, WAN_FIRE, WAN_LIGHT, WAN_LIGHTNING, WAN_LOCKING, WAN_MAGIC_MISSILE,
    WAN_NOTHING, WAN_OPENING, WAN_POLYMORPH, WAN_PROBING, WAN_SECRET_DOOR_DETECTION, WAN_STASIS,
    WAN_STRIKING, WAN_TELEPORTATION, WAN_UNDEAD_TURNING, WAN_WISHING, WAX_CANDLE, WOODEN_FLUTE,
    WOODEN_HARP,
} from "./objects.h.js";
import {
    BLINDED, CONFUSION, DEAF, HALLUC, INTRINSIC, LEFT_SIDE, RIGHT_SIDE, SICK, STUNNED, TIMEOUT,
    VOMITING,
} from "./prop.h.js";
import { AIR, CLOUD, CORR, D_ISOPEN, ICE, LAVAWALL, ROOM, SCORR, SDOOR, STONE } from "./rm.h.js";
import {
    ACCESSIBLE, IS_AIR, IS_DOOR, IS_FURNITURE, IS_OBSTRUCTED, IS_STWALL, IS_TREE, IS_WALL,
    IS_WATERWALL, fmon, levl, m_at,
} from "./rm.h.macros.js";
import { P_BASIC, P_NONE, P_RIDING, P_SKILLED } from "./skills.h.js";
import { P_SKILL } from "./skills.h.macros.js";
import { MAX_SPELL_STUDY, spe_Fresh } from "./spell.h.js";
import { FIG_TRANSFORM, MELT_ICE_AWAY, REVIVE_MON, TIMER_OBJECT } from "./timeout.h.js";
import { BEAR_TRAP, HOLE, LANDMINE, PIT, STATUE_TRAP, Trap_Killed_Mon } from "./trap.h.js";
import { MONSEEN_INFRAVIS, MONSEEN_NORMAL, MONSEEN_SEEINVIS } from "./vision.h.js";
import { cansee, couldsee } from "./vision.h.macros.js";
import { create_nhwindow, destroy_nhwindow, end_menu, start_menu } from "./winprocs.h.macros.js";
import {
    ATR_NONE, MENU_BEHAVE_STANDARD, MENU_ITEMFLAGS_NONE, NHW_MENU, PICK_ONE, struct_any, struct_mi,
} from "./wintype.h.js";
import {
    PRONOUN_NO_IT, SICK_ALL, SICK_NONVOMITABLE, TT_BEARTRAP, TT_BURIEDBALL, TT_INFLOOR, TT_LAVA,
    TT_PIT, TT_WEB,
} from "./you.h.js";
import {
    Race_if, Role_if, Ugender, Upolyd, m_next2u, mhe, mhis, u_at, uhim, uhis,
} from "./you.h.macros.js";
import {
    Blind, Blinded, BlindedTimeout, Conflict, Confusion, Deaf, EJumping, Flying, Free_action,
    Fumbling, Glib, HBlinded, HConfusion, HDeaf, HHallucination, HJumping, HStun,
    Half_physical_damage, Hallucination, Invis, Jumping, Levitation, Passes_walls,
    Protection_from_shape_changers, See_invisible, Sick, Slimed, Stone_resistance, Stoned,
    Strangled, Stunned, Underwater, Vomiting, Wounded_legs, Wwalking,
} from "./youprop.h.macros.js";
import { char, int, ord, schar, short, sizeof, sizeof_string, unsigned } from "../rt/ctypes.js";
import { chars, stack_frame, stack_pop } from "../rt/heap.js";
import { abs, free, sprintf, strcpy, strlen } from "../rt/libc.js";
import {
    init_list, init_string, stack_array, stack_struct, stack_var, static_array,
} from "../rt/locals.js";
import { ext_object_used } from "../rt/port.js";
import { _ } from "../rt/strings.js";
import { addr_of, array_of, ptr_add, ptr_to, ref_of, ref_to, struct_assign } from "../rt/struct.js";
import { arti_speak, retouch_object } from "./artifact.js";
import { change_luck } from "./attrib.js";
import { bot } from "./botl.js";
import {
    cmdq_add_ec, cmdq_add_key, confdir, get_adjacent_loc, getdir, isok, paranoid_query,
    set_occupation, yn_function,
} from "./cmd.js";
import { is_lava, is_pool, is_pool_or_lava } from "./dbridge.js";
import {
    c_obj_colors, cg, disp, flags, gb, gc, gh, gi, gj, gm, gn, go, gp, gs, gt, gv, gy, hands_obj,
    iflags, svc, svl, svm, u, xdir, ydir, ynchars,
} from "./decl.js";
import { cvt_sdoor_to_door, findit, openit, use_crystal_ball } from "./detect.js";
import {
    buried_ball_to_freedom, dig_check, digactualhole, fillholetyp, liquid_flow, use_pick_axe,
    watch_dig,
} from "./dig.js";
import {
    canseemon, feel_newsym, glyph_at, map_invisible, map_object, newsym, nul_glyphinfo, sensemon,
    tmp_at, unmap_invisible,
} from "./display.js";
import {
    boulder_hits_pool, dropx, legs_in_no_shape, obj_no_longer_held, revive_corpse, set_wounded_legs,
} from "./do.js";
import {
    Amonnam, Mgender, Monnam, YMonnam, a_monnam, hcolor, hliquid, l_monnam, m_monnam, mon_nam,
    monverbself, noit_mon_nam, obj_pmname, pmname, x_monnam, y_monnam,
} from "./do_name.js";
import {
    Blindf_off, Blindf_on, cursed, fingers_or_gloves, inaccessible_equipment,
} from "./do_wear.js";
import { make_familiar } from "./dog.js";
import { hurtle, hurtle_jump, thitmonst, walk_path } from "./dothrow.js";
import { defsyms } from "./drawing.js";
import { Can_dig_down, ceiling, surface } from "./dungeon.js";
import { floorfood, morehungry, set_tin_variety, use_tin_opener, vomit } from "./eat.js";
import { can_reach_floor, cant_reach_floor, freehand, u_wipe_engr } from "./engrave.js";
import { explode } from "./explode.js";
import { getpos, getpos_sethilite } from "./getpos.js";
import { glyph_to_cmap } from "./glyphs.js";
import {
    check_capacity, in_rooms, invocation_pos, losehp, may_passwall, near_capacity, nomul,
    obj_to_any, overexertion, spoteffects,
} from "./hack.js";
import {
    copynchars, dist2, eos, highc, isqrt, s_suffix, sgn, strstri, upstart,
} from "./hacklib.js";
import { mstatusline, ustatusline } from "./insight.js";
import {
    addinv, addinv_nomerge, any_obj_ok, carrying, consume_obj_charge, delobj, freeinv, getobj,
    hold_another_object, nxtobj, prinv, sobj_at, stackobj, update_inventory, useup, useupall,
    useupf,
} from "./invent.js";
import { find_mid, obj_merge_light_sources, transient_light_cleanup } from "./light.js";
import { pick_lock } from "./lock.js";
import { bagotricks, makemon, mkclass } from "./makemon.js";
import { paralyze_monst } from "./mhitm.js";
import { gulp_blnd_check } from "./mhitu.js";
import {
    bill_dummy_object, costly_alteration, get_mtraits, hornoplenty, init_dummyobj, mksobj,
    obj_extract_self, place_object, set_bknown, splitobj, unbless, unsplitobj, weight,
} from "./mkobj.js";
import { mkundead } from "./mkroom.js";
import {
    get_iter_mons, killed, mnexto, see_monster_closeup, seemimic, set_ustuck, wake_nearby,
    wake_nearto, wakeup, xkilled,
} from "./mon.js";
import {
    attacktype_fordmg, big_to_little, can_blnd, can_blow, little_to_big, locomotion,
    poly_when_stoned, pronoun_gender,
} from "./mondata.js";
import { accessible, closed_door, monflee } from "./monmove.js";
import { mons } from "./monst.js";
import { mon_reflects } from "./muse.js";
import { do_play_instrument } from "./music.js";
import { objdescr_is, observe_object } from "./o_init.js";
import { objects } from "./objects.js";
import {
    The, Tobjnam, Yname2, Yobjnam2, an, cxname, doname, gloves_simple_name, makeplural, otense,
    safe_qbuf, simple_typename, simpleonames, singular, the, thesimpleoname, vtense, xname, yname,
    ysimple_name,
} from "./objnam.js";
import { pickup_object, use_container } from "./pickup.js";
import {
    There, You, You_cant, You_feel, You_hear, You_see, Your, impossible, pline, pline_The,
    pline_mon, set_msg_xy, verbalize,
} from "./pline.js";
import { body_part, mbodypart, poly_gender, polymon } from "./polyself.js";
import {
    djinni_from_bottle, incr_itimeout, make_blinded, make_confused, make_deaf, make_glib,
    make_hallucinated, make_sick, make_stunned, make_vomiting, set_itimeout,
} from "./potion.js";
import { litroom, unpunish } from "./read.js";
import { d, rn2, rnd, rnl, shuffle_int_array } from "./rnd.js";
import { genders } from "./role.js";
import {
    Shk_Your, add_damage, check_unpaid, check_unpaid_usage, costly_spot, obfree, pay_for_damage,
    shk_your, shop_keeper, use_unpaid_trapobj,
} from "./shk.js";
import { growl, whimper, yelp } from "./sounds.js";
import { known_spell, spelleffects } from "./spell.js";
import { On_stairs, stairway_at } from "./stairs.js";
import { mpickobj } from "./steal.js";
import { kick_steed, stucksteed, use_saddle } from "./steed.js";
import {
    enexto, noteleport_level, rloc, rloc_to, tele_restrict, tele_to_rnd_pet, teleds,
} from "./teleport.js";
import {
    attach_egg_hatch_timeout, begin_burn, end_burn, kill_egg, obj_has_timer, spot_stop_timers,
    start_timer, stop_timer,
} from "./timeout.js";
import {
    activate_statue_trap, deltrap, dotrap, feeltrap, fill_pit, fire_damage, instapetrify, maketrap,
    mintrap, reset_utrap, t_at, trapname,
} from "./trap.js";
import {
    attack_checks, check_caitiff, flash_hits_mon, force_attack, stumble_onto_mimic,
} from "./uhitm.js";
import { vault_summon_gd } from "./vault.js";
import { howmonseen, recalc_block_point, unblock_point } from "./vision.js";
import { dbon, dry_a_towel, possibly_unwield, setmnotwielded, uwep_skill_type } from "./weapon.js";
import { mwelded, wield_tool } from "./wield.js";
import { add_menu, select_menu } from "./windows.js";
import { mon_has_amulet } from "./wizard.js";
import { mon_adjust_speed, setnotworn } from "./worn.js";
import { dowrite } from "./write.js";
import {
    bhit, bhitm, bhito, bhitpile, get_obj_location, obj_resists, release_hold, zappable, zapsetup,
    zapwrapup, zapyourself,
} from "./zap.js";
