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
