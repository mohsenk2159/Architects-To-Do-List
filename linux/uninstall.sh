#!/usr/bin/env sh
set -eu

BIN_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
if [ -x "$BIN_DIR/archoffice" ]; then
  exec "$BIN_DIR/archoffice" uninstall "$@"
fi

echo "Error: archoffice launcher not found in $BIN_DIR" >&2
exit 1
