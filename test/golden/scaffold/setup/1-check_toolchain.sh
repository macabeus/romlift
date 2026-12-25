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
