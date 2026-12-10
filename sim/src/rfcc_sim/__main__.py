"""Run the simulator: python -m rfcc_sim (or `rfcc-sim`).

Each robot gets its own MQTT connection, like a real robot would, so the broker can announce
each one's Last Will ("offline") independently when its connection dies. Each robot also
subscribes to its own command topic and answers on its own ack and task topics.
"""

import argparse
import logging
import os
import queue
import signal
import threading
import time
from pathlib import Path

import paho.mqtt.client as mqtt
from paho.mqtt.enums import CallbackAPIVersion
from pydantic import ValidationError

from .fleet import Fleet
from .messages import FAULT_TOPIC, FaultRequest, RobotCommand, Status, topic
from .site import DEFAULT_SITE, load_site
from .standalone import StandaloneFleet

# Messages from MQTT network threads to the main loop.
Inbox = queue.Queue[FaultRequest | RobotCommand]

log = logging.getLogger("rfcc_sim")

# The broker declares a client dead after 1.5 * keepalive with no traffic, then publishes its
# Last Will. 3 s -> offline is detected within ~4.5 s (SPEC §5: OFFLINE within 5 s).
KEEPALIVE_SEC = 3
PHYSICS_HZ = 10  # the fleet steps 10x per second; each robot publishes once per second


def authenticate(client: mqtt.Client) -> None:
    """Broker credentials come from the environment (MQTT_USERNAME, MQTT_PASSWORD), never from
    flags, which other users on the machine could read in the process list. The local
    development broker allows anonymous clients, so both are optional."""
    user = os.environ.get("MQTT_USERNAME")
    if user:
        client.username_pw_set(user, os.environ.get("MQTT_PASSWORD"))


def connect(robot_id: str, host: str, port: int, inbox: Inbox) -> mqtt.Client:
    client = mqtt.Client(CallbackAPIVersion.VERSION2, client_id=f"robot-{robot_id}")
    authenticate(client)
    status_topic = topic(robot_id, "status")
    offline = Status(robot_id=robot_id, status="offline").model_dump_json()
    client.will_set(status_topic, offline, qos=1, retain=True)

    # (Re)subscribe on every connect: a reconnect after a crash starts a clean session.
    def on_connect(c: mqtt.Client, *_: object) -> None:
        c.subscribe(topic(robot_id, "commands"), qos=1)

    def on_message(_c: mqtt.Client, _u: object, msg: mqtt.MQTTMessage) -> None:
        try:
            inbox.put(RobotCommand.model_validate_json(msg.payload))
        except ValidationError as e:
            log.warning("%s ignoring bad command: %s", robot_id, e)

    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(host, port, keepalive=KEEPALIVE_SEC)
    client.loop_start()  # network I/O on a background thread
    online = Status(robot_id=robot_id, status="online").model_dump_json()
    client.publish(status_topic, online, qos=1, retain=True)
    return client


