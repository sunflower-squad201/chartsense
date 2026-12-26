#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
PORT="${1:-5173}"
if [[ ! -x .venv/bin/python ]]; then
  printf "Missing .venv. Follow the README setup first.\n" >&2
  exit 1
fi
# Build from current source and local public frontend configuration.
(cd frontend && npm run build)
exec .venv/bin/python -m uvicorn backend.static_frontend:app --host 127.0.0.1 --port "$PORT"
