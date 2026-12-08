"""Run the simulator: python -m rfcc_sim (or `rfcc-sim`).

Each robot gets its own MQTT connection, like a real robot would, so the broker can announce
each one's Last Will ("offline") independently when its connection dies.
"""

import argparse
import logging
import signal
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion

from .fleet import Fleet
from .messages import Status, topic
from .site import DEFAULT_SITE, load_site

log = logging.getLogger("rfcc_sim")

# The broker declares a client dead after 1.5 * keepalive with no traffic, then publishes its
# Last Will. 3 s -> offline is detected within ~4.5 s (SPEC §5: OFFLINE within 5 s).
KEEPALIVE_SEC = 3
PHYSICS_HZ = 10  # the fleet steps 10x per second; each robot publishes once per second


def connect(robot_id: str, host: str, port: int) -> mqtt.Client:
    client = mqtt.Client(CallbackAPIVersion.VERSION2, client_id=f"robot-{robot_id}")
    status_topic = topic(robot_id, "status")
    offline = Status(robot_id=robot_id, status="offline").model_dump_json()
    client.will_set(status_topic, offline, qos=1, retain=True)
    client.connect(host, port, keepalive=KEEPALIVE_SEC)
    client.loop_start()  # network I/O on a background thread
    online = Status(robot_id=robot_id, status="online").model_dump_json()
    client.publish(status_topic, online, qos=1, retain=True)
    return client


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--mqtt-host", default="127.0.0.1")
    p.add_argument("--mqtt-port", type=int, default=1883)
    p.add_argument("--robots", type=int, default=30, help="fleet size (1 in 5 is a humanoid)")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--site", default=str(DEFAULT_SITE))
    args = p.parse_args()
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )

    n_hum = args.robots // 5
    fleet = Fleet(load_site(Path(args.site)), args.robots - n_hum, n_hum, args.seed)
    clients = {r.id: connect(r.id, args.mqtt_host, args.mqtt_port) for r in fleet.robots}
    log.info(
        "simulating %d robots (%d humanoids) on %s -> %s:%d",
        len(fleet.robots),
        n_hum,
        fleet.site.id,
        args.mqtt_host,
        args.mqtt_port,
    )

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    dt = 1.0 / PHYSICS_HZ
    tick = 0
    next_tick = time.monotonic()
    while not stop.is_set():
        fleet.step(dt)
        now_ms = int(time.time() * 1000)
        # Stagger publishing: robot i reports on ticks where tick % 10 == i % 10, so each robot
        # still sends 1 Hz but the broker sees a steady stream instead of 30 messages at once.
        for i, r in enumerate(fleet.robots):
            if tick % PHYSICS_HZ == i % PHYSICS_HZ:
                msg = fleet.telemetry(r, now_ms)
                clients[r.id].publish(topic(r.id, "telemetry"), msg.model_dump_json(), qos=0)
        tick += 1
        # Schedule against a fixed timeline so the simulation doesn't drift from real time.
        next_tick += dt
        stop.wait(max(0.0, next_tick - time.monotonic()))

    # A clean disconnect doesn't trigger the Last Will, so say goodbye explicitly.
    for rid, client in clients.items():
        offline = Status(robot_id=rid, status="offline").model_dump_json()
        client.publish(topic(rid, "status"), offline, qos=1, retain=True).wait_for_publish(2)
        client.disconnect()
        client.loop_stop()
    log.info("stopped")


if __name__ == "__main__":
    main()
