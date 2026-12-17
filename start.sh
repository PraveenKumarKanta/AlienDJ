#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$PWD/.runtime/node/bin:$PATH"
export ALIENDJ_PYTHON="$PWD/.runtime/venv/bin/python"
if [ ! -x "$ALIENDJ_PYTHON" ] || [ ! -x .runtime/node/bin/node ]; then
  echo "Run bash setup.sh first." >&2
  exit 1
fi
if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ]; then set -- --open "$@"; fi
exec node server.js "$@"
