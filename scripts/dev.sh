#!/usr/bin/env bash
# Start everything for local development and stop it all on Ctrl-C:
# Docker infra (TimescaleDB + Mosquitto), the Go fleet server, the Python simulator and Vite.
set -euo pipefail
cd "$(dirname "$0")/.."

ROBOTS="${ROBOTS:-30}"

# Fresh clone: install the web dependencies once. (uv installs Python deps on first run, and
# `go run` downloads Go modules, so those need no step here.)
[ -d node_modules ] || pnpm install --frozen-lockfile

echo "▶ infrastructure (docker compose)…"
docker compose -f deploy/compose.dev.yaml up -d --wait

cleanup() {
  trap - EXIT INT
  trap '' TERM # we're about to signal our own process group; don't stop mid-cleanup
  echo
  echo "■ stopping…"
  # Signal our whole process group: go run's compiled server, uv's Python child and Vite all
  # live under wrappers (and log pipes), so killing only the PIDs we launched would leave
  # them running.
  kill -TERM 0 2>/dev/null || true
  wait 2>/dev/null || true
  echo "  (Docker containers keep running; \`make down\` stops them.)"
}
trap cleanup EXIT INT TERM

# Each process's output is prefixed so the interleaved log stays readable.
prefix() { sed -u "s/^/[$1] /"; }

(cd services/fleet && FLEET_DEMO="${FLEET_DEMO:-1}" go run ./cmd/fleet) 2>&1 | prefix fleet &
(cd sim && uv run rfcc-sim --robots "$ROBOTS" --hz "${HZ:-1}") 2>&1 | prefix sim &
pnpm --filter web dev 2>&1 | prefix web &

echo "▶ console: http://localhost:5273  (Ctrl-C to stop)"
wait
