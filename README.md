# Robot Fleet Command Center

A real-time operations console for a simulated fleet of warehouse robots: a live floor map,
alerts and incidents, task dispatch with conflict rules, commands with an audit trail, and
TimescaleDB-backed history and replay.

**▶ Live demo: [robofleet.benscheer.dev](https://robofleet.benscheer.dev)** (a shared public
fleet: controls are rate-limited and reset every 30 minutes).

> Milestones 0–6 done; M7 (an ops copilot) is an optional stretch. See [SPEC.md](SPEC.md) for
> the plan and [docs/JOURNAL.md](docs/JOURNAL.md) for the build log.

![The console: the live floor map, a robot faulted by an overheating motor with its alarms on the board below, its live telemetry against alarm limits and its operator commands, and the fleet table](docs/images/console-m6.png)

**Stack:** Go · Python · React + TypeScript · PostgreSQL + TimescaleDB · MQTT (Mosquitto) · Docker

## Run it locally

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running),
Go 1.27+, [uv](https://docs.astral.sh/uv/), Node 26 and pnpm 12.26.

```sh
make dev     # TimescaleDB + Mosquitto in Docker, then the Go server, simulator and web console
```

Open <http://localhost:5273>. `make test` and `make lint` check all three languages;
`make test-integration` also runs the Go tests against a real TimescaleDB in Docker;
`make down` stops the containers.

- **Break something:** `make dev` runs in demo mode, so the top bar has **Demo: inject fault**
  (motor overheat, dead Wi-Fi access point, blocked aisle, robot crash and more). Watch the
  alarms and incidents appear, then acknowledge them.
- **Dispatch:** open **Tasks** under the map to watch the queue drain in order waves. Pause
  auto-dispatch to assign tasks by hand; the server checks every dispatch rule and explains a
  refusal on the task's row. Select a robot to pause it, send it to a charger or e-stop it, and
  open **Audit log** to see who did what.
- **History:** select a robot and open **History** for its battery, temperatures, Wi-Fi and
  localization over the last 15 minutes to 24 hours, next to their alarm limits.
- **Replay:** press **⏵ Replay** on any alarm or incident to watch the floor from 30 s before
  it, with the robots involved ringed, or pick **Replay ▾** in the top bar for the last 5–30
  minutes. Play at 1–60×, scrub, or click a marker on the timeline to jump to just before it.
  ![Replaying the floor around a motor-temperature alarm: a timeline with alarm, fault and operator markers above the map, the robot under review ringed, and its state at the replay time next to its live panel](docs/images/replay-m6.png)
- **Fleet size:** `ROBOTS=40 make dev` (default 30), and `HZ=2` for faster telemetry. The
  floor's four pack-out stations saturate at around 45 robots; above that, real congestion
  shows up as STUCK and TASK_LATE alarms.
- **New here?** The console offers a short guided tour on the first visit; **ⓘ How it works** in the top
  bar explains how it works and reopens the tour.

| Part              | Where            | Language                         |
| ----------------- | ---------------- | -------------------------------- |
| Web console       | `apps/web`       | React + TypeScript (Vite)        |
| Fleet server      | `services/fleet` | Go                               |
| Robot simulator   | `sim`            | Python                           |
| Message contracts | `contracts`      | JSON Schema                      |
| Infrastructure    | `deploy`         | Docker Compose, Caddy, Terraform |

## How it works

```mermaid
flowchart LR
  sim["Robot simulator<br/>(Python)"] -- "telemetry 1 Hz, acks,<br/>task events (MQTT)" --> broker[("Mosquitto")]
  broker --> fleet["Fleet server (Go)<br/>alarm rules · dispatcher ·<br/>commands · audit"]
  fleet -- "commands, tasks (MQTT QoS 1)" --> broker
  broker --> sim
  fleet -- "COPY, ~1 row/robot/s" --> db[("TimescaleDB<br/>history · events · tasks")]
  db -- "charts, KPIs, audit, replay" --> fleet
  fleet -- "WebSocket: changes every 100 ms" --> web["Console (React + canvas)"]
  web -- "REST: ack, assign, command" --> fleet
```

- **One contract, three languages.** Every message is a JSON Schema in `contracts/`, checked by
  tests in Go, Python and TypeScript; the console also validates every message it receives.
- **No double assignment.** One goroutine owns task state, and every write is a version-checked
  `UPDATE` behind a unique index (one active task per robot). Racing operators get one winner
  and a clear refusal.
- **The live view never waits for the database.** Telemetry is buffered and written with
  `COPY`; if the database is down, history is lost before the floor map is.

## Performance

Measured on a laptop (Apple Silicon), December 2026:

| Test                                                | Result                                                                       |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| 200 robots at 2 Hz, 20 consoles, 10 minutes         | Every robot delivered at 2.03 Hz on every console; 0 consoles dropped        |
| Latency, robot → console (includes 100 ms batching) | p50 107 ms · p95 145 ms · p99 240 ms                                         |
| Fleet server under that load                        | 6 % of one core on average (13 % peak), 26 MB memory                         |
| WebSocket fan-out                                   | 9.2 MB/s to 20 consoles; each flush ~1.7 ms on average                       |
| Database writes                                     | ~200 rows/s stored (history keeps ~1 sample per robot per second), 0 dropped |
| Console with 200 robots (headless Chrome, no GPU)   | 60 fps, p95 frame 16.7 ms, 36 MB heap                                        |
| Writer capacity (integration test)                  | 39,000 rows/s                                                                |
| 1-hour chart over 720,000 rows                      | 33 ms                                                                        |
| Replay, 200 robots                                  | 10 min: 0.6 s · 30 min: 1.8 s (1 MB gzipped)                                 |

## Deploy

One AWS Lightsail instance ($12/month) runs the production Compose stack behind Caddy, with
automatic HTTPS. Terraform creates the instance, a static IP and a firewall that keeps the
database and broker private. The public demo rate-limits operator actions per visitor and
resets paused or e-stopped robots every 30 minutes. Step by step: [docs/DEPLOY.md](docs/DEPLOY.md).
