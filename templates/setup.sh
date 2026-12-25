#!/bin/sh
# setup.sh: prepares this checkout of @@name@@ to build @@builtRom@@ (written once by romlift init; yours to edit).
# Run it after cloning and in every new git worktree; it is safe to run again. Its five duties, in order:
#   1. check_toolchain   every program the steps below and make run, before any of them starts
#   2. copy_baserom      in a git worktree without @@romFile@@: copy it from the main worktree; check its SHA-1
#   3. setup_agbcc       when tools/agbcc/bin/agbcc is missing: fetch agbcc into tools/agbcc and build it
#   4. install_romlift   npm ci (npm install while there is no package-lock.json); skipped when ROMLIFT_CLI is set
#   5. generate_tree     romlift generate, when asm/ is absent or romlift.toml changed since it last ran
# It never writes romlift.toml. It reads four variables: PREFIX (the binutils prefix, default arm-none-eabi-) and
# HOSTCC (the host C compiler, default cc), as the Makefile does; AGBCC_URL, another place to fetch agbcc from (a
# mirror; the submodule still records the pinned URL); and ROMLIFT_CLI, a romlift command to run instead of the
# version package.json pins (`npx romlift`), such as a source checkout's.
set -eu

cd "$(dirname "$0")"

ROM='@@romFile@@'
SHA1_FILE='@@sha1File@@'
AGBCC_DIR='tools/agbcc'
AGBCC_PIN_URL='@@agbccUrl@@'
AGBCC_URL="${AGBCC_URL:-$AGBCC_PIN_URL}"
AGBCC_COMMIT='@@agbccCommit@@'
PREFIX="${PREFIX:-arm-none-eabi-}"
# The oldest Node.js romlift runs on, as major.minor.
NODE_MIN='24.7'

say() {
  printf 'setup.sh: %s\n' "$*"
}

die() {
  printf 'setup.sh: error: %s\n' "$*" >&2
  exit 1
}

have() {
  command -v "$1" >/dev/null 2>&1
}

in_git() {
  have git && git rev-parse --is-inside-work-tree >/dev/null 2>&1
}

# This directory is the top of its Git repository (or of a worktree of it), not a directory inside another one.
at_git_root() {
  in_git && [ -z "$(git rev-parse --show-prefix)" ]
}

node_is_recent() {
  node -e 'const [want, have] = [process.argv[1], process.versions.node].map((v) => v.split(".").map(Number)); process.exit(have[0] > want[0] || (have[0] === want[0] && have[1] >= want[1]) ? 0 : 1)' "$NODE_MIN"
}

sha1_of() {
  if have sha1sum; then sha1sum "$1"; else shasum -a 1 "$1"; fi | cut -d ' ' -f 1
}

# Duty 1: every program the build runs, and those the steps below run in this checkout: git and gcc while agbcc is
# not built yet (its own build names gcc), node and npm unless ROMLIFT_CLI replaces the installed romlift.
check_toolchain() {
  tools="${PREFIX}as ${PREFIX}ld ${PREFIX}objcopy make ${HOSTCC:-cc}"
  [ -x "$AGBCC_DIR/bin/agbcc" ] || tools="$tools git gcc"
  [ -n "${ROMLIFT_CLI:-}" ] || tools="$tools node npm"
  missing=''
  for tool in $tools; do
    have "$tool" || missing="$missing $tool"
  done
  if [ -n "$missing" ]; then
    die "missing:$missing. Install GNU binutils for ARM (macOS: brew install arm-none-eabi-binutils; Debian and Ubuntu: apt install binutils-arm-none-eabi), make, git and a C compiler (Xcode's command line tools, or build-essential), and Node.js $NODE_MIN or later"
  fi
  if [ -z "${ROMLIFT_CLI:-}" ] && ! node_is_recent; then
    die "Node.js $(node --version) is too old: romlift needs Node.js $NODE_MIN or later"
  fi
}

# Duty 2: the ROM, before anything slow. A new git worktree has none (it is never committed): copy it from the main
# worktree, the first entry of `git worktree list --porcelain`, at the same path inside it. Then check it against the
# SHA-1 file.
copy_baserom() {
  if [ ! -f "$ROM" ] && in_git; then
    main=$(git worktree list --porcelain | sed -n '1s/^worktree //p')
    here=$(git rev-parse --show-toplevel)
    prefix=$(git rev-parse --show-prefix)
    if [ -n "$main" ] && [ -f "$main/$prefix$ROM" ] && [ "$(cd "$main" && pwd -P)" != "$(cd "$here" && pwd -P)" ]; then
      say "copying $ROM from the main worktree $main"
      cp "$main/$prefix$ROM" "$ROM"
    fi
  fi
  [ -f "$ROM" ] || die "$ROM is missing: put your own copy of the ROM there (it is never committed)"
  expected=$(cut -d ' ' -f 1 "$SHA1_FILE")
  actual=$(sha1_of "$ROM")
  [ "$actual" = "$expected" ] || die "$ROM has SHA-1 $actual, but $SHA1_FILE expects $expected"
}

