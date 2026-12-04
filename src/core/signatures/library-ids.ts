// The ID strings of Nintendo's save-memory libraries (D126): AgbEeprom, AgbFlash and AgbSram each embed one,
// `EEPROM_V124`, `FLASH1M_V103`, `SRAM_F_V102`, …, a NUL-terminated ASCII string in the library's read-only data.
// Finding one is a cheap check of which library and which version a ROM links, with no signature file: the version is
// the string itself. Every public agbcc decomp that overrides these libraries' flags builds them at -O1 (or -O, the
// same level), so a version no local build shows still gets -O1, with its compiler left unknown (D126). The signature
// library each family names is the one its spec builds (signatures/specs/<library>.json), so a placement and an ID
// string of the same library agree on the name. Pure.
import type { Rom } from '../../foundation/rom/rom.ts';
import type { Addr } from '../../foundation/rom/span.ts';

/** A library whose ID string names its version, and the level every known build of it uses. */
export interface LibraryIdFamily {
  /** The signature library it is (signatures/specs/<library>.json). */
  readonly library: string;
  /** What it is, for a message: "Nintendo's EEPROM library". */
  readonly description: string;
  /** The ID strings' prefixes; three decimal digits follow each (`EEPROM_V` → `EEPROM_V124`). */
  readonly prefixes: readonly string[];
  /** The flags a version with no build of its own is given (D126). */
  readonly cflags: readonly string[];
}

/** The save-memory libraries (D126). */
export const LIBRARY_ID_FAMILIES: readonly LibraryIdFamily[] = [
  { library: 'agb_eeprom', description: "Nintendo's EEPROM library", prefixes: ['EEPROM_V'], cflags: ['-O1'] },
  {
    library: 'agb_flash',
    description: "Nintendo's flash library",
    prefixes: ['FLASH_V', 'FLASH512_V', 'FLASH1M_V'],
    cflags: ['-O1'],
  },
  { library: 'agb_sram', description: "Nintendo's SRAM library", prefixes: ['SRAM_V', 'SRAM_F_V'], cflags: ['-O1'] },
];

/** One ID string found in a ROM. */
export interface LibraryIdString {
  readonly family: LibraryIdFamily;
  /** The string, `EEPROM_V124`. */
  readonly id: string;
  readonly addr: Addr;
}

const DIGITS = 3;

function isDigit(b: number | undefined): boolean {
  return b !== undefined && b >= 0x30 && b <= 0x39;
}

/** A byte that may be part of an identifier: an ID string is not the tail of a longer word. */
function isWordByte(b: number | undefined): boolean {
  return b !== undefined && (isDigit(b) || (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a) || b === 0x5f);
}

function asciiBytes(text: string): readonly number[] {
  return [...text].map((c) => c.charCodeAt(0));
}

/**
 * Every ID string of `families` in `rom`, in address order: a prefix, three digits and a NUL, not preceded by a letter,
 * digit or underscore. One pass per prefix, by the first byte's native search.
 */
export function libraryIdStrings(
  rom: Pick<Rom, 'bytes' | 'base'>,
  families: readonly LibraryIdFamily[] = LIBRARY_ID_FAMILIES,
): readonly LibraryIdString[] {
  const bytes = rom.bytes;
  const out: LibraryIdString[] = [];
  for (const family of families) {
    for (const prefix of family.prefixes) {
      const needle = asciiBytes(prefix);
      const head = needle[0] ?? 0;
      const length = needle.length + DIGITS + 1;
      for (let at = bytes.indexOf(head); at >= 0 && at + length <= bytes.length; at = bytes.indexOf(head, at + 1)) {
        if (!needle.every((b, i) => bytes[at + i] === b)) continue;
        const digits = at + needle.length;
        if (![0, 1, 2].every((i) => isDigit(bytes[digits + i])) || bytes[digits + DIGITS] !== 0) continue;
        if (at > 0 && isWordByte(bytes[at - 1])) continue;
        const id = String.fromCharCode(...bytes.subarray(at, digits + DIGITS));
        out.push({ family, id, addr: rom.base + at });
      }
    }
  }
  return out.sort((a, b) => a.addr - b.addr);
}

/** The family that names `library`, or undefined. */
export function libraryIdFamily(
  library: string,
  families: readonly LibraryIdFamily[] = LIBRARY_ID_FAMILIES,
): LibraryIdFamily | undefined {
  return families.find((f) => f.library === library);
}
