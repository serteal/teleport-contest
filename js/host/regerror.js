// host/regerror.js - regerror() with the messages of the reference C library.
//
// NetHack shows regerror() text when a menucolor or message-type pattern
// in the options does not compile.  The texts below are those of GNU libc.
// Codes 1-13 are also musl's; 14-16 are GNU's own.

// <regex.h> error codes (1-13 have the same values in musl, the linked C library)
export const REG_NOMATCH = 1;
export const REG_BADPAT = 2;
export const REG_ECOLLATE = 3;
export const REG_ECTYPE = 4;
export const REG_EESCAPE = 5;
export const REG_ESUBREG = 6;
export const REG_EBRACK = 7;
export const REG_EPAREN = 8;
export const REG_EBRACE = 9;
export const REG_BADBR = 10;
export const REG_ERANGE = 11;
export const REG_ESPACE = 12;
export const REG_BADRPT = 13;
// codes beyond musl's <regex.h> (host/regex.js returns REG_ESIZE)
export const REG_EEND = 14;
export const REG_ESIZE = 15;
export const REG_ERPAREN = 16;

const MESSAGES = new Map([
  [REG_NOMATCH, "No match"],
  [REG_BADPAT, "Invalid regular expression"],
  [REG_ECOLLATE, "Invalid collation character"],
  [REG_ECTYPE, "Invalid character class name"],
  [REG_EESCAPE, "Trailing backslash"],
  [REG_ESUBREG, "Invalid back reference"],
  [REG_EBRACK, "Unmatched [, [^, [:, [., or [="],
  [REG_EPAREN, "Unmatched ( or \\("],
  [REG_EBRACE, "Unmatched \\{"],
  [REG_BADBR, "Invalid content of \\{\\}"],
  [REG_ERANGE, "Invalid range end"],
  [REG_ESPACE, "Memory exhausted"],
  [REG_BADRPT, "Invalid preceding regular expression"],
  [REG_EEND, "Premature end of regular expression"],
  [REG_ESIZE, "Regular expression too big"],
  [REG_ERPAREN, "Unmatched ) or \\)"],
]);

/** The message for an error code. */
export function regerrorText(errcode) {
  return MESSAGES.get(errcode) ?? "*** unknown regexp error code ***";
}

/**
 * regerror(errcode, preg, errbuf, errbuf_size) on the heap mem.HEAPU8: copies
 * the message (truncated, NUL-terminated) and returns its length + 1.
 */
export function regerror(mem, errcode, preg, errbuf, errbufSize) {
  const s = regerrorText(errcode);
  const len = s.length + 1;
  if (errbufSize > 0) {
    const H = mem.HEAPU8;
    const n = Math.min(s.length, errbufSize - 1);
    for (let i = 0; i < n; i++) H[errbuf + i] = s.charCodeAt(i);
    H[errbuf + n] = 0;
  }
  return len;
}
