#!/usr/bin/env bash
# CodeMind AI launcher: sets up the virtualenv on first run, then serves the API and UI on one port.
#   ./run.sh            -> http://localhost:8123
#   PORT=9000 ./run.sh  -> custom port
#   ./run.sh --test     -> run the test suite instead
set -euo pipefail

PORT="${PORT:-8123}"
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND="$ROOT/backend"
VENV="$BACKEND/.venv"
c_blue='\033[0;34m'; c_green='\033[0;32m'; c_red='\033[0;31m'; c_off='\033[0m'

say() { printf "${c_blue}▸${c_off} %s\n" "$*"; }
ok()  { printf "${c_green}✓${c_off} %s\n" "$*"; }
die() { printf "${c_red}✗ %s${c_off}\n" "$*" >&2; exit 1; }

command -v python3 >/dev/null || die "python3 is required (3.9 or newer)."

venv_healthy() {
  [ -x "$VENV/bin/python" ] && "$VENV/bin/python" -c "import pip" >/dev/null 2>&1
}
if ! venv_healthy; then
  if [ -d "$VENV" ]; then
    say "The virtual environment in backend/.venv is incomplete; rebuilding it"
    python3 -m venv --clear "$VENV"
  else
    say "Creating virtual environment in backend/.venv"
    python3 -m venv "$VENV"
  fi
fi
REQ_STAMP="$VENV/.requirements.sha"
REQ_HASH="$(cat "$BACKEND/requirements.txt" "$BACKEND/requirements-dev.txt" | shasum | cut -d' ' -f1)"
# Reinstall when requirements changed OR the packages are missing (don't trust the stamp alone).
if [ ! -f "$REQ_STAMP" ] || [ "$(cat "$REQ_STAMP")" != "$REQ_HASH" ] \
   || ! "$VENV/bin/python" -c "import fastapi, uvicorn, sqlalchemy, pydantic_settings, jwt, bcrypt, requests, pytest" >/dev/null 2>&1; then
  say "Installing dependencies"
  "$VENV/bin/python" -m pip install -q --upgrade pip
  "$VENV/bin/python" -m pip install -q -r "$BACKEND/requirements-dev.txt"
  echo "$REQ_HASH" > "$REQ_STAMP"
  ok "Dependencies installed"
fi

cd "$BACKEND"
if [ "${1:-}" = "--test" ]; then
  exec "$VENV/bin/python" -m pytest -q
fi

# Only a process *listening* on the port is a conflict; open browser/editor connections to it are not.
if lsof -nP -iTCP:"$PORT" -sTCP:LISTEN -t >/dev/null 2>&1; then
  if curl -s --max-time 2 "http://127.0.0.1:$PORT/api/v1/health" | grep -q '"version"'; then
    die "CodeMind is already running on http://localhost:$PORT (open it in your browser, or stop it first)."
  fi
  die "Port $PORT is already in use by another program. Run on another port: PORT=8200 ./run.sh"
fi

URL="http://localhost:$PORT"
ok "Starting CodeMind AI on $URL"
printf "   Demo account: dev@codemind.ai / password123\n"
printf "   Keep this terminal open while you use the app. Ctrl+C stops the server.\n"
( sleep 2; command -v open >/dev/null && open "$URL" || true ) &
exec "$VENV/bin/python" -m uvicorn app.main:app --host 127.0.0.1 --port "$PORT"
