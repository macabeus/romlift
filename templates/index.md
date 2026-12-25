# templates

The scaffold a romlift project is created with (architecture §6.3, D74). These files ship inside the npm package
(`files` in package.json), except this `index.md`, which describes the directory for contributors.

`MANIFEST.json` lists every scaffold file: its project path (`target`), the template it is rendered from
(`source`, relative to this directory) and whether it is written executable. It is read by
`readTemplates` (romlift/node) and decoded by `decodeScaffoldManifest` (`src/core/scaffold/vars.ts`), which
refuses an unknown member, a target that is not a project path, a repeated target, an unknown placeholder and a list
that lacks a file romlift renders itself.

| Target in a project | Source here | Rendered by |
| --- | --- | --- |
| `Makefile` | `Makefile` | its template; `include modules.mk` and the `mk/<id>.mk` fragments |
| `setup.sh` (executable) | `setup.sh` | its template; the five duties of §6.3 (the toolchain, the ROM, agbcc, romlift, the tree) |
| `AGENTS.md` | `AGENTS.md` | its template: the project's agent instructions |
| `README.md` | `README.md` | its template |
| `.github/workflows/build.yml` | `build.yml` | its template: actions pinned to commits, a read-only token, and a `build` job that is skipped, not passed, where the `BASEROM_URL` secret is absent |
| `.gitignore` | `gitignore` | its template (npm drops a file named `.gitignore` from a package) |
| `mk/<id>.mk` | `compilers/<id>.mk` | one per build compiler (`BUILD_COMPILERS`, D47): the C pattern rule |
| `<name>.sha1` (`@@sha1File@@`) | none | romlift: `<sha1>  <name>.gba` in sha1sum format |
| `package.json` | none | romlift: the exact romlift version pinned |
| `.gitmodules` | none | romlift: `tools/agbcc` at `agbcc.json`'s URL |
| `include/global.h`, `include/gba/types.h`, `include/gba/io_reg.h` | `include/…` | their templates: the types and I/O registers decompiled C includes (D106 d) |
| `include/macros.inc` | none | romlift: `DIALECT.macrosInc` |
| `include/include_asm.h` | none | romlift: `INCLUDE_ASM_HEADER` (`src/foundation/asm/dialect.ts`) |

`agbcc.json` (`{ "url", "commit" }`, decoded by `decodeAgbccPin`) is read, never copied: it pins the agbcc
that `.gitmodules` and `setup.sh` name, macabeus/agbcc at the commit of romlift's own `tools/agbcc` submodule, which
the synthetic fixtures were built with too (D120).

Templates and manifest targets spell a value of `ScaffoldVars` as `@@<placeholder>@@`, one of `name`,
`romFile`, `builtRom`, `sha1`, `sha1File`, `romliftVersion`, `title`, `agbccUrl`, `agbccCommit`
(`SCAFFOLD_PLACEHOLDERS`). `title` is the header's title as `displayTitle` shows it (the build name when the header
has none), with Markdown's markup characters escaped, so only Markdown templates spell it. `decomp.yaml` and
`romlift.toml` are not scaffold files: `init` renders them from the config (`core/config`).

A project keeps these files as `init` wrote them, so their text must stay true after the release that wrote it: no
decision number, no document the package does not ship, and romlift named as the npm package it is
(`test/unit/scaffold/render.test.ts` checks it).