def control_client(host: str, port: int, inbox: Inbox) -> mqtt.Client:
    """The simulator's own connection, listening for fault injections from the fleet server.

    paho calls on_message on its network thread, so requests go through a queue and the main
    loop applies them between physics steps: the fleet is only ever touched by one thread.
    """
    client = mqtt.Client(CallbackAPIVersion.VERSION2, client_id="sim-control")
    authenticate(client)

    def on_connect(c: mqtt.Client, *_: object) -> None:
        c.subscribe(FAULT_TOPIC, qos=1)

    def on_message(_c: mqtt.Client, _u: object, msg: mqtt.MQTTMessage) -> None:
        try:
            inbox.put(FaultRequest.model_validate_json(msg.payload))
        except ValidationError as e:
            log.warning("ignoring bad fault request: %s", e)

    client.on_connect = on_connect
    client.on_message = on_message
    client.connect(host, port, keepalive=10)
    client.loop_start()
    return client


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--mqtt-host", default="127.0.0.1")
    p.add_argument("--mqtt-port", type=int, default=1883)
    p.add_argument("--robots", type=int, default=30, help="fleet size (1 in 5 is a humanoid)")
    p.add_argument("--seed", type=int, default=1)
    p.add_argument(
        "--hz",
        type=int,
        default=1,
        choices=[1, 2, 5, 10],
        help="telemetry rate per robot (load testing; the server stores ~1 Hz either way)",
    )
    p.add_argument("--site", default=str(DEFAULT_SITE))
    p.add_argument(
        "--faults-per-hour", type=float, default=0.0, help="random faults (Poisson process)"
    )
    p.add_argument(
        "--standalone",
        action="store_true",
        help="hand out random work without a fleet server (tasks come from the server otherwise)",
    )
    args = p.parse_args()
    logging.basicConfig(
        level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
    )

    n_hum = args.robots // 5
    kind = StandaloneFleet if args.standalone else Fleet
    fleet = kind(
        load_site(Path(args.site)), args.robots - n_hum, n_hum, args.seed, args.faults_per_hour
    )
    inbox: Inbox = queue.Queue()
    clients = {r.id: connect(r.id, args.mqtt_host, args.mqtt_port, inbox) for r in fleet.robots}
    control = control_client(args.mqtt_host, args.mqtt_port, inbox)
    crashed: set[str] = set()
    log.info(
        "simulating %d robots (%d humanoids) at %d Hz on %s -> %s:%d",
        len(fleet.robots),
        n_hum,
        args.hz,
        fleet.site.id,
        args.mqtt_host,
        args.mqtt_port,
    )

    stop = threading.Event()
    signal.signal(signal.SIGINT, lambda *_: stop.set())
    signal.signal(signal.SIGTERM, lambda *_: stop.set())

    dt = 1.0 / PHYSICS_HZ
    period = PHYSICS_HZ // args.hz  # ticks between one robot's reports
    tick = 0
    next_tick = time.monotonic()
    while not stop.is_set():
        fleet.now_ms = int(time.time() * 1000)
        while not inbox.empty():
            msg = inbox.get()
            if isinstance(msg, FaultRequest):
                log.info("fault injected: %s", fleet.inject(msg))
                continue
            if msg.robot_id in crashed:
                continue  # a rebooting robot never saw it; the server times the command out
            ack = fleet.handle(msg)
            clients[msg.robot_id].publish(topic(msg.robot_id, "acks"), ack.model_dump_json(), qos=1)
            if ack.result == "rejected" or msg.kind != "ASSIGN_TASK":
                log.info("%s %s %s: %s", msg.robot_id, msg.kind, ack.result, ack.reason or "ok")
        fleet.step(dt)
        for ev in fleet.take_events():
            clients[ev.robot_id].publish(topic(ev.robot_id, "tasks"), ev.model_dump_json(), qos=1)
        for r in fleet.robots:
            c = clients[r.id]
            if r.crashed > 0 and r.id not in crashed:
                # A crash, not a goodbye: stop the network thread without disconnecting, so
                # no more packets (not even keepalive pings) reach the broker. After 1.5 x
                # keepalive the broker gives up on the connection and publishes the Last Will.
                c.loop_stop()
                crashed.add(r.id)
                log.info("%s crashed; rebooting in %.0f s", r.id, r.crashed)
            elif r.crashed == 0 and r.id in crashed:
                c.reconnect()
                c.loop_start()
                online = Status(robot_id=r.id, status="online").model_dump_json()
                c.publish(topic(r.id, "status"), online, qos=1, retain=True)
                crashed.discard(r.id)
                log.info("%s back online", r.id)
        now_ms = fleet.now_ms
        # Stagger publishing: at 1 Hz robot i reports on ticks where tick % 10 == i % 10, so the
        # broker sees a steady stream instead of 30 messages at once. At 2 Hz the period is 5
        # ticks, and so on.
        for i, r in enumerate(fleet.robots):
            if tick % period == i % period and r.id not in crashed:
                sample = fleet.telemetry(r, now_ms)
                clients[r.id].publish(topic(r.id, "telemetry"), sample.model_dump_json(), qos=0)
        tick += 1
        # Schedule against a fixed timeline so the simulation doesn't drift from real time.
        next_tick += dt
        stop.wait(max(0.0, next_tick - time.monotonic()))

    # A clean disconnect doesn't trigger the Last Will, so say goodbye explicitly.
    control.disconnect()
    control.loop_stop()
    for rid, client in clients.items():
        if rid in crashed:
            client.reconnect()
            client.loop_start()
        offline = Status(robot_id=rid, status="offline").model_dump_json()
        client.publish(topic(rid, "status"), offline, qos=1, retain=True).wait_for_publish(2)
        client.disconnect()
        client.loop_stop()
    log.info("stopped")


if __name__ == "__main__":
    main()
