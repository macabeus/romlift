# signatures

Library signatures: masked byte patterns that recognise known libraries (m4a, libgcc, the serial
and save libraries, the BIOS call stubs) and name their functions (architecture §7, phase 6).

- `specs/<library>.json` is committed, and is not in the npm package (`package.json` `files`): per version its
  reference datasets, objects and tables, and the reviewed names, no bytes (`SignatureSpec`, `parseSignatureSpec` in
  `src/core/signatures/spec.ts`, D93).
- `<library>.json`, a signature file, is built locally by `npm run signatures -- build signatures/specs/<library>.json`
  (`bench/tools/signatures.ts`, a maintainer's tool of this checkout and no command of the CLI, D108) from the
  reference checkouts under `ROMLIFT_BENCH_ROOT`. It holds masked bytes of the reference ROMs, so it is gitignored and
  not in the npm package either (D40, an open owner decision); its shape is schema 3 (`SignatureFile`,
  `parseSignatureFile` in `src/core/signatures/schema.ts`, D93). The specs name six reference checkouts (fe7j, klonoa,
  pokeemerald, sa2, sa3, tmc) and one toolchain reference, `libc-agbcc`, built from the `tools/agbcc` submodule
  (`npm run toolchain -- build`, which the signature build runs itself, D123).
- A romlift run from this checkout reads the built files of this directory; an installed romlift finds none here and
  reads the directory `ROMLIFT_SIGNATURES` names (`W_SIGNATURES_ABSENT` otherwise).
- A version may name the ID string it embeds (`idString`, such as `EEPROM_V124`), which each of its reference ROMs
  must hold, and how it is built when its module is C (`build`: the compiler, when a local build shows it, the flags
  and what they rest on). romlift gives a C module holding that version those flags (D126). The save libraries
  (`agb_eeprom`, `agb_flash`, `agb_sram`) and `siirtc` carry both.

Held-out ROMs are never signature references (`g6.no-heldout-references`).
