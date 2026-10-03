/** Byte readers shared by the data parsers (no DOM, no gfx imports). */

/** Signed little-endian short (the SCN and the unit table are little-endian; main.c UnitStatLE). */
export const le16 = (b: Uint8Array, o: number): number => ((b[o]! | (b[o + 1]! << 8)) << 16) >> 16;

/** The WHATWG "macintosh" decoder is Apple's ROMAN.TXT with 0xDB = U+20AC, the same table as
 *  src/gfx/macroman.ts (data/ must not import gfx/). */
const MAC = new TextDecoder('macintosh');
export const macRoman = (b: Uint8Array): string => MAC.decode(b);

/** A NUL-terminated Mac Roman field of at most n bytes. */
export const cstr = (b: Uint8Array, o: number, n: number): string => {
  let e = o;
  while (e < o + n && b[e]) e++;
  return MAC.decode(b.subarray(o, e));
};
