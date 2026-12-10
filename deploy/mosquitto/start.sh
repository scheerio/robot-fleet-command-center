#!/bin/sh
# Production broker start: build the hashed password file from the passwords in the
# environment, then run mosquitto. The file lives only inside the container (mode 600, owned by
# the broker's user), and passwords go to mosquitto_passwd on stdin, never as arguments,
# because arguments show up in the host's process list.
set -eu
umask 077
f=/mosquitto/data/passwd
rm -f "$f"
add() { printf '%s\n%s\n' "$2" "$2" | mosquitto_passwd ${3:-} "$f" "$1" >/dev/null; }
add fleet "$MQTT_FLEET_PASSWORD" -c
add sim "$MQTT_SIM_PASSWORD"
chown mosquitto:mosquitto "$f"
exec /usr/sbin/mosquitto -c /mosquitto/config/mosquitto.conf