# Duty 3: agbcc and old_agbcc in tools/agbcc/bin, built by agbcc's own build.sh and install.sh. In a git
# repository tools/agbcc is a submodule (.gitmodules): checked out when it is registered, else fetched at the pinned
# commit. Outside one it is fetched at the pinned commit. A checkout the repository does not know as a submodule yet
# (just fetched, or fetched before `git init`) is registered on every run (commit the result), but only when this
# directory is the top of the repository: inside another repository (a monorepo, a home directory under Git) this
# script changes nothing of that repository, and says so.
setup_agbcc() {
  if [ ! -x "$AGBCC_DIR/bin/agbcc" ]; then
    have git || die "git is needed to fetch agbcc into $AGBCC_DIR"
    if [ ! -f "$AGBCC_DIR/build.sh" ]; then
      if in_git && git ls-files --stage -- "$AGBCC_DIR" | grep -q '^160000'; then
        say "checking out the $AGBCC_DIR submodule"
        git submodule update --init -- "$AGBCC_DIR"
      else
        say "fetching agbcc $AGBCC_COMMIT from $AGBCC_URL"
        if [ -d "$AGBCC_DIR" ] && [ -n "$(ls -A "$AGBCC_DIR")" ]; then
          die "$AGBCC_DIR exists but holds no agbcc checkout: move it away and run ./setup.sh again"
        fi
        mkdir -p "$AGBCC_DIR"
        git -C "$AGBCC_DIR" init -q
        git -C "$AGBCC_DIR" remote add origin "$AGBCC_URL"
        git -C "$AGBCC_DIR" fetch -q --depth 1 origin "$AGBCC_COMMIT" 2>/dev/null || git -C "$AGBCC_DIR" fetch -q origin
        git -C "$AGBCC_DIR" checkout -q "$AGBCC_COMMIT"
      fi
    fi
    say "building agbcc and old_agbcc (a few minutes)"
    (cd "$AGBCC_DIR" && ./build.sh && ./install.sh ../..)
    [ -x "$AGBCC_DIR/bin/agbcc" ] && [ -x "$AGBCC_DIR/bin/old_agbcc" ] || die "agbcc did not build into $AGBCC_DIR/bin"
  fi
  if in_git && [ -e "$AGBCC_DIR/.git" ]; then
    if ! git ls-files --stage -- "$AGBCC_DIR" | grep -q '^160000'; then
      if at_git_root; then
        say "registering $AGBCC_DIR as a submodule at $AGBCC_COMMIT (commit .gitmodules and $AGBCC_DIR)"
        git submodule add -- "$AGBCC_PIN_URL" "$AGBCC_DIR" >/dev/null
      else
        say "this directory is inside the Git repository $(git rev-parse --show-toplevel): not registering $AGBCC_DIR as a submodule there. Run git init here to give the project its own repository, or add the submodule to that one yourself"
      fi
    elif ! git config --get "submodule.$AGBCC_DIR.url" >/dev/null; then
      git submodule init -q -- "$AGBCC_DIR"
    fi
  fi
}

# Duty 4: romlift, at the exact version package.json pins. ROMLIFT_CLI replaces it with another romlift command,
# such as a source checkout's (see README.md), and npm is then not run.
install_romlift() {
  if [ -n "${ROMLIFT_CLI:-}" ]; then
    if [ -f package-lock.json ]; then
      say "ROMLIFT_CLI is set: not installing romlift with npm"
    else
      say "ROMLIFT_CLI is set: not installing romlift with npm, so package-lock.json stays unwritten"
    fi
    return 0
  fi
  if [ -f package-lock.json ]; then
    npm ci || npm_failed
  else
    npm install || npm_failed
  fi
}

npm_failed() {
  die "npm could not install the romlift version package.json pins; its own message is above. Check the network and the version, then run ./setup.sh again"
}

# Duty 5: the generated tree (asm/, data/, expected/, ldscript.txt, symbols.ld, modules.mk, objdiff.json), none of it
# in Git: when asm/ is absent (a fresh clone or worktree), or when romlift.toml is not the one modules.mk records
# (ROMLIFT_TOML_SHA1: a pull or a checkout changed it since the last generate).
generate_tree() {
  if [ -d asm ]; then
    recorded=$(sed -n 's/^ROMLIFT_TOML_SHA1 := //p' modules.mk 2>/dev/null || true)
    if [ -n "$recorded" ] && [ "$recorded" = "$(sha1_of romlift.toml)" ]; then
      return 0
    fi
    say "romlift.toml changed since the last romlift generate: running it"
  else
    say "asm/ is absent: running romlift generate"
  fi
  # shellcheck disable=SC2086 # ROMLIFT_CLI may be a command with arguments
  ${ROMLIFT_CLI:-npx romlift} generate
}

main() {
  check_toolchain
  copy_baserom
  setup_agbcc
  install_romlift
  generate_tree
  say "ready: run make"
}

main "$@"
