#!/usr/bin/env bash
# Creates the production secrets once: random values in .env.prod (gitignored; the development
# .env is never touched). Values are never printed. Safe to re-run: existing values are kept.
set -euo pipefail
cd "$(dirname "$0")/.."
umask 077
ENV_FILE=.env.prod
touch "$ENV_FILE"

add() { # add NAME: a random 32-byte hex value (URL-safe), unless the file already has one
  grep -q "^$1=" "$ENV_FILE" || printf '%s=%s\n' "$1" "$(openssl rand -hex 32)" >> "$ENV_FILE"
}
add POSTGRES_PASSWORD
add MQTT_FLEET_PASSWORD
add MQTT_SIM_PASSWORD
echo "Secrets are in $ENV_FILE."
