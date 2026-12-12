#!/usr/bin/env sh
set -eu

OS="$(uname -s 2>/dev/null || echo unknown)"
ARCH="$(uname -m 2>/dev/null || echo unknown)"
if [ "$OS" != "Linux" ]; then
  echo "Error: Architect's To-Do List Linux installer requires Linux (detected: $OS)." >&2
  exit 1
fi
case "$ARCH" in
  x86_64|amd64) ;;
  *)
    echo "Error: Unsupported CPU architecture ($ARCH). Linux x86_64 is required." >&2
    exit 1
    ;;
esac

SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
NODE_BIN="$SCRIPT_DIR/runtime/node"
INSTALLER_JS="$SCRIPT_DIR/bin/archoffice-installer.cjs"

if [ ! -x "$NODE_BIN" ]; then
  echo "Error: Bundled Node.js runtime missing or not executable at $NODE_BIN" >&2
  exit 1
fi
if [ ! -f "$INSTALLER_JS" ]; then
  echo "Error: Installer script missing at $INSTALLER_JS" >&2
  exit 1
fi

exec "$NODE_BIN" "$INSTALLER_JS" install --package-dir "$SCRIPT_DIR" "$@"
