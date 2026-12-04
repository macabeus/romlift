# signatures

Library signatures: masked byte patterns that recognise known libraries (m4a, libgcc, the serial
and save libraries, the BIOS call stubs) and name their functions (architecture §7, phase 6).

- `specs/<library>.json` is committed and ships: per version its reference datasets, objects and tables, and the
  reviewed names, no bytes (`SignatureSpec`, `parseSignatureSpec` in `src/core/signatures/spec.ts`, D93).
- `<library>.json` is built locally by `romlift signatures build` from reference checkouts and is
  gitignored until the owner decides otherwise (D40); its shape is schema 3 (`SignatureFile`, `parseSignatureFile` in
  `src/core/signatures/schema.ts`, D93). The closing list builds each spec with `node --conditions=source
  src/cli/main.ts signatures build <spec>` while romlift is unpublished.
- A version may name the ID string it embeds (`idString`, such as `EEPROM_V124`), which each of its reference ROMs
  must hold, and how it is built when its module is C (`build`: the compiler, when a local build shows it, the flags
  and what they rest on). romlift gives a C module holding that version those flags (D126). The save libraries
  (`agb_eeprom`, `agb_flash`, `agb_sram`) and `siirtc` carry both.

Held-out ROMs are never signature references (`g6.no-heldout-references`).
