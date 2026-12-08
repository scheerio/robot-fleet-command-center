"""Run the simulator: python -m rfcc_sim (or `rfcc-sim`).

Each robot gets its own MQTT connection, like a real robot would, so the broker can announce
each one's Last Will ("offline") independently when its connection dies.
"""

import argparse
import logging
import random
import signal
import threading
import time

import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion

from . import robot
from .messages import Status, topic

log = logging.getLogger("rfcc_sim")

# The broker declares a client dead after 1.5 * keepalive with no traffic, then publishes its
# Last Will. 3 s → offline is detected within ~4.5 s (SPEC §5: OFFLINE within 5 s).
KEEPALIVE_SEC = 3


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
    p.add_argument("--robots", type=int, default=1)
    p.add_argument("--seed", type=int, default=1)
    p.add_argument("--rate-hz", type=float, default=1.0)
    args = p.parse_args()
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )

    rng = random.Random(args.seed)
    ids = [f"AMR-{i + 1:02d}" for i in range(args.robots)]
    states = {rid: robot.initial_state(rid, rng) for rid in ids}
    clients = {rid: connect(rid, args.mqtt_host, args.mqtt_port) for rid in ids}
    log.info(
        "simulating %d robot(s) at %.1f Hz → %s:%d",
        len(ids),
        args.rate_hz,
        args.mqtt_host,
        args.mqtt_port,
    )

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    period = 1.0 / args.rate_hz
    next_tick = time.monotonic()
    while not stop.is_set():
        now_ms = int(time.time() * 1000)
        for rid in ids:
            states[rid] = robot.step(states[rid], period)
            msg = robot.telemetry(states[rid], now_ms, rng)
            clients[rid].publish(topic(rid, "telemetry"), msg.model_dump_json(), qos=0)
        # Schedule against a fixed timeline so publishing doesn't drift.
        next_tick += period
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
