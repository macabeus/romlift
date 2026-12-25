# signatures

Library signatures: masked byte patterns that recognise known libraries (m4a, libgcc, libc, the serial
and save libraries, the BIOS call stubs) and name their functions (architecture §7).

- `specs/<library>.json` is committed, and is not in the npm package (`package.json` `files`): per version its
  reference datasets, objects and tables, and the reviewed names, no bytes (`SignatureSpec`, `parseSignatureSpec` in
  `src/core/signatures/spec.ts`, D93).
- `<library>.json`, a signature file, is built locally from its spec (below). It holds masked bytes of the reference
  ROMs, so it is gitignored and not in the npm package either (D40); its shape is schema 3 (`SignatureFile`,
  `parseSignatureFile` in `src/core/signatures/schema.ts`, D93).
- A romlift run from this checkout reads the built files of this directory. An installed romlift has none, and
  reads the directory `ROMLIFT_SIGNATURES` names (`W_SIGNATURES_ABSENT` otherwise).
- A version may name the ID string it embeds (`idString`, such as `EEPROM_V124`), which each of its reference ROMs
  must hold, and how it is built when its module is C (`build`: the compiler, when a local build shows it, the flags
  and what they rest on). romlift gives a C module holding that version those flags (D126). The save libraries
  (`agb_eeprom`, `agb_flash`, `agb_sram`) and `siirtc` carry both.

Held-out ROMs are never signature references (`g6.no-heldout-references`).

## Building the files

The builder is a maintainer's tool of this checkout (`bench/tools/signatures.ts`), not a command of the `romlift` CLI
(D108). It needs, after `npm ci`:

- the six reference checkouts the specs name (fe7j, klonoa, pokeemerald, sa2, sa3 and tmc), each built, with its ROM,
  ELF and map, under `ROMLIFT_BENCH_ROOT` ([docs/benchmark-roms.md](../docs/benchmark-roms.md) lists the repositories
  and commits);
- the `tools/agbcc` submodule, fetched and built (`git submodule update --init tools/agbcc`, then `npm run agbcc`):
  the `libc` spec takes one reference from its C library, `libc-agbcc`. The builder links that toolchain reference
  itself, into `bench/.local/toolchain/`; `npm run toolchain -- build [--only <name>]` does it alone (D123).

```sh
for s in signatures/specs/*.json; do npm run signatures -- build "$s" || exit 1; done
```

`npm run signatures -- build <spec> [--out <dir>] [--json]` builds one file, into this directory or `--out`. A
romlift run from elsewhere uses the files with `ROMLIFT_SIGNATURES=/path/to/romlift/signatures`.
