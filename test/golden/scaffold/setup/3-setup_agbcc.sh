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
