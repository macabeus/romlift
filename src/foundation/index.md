# src/foundation

Building blocks with no knowledge of romlift projects: `rom/` (spans, the ROM value, the cartridge header, the memory
map, the BIOS copy calls), `corpus/` (the `as` round-trip corpus: its cases, file layout and comparison, counts only, and
the threshold a run must meet, D55), `asm/` (the shared assembler dialect, statement parser, layout and R_ARM_ABS32 rule,
`relocation.ts`), `formats/` (the pure ELF and GNU map parsers and the canonical JSON writer), `diagnostics/` (the
mechanism, never the codes) and `util/`.

One recorded exception holds project knowledge (architecture §2, D76 h, D83 c): `util/project-files.ts`, the
spellings a project's files share across layers, each defined there only:

- the ROM, config and settings file names: `BASEROM_FILE`, `ROMLIFT_CONFIG_FILE`, `DECOMP_YAML_FILE`,
  `DECOMP_YAML_NAMES`;
- romlift's default names, `defaultFunctionName`, `orphanName`, `localName` and `dataName`, and their one parser,
  `isDefaultSpelling` and `defaultSpellingAddress`;
- the chunk files' paths: `NONMATCHINGS_ROOT`, `nonmatchingDir`, `MATCHINGS_ROOT`, `matchingDir`, `matchingFileOf`,
  `nonmatchingFileOf`, `chunkFileOf`, `isChunkFile`, `stubNameOf`;
- the tool-owned roots: `GENERATED_ROOTS`, `underGeneratedRoot`;
- the C sources and headers: `C_SOURCE_DIR`, `isCSource`, `cSourceOf`, `isHeaderPath`, `INCLUDE_DIR`,
  `AGBCC_INCLUDE_DIR`, `INCLUDE_ASM_HEADER_NAME`, `INCLUDE_ASM_HEADER_PATH`.

The internal layers, the bench and the tests use them under no other name. The public entry points re-export some of
them (`api/reconcile.ts` `isCSource`, `api/model.ts` `nonmatchingDir`, `api/one-shot-types.ts` `BASEROM_FILE`,
`INCLUDE_ASM_HEADER_PATH` and `NONMATCHINGS_ROOT`, `api/config.ts` `DECOMP_YAML_FILE` and `ROMLIFT_CONFIG_FILE`,
`api/config-files.ts` `DECOMP_YAML_NAMES`, `api/internal-emit.ts` `defaultSpellingAddress`).

The instruction set (the Thumb and ARM table, decoder, encoder, GNU `as` formatter and parser) is the package
`@match-kit/isa/armv4t`, which gba-kit shares (D121). `isa.ts` is what romlift reads into it:
half a `bl` is invalid, and a call's clobbers are part of its register effect. Foundation imports nothing else outside
`foundation/`: no other npm package and no `node:*` module, so it runs in a browser (architecture §2, D3, D44).
