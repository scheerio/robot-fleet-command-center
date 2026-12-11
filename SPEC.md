# Robot Fleet Command Center — Project Spec

> Status: **Draft v1** (2026-12-08) · Owner: Ben Scheer · Target: ~3 weekends
>
> This is the source of truth for _what_ we're building and _how we'll know it's done_.
> `CLAUDE.md` holds the working rules; this file holds the plan. Update the
> [Decision log](#12-decision-log) whenever we change course. Items marked **(confirm)** are
> proposals waiting for Ben's OK.

---

## 1. Summary

A real-time operations console for a simulated fleet of warehouse robots at a fictional
Austin fulfillment site, **ATX-1**:

1. **Live fleet view.** 30 robots (scalable to 200+) stream telemetry at 1 Hz. A 2D floor map
   shows each robot's position, heading, state and planned path, next to a sortable fleet table
   with battery, health and current task.
2. **Alerts.** A rules engine raises, latches and clears alarms with severity, hysteresis and
   acknowledgement, and groups related alarms into one incident (e.g. 5 robots losing Wi-Fi in
   the same aisle → "likely access-point failure in Zone C").
3. **Task dispatch.** A task queue operators can add to. An auto-dispatcher assigns work to the
   best robot under explicit conflict rules (capability, battery reserve, one task per robot,
   no double assignment), and operators can override it.
4. **Commands with an audit trail.** Pause, resume, return to dock, e-stop and cancel task,
   each tracked from issued → delivered → acknowledged/rejected, and logged with who did it.
5. **History and replay.** All telemetry lands in **TimescaleDB**. Robot detail charts come
   from it, and a replay timeline scrubs the whole floor back in time for incident review.
6. _(Stretch)_ **Ops copilot.** An LLM that answers "why did R-12 stop?" by querying the fleet
   API (read-only) and citing the telemetry it used.

### Audience & success criteria

Hiring managers for physical-AI fleet software: Apptronik (Fleet Connect), Tesla (Robotaxi /
Fleet Management), TerraFirma, Base Power, Diligent. **Polish and clarity beat feature count.**
The project succeeds if:

- A 2-minute demo shows: robots working the floor → a fault injected → an alarm and incident
  appear → an operator acks it, sends the robot to dock, and the dispatcher reassigns its
  task → replay shows exactly what happened.
- A reviewer can clone the repo and run `make dev` (Docker running) to have it working in
  < 5 minutes.
- Ben can explain every design choice: why MQTT, why TimescaleDB, how the dispatcher avoids
  double assignment, and the load-test numbers.
- The non-obvious logic (alarm engine, dispatcher, pathfinding, battery model) is unit-tested,
  with table-driven tests for every rule.

### Non-goals

- Real robot control, ROS integration, SLAM or real motion planning. Robots move on a grid;
  the realism is in the _operations_ layer.
- Multi-site, multi-tenant or production-grade auth (a simple operator name for the audit log
  is enough).
- Mobile app.
- Any employer code, data or references.

---

## 2. Architecture

```mermaid
flowchart LR
  subgraph sim["sim/ (Python)"]
    S[Fleet simulator<br/>30–200 robots<br/>A* on the floor grid]
  end
  subgraph broker["Mosquitto (MQTT)"]
    B[(topics)]
  end
  subgraph server["services/fleet (Go)"]
    I[Ingest] --> ST[Fleet state<br/>in memory]
    ST --> AL[Alarm engine]
    ST --> D[Dispatcher]
    CMD[Commands] --> B
    W[Writer<br/>batched COPY]
    API[REST API]
    WS[WebSocket hub]
  end
  DB[(Postgres +<br/>TimescaleDB)]
  UI["apps/web (React)"]

  S -- telemetry, events, acks --> B --> I
  B -- commands, task assignments --> S
  ST --> W --> DB
  AL --> WS
  ST --> WS
  D --> CMD
  API <--> DB
  UI <-- snapshot + live deltas --> WS
  UI <-- tasks, commands, history --> API
```

### Why this shape

- **The robots and the fleet server are separate processes talking over MQTT**, as real fleets
  do. The simulator doesn't know the server exists; it publishes telemetry and obeys commands.
  MQTT gives the realistic pieces for free: QoS levels, retained state, and **Last Will and
  Testament** (the broker announces "R-07 went offline" when a robot's connection dies).
  **(confirm)** Alternative: robots connect straight to the Go server over WebSockets
  (one fewer container, less realistic).
- **Go owns the fleet's truth.** One process holds the latest state of every robot in memory
  (fast reads, no DB on the hot path), runs the alarm engine and dispatcher, persists
  asynchronously, and fans live updates out to every browser. Go's concurrency (goroutines,
  channels, `-race` testing) is the right tool, and new for Ben.
- **TimescaleDB for history.** Telemetry is append-only time-series: 30 robots × 1 Hz ≈ 2.6 M
  rows/day. Hypertables, compression, retention policies and continuous aggregates
  (1-minute rollups) keep queries fast and storage small, and it's still plain Postgres for
  tasks, alarms and the audit log.
- **The browser is a thin, live client.** It gets a snapshot on connect, then deltas.
  Positions are interpolated between 1 Hz updates, so the map moves smoothly at 60 fps.

### Repo layout

```
robot-fleet-command-center/
├─ apps/web/            React 19 + TypeScript + Vite + Tailwind v4 (pnpm)
├─ services/fleet/      Go: ingest, state, alarms, dispatcher, API, WebSocket hub
├─ sim/                 Python fleet simulator (uv)
├─ contracts/           Shared message schemas (JSON Schema) + the site map (JSON)
├─ db/migrations/       SQL migrations (TimescaleDB)
├─ deploy/              docker-compose.yml (dev + prod), Caddyfile, AWS notes
├─ docs/                JOURNAL.md, DEPLOY.md, load-test results
├─ Makefile             make dev | test | lint | fmt | loadtest
├─ SPEC.md · CLAUDE.md · README.md
```

### Local ports (chosen not to clash with Mission Telemetry Viewer's 5173/8787)

| Service        | Port |
| -------------- | ---- |
| Web (Vite)     | 5273 |
| Fleet server   | 8090 |
| Postgres       | 5434 |
| Mosquitto MQTT | 1883 |

### Cross-language contracts

Three languages share one set of messages, so they live in **`contracts/`** as JSON Schema,
the single source of truth:

- **TypeScript:** types generated from the schemas, plus runtime validation of WebSocket messages.
- **Go:** hand-written structs, plus a contract test that validates fixtures against the schemas.
- **Python:** Pydantic models, plus the same fixture contract test.

`contracts/site-atx1.json` defines the floor (grid, aisles, zones, stations, chargers). The
simulator uses it for pathfinding, the server for zones and distances, and the web app to
draw the map.

---

## 3. The site and the robots

### Floor (ATX-1)

A 60 m × 40 m fulfillment floor on a 1 m grid:

- **Storage aisles** in Zones A–D. Some are one-way or single-lane, which creates traffic to manage.
- **Pick stations**, where totes are filled from shelves.
- **Pack-out stations** and **dock doors**.
- **6 charging docks**, fewer than the robots, so charging has to be scheduled.
- **Parking** (61 spots): short rows between the dock doors and two rows along the top wall,
  clear of every station and doorstep. Idle robots wait there.
- **Wi-Fi access points.** Each zone has one, and signal strength depends on distance to the
  nearest one, so a "dead AP" fault creates a real dead zone.

### Robot models

| Model                | Count | Capabilities                  | Notes                                                           |
| -------------------- | ----- | ----------------------------- | --------------------------------------------------------------- |
| **Tote AMR** (`AMR`) | 24    | `MOVE_TOTE`, `CHARGE`         | 1.5 m/s, 30 kg payload, drive-motor temps                       |
| **Humanoid** (`HUM`) | 6     | `PICK`, `MOVE_TOTE`, `CHARGE` | 0.8 m/s, picks items at shelves, arm-joint temps, slower charge |

### Robot states

`IDLE` · `NAVIGATING` · `WORKING` (picking / loading) · `CHARGING` · `PAUSED` · `FAULT` ·
`ESTOP` · `OFFLINE` (set by the server, never by the robot).

### Telemetry (1 Hz per robot)

| Field              | Unit     | Notes                                                   |
| ------------------ | -------- | ------------------------------------------------------- |
| `pose.x`, `pose.y` | m        | Floor coordinates                                       |
| `pose.theta`       | rad      | Heading                                                 |
| `speed`            | m/s      |                                                         |
| `state`            | enum     | See above                                               |
| `battery.soc`      | %        | State of charge; drain depends on speed, payload, model |
| `battery.temp`     | °C       | Rises while fast-charging or under heavy load           |
| `motor_temp_max`   | °C       | Hottest drive motor or arm joint                        |
| `wifi_rssi`        | dBm      | From distance to the nearest working access point       |
| `loc_confidence`   | 0–1      | Localization quality; drops in a "lost" fault           |
| `payload_kg`       | kg       |                                                         |
| `task_id`          | string?  | Current task                                            |
| `error_codes`      | string[] | e.g. `E_MOTOR_OVERTEMP`, `E_BUMPER`                     |

### Simulator behavior

- **Movement:** robots follow A* paths on the grid with simple traffic rules. A robot waits if
  its next cell is taken, and replans after waiting too long. Speed ramps up and down.
- **Work:** robots run only the tasks the server assigns. After 2 s idle a robot claims the
  nearest free parking spot (by path distance) and drives there; a new task releases it.
- **Energy and heat:** battery drain depends on motion, payload and idle draw. Temperatures
  relax toward targets, using the same first-order model as Mission Telemetry Viewer.
- **Seeded randomness:** the same seed gives the same run, so tests are deterministic and
  demos are repeatable.
- **Random faults:** occur as a Poisson process and can also be injected from the console
  (demo mode):
  - motor overheat
  - battery degradation
  - stuck or blocked aisle
  - localization loss
  - Wi-Fi access-point failure (hits every robot in the zone)
  - bumper hit (e-stop)
  - robot crash (connection drops, so the MQTT Last Will fires)
- **Time acceleration:** 1×, 5× or 20× for demos.

---

## 4. Messages (MQTT topics)

| Topic                              | Direction      | QoS | Notes                                                         |
| ---------------------------------- | -------------- | --- | ------------------------------------------------------------- |
| `fleet/atx1/robots/{id}/telemetry` | robot → server | 0   | 1 Hz; losing one is fine                                      |
| `fleet/atx1/robots/{id}/status`    | robot → server | 1   | **Retained** `online`/`offline`; the Last Will sets `offline` |
| `fleet/atx1/robots/{id}/tasks`     | robot → server | 1   | Task finished (`done`) or dropped (`failed` + reason)         |
| `fleet/atx1/robots/{id}/commands`  | server → robot | 1   | Includes `ASSIGN_TASK`; each has a unique id; not retained    |
| `fleet/atx1/robots/{id}/acks`      | robot → server | 1   | `accepted` / `rejected` + reason, per command id              |

The schema for every payload is in `contracts/`. Robots ignore duplicate command IDs, because
QoS 1 can deliver a message more than once.

---

## 5. Alerts (rules engine, Go)

Same model as Mission Telemetry Viewer, extended to a fleet.

- **Alarm lifecycle:**
  1. An alarm is **raised** with a severity.
  2. Its **peak** severity latches.
  3. It **clears** only after the value recovers past a hysteresis band.
  4. It stays on the board until it's both **cleared and acknowledged**.
- **One alarm per rule per robot,** so a flapping value doesn't spam the board.
- **Incidents:** alarms of the same kind within the same zone and a 60 s window are grouped
  into one incident, with a suggested cause.

### Limit rules

| Channel          | Yellow    | Red       | Hysteresis |
| ---------------- | --------- | --------- | ---------- |
| `battery.soc`    | < 25 %    | < 12 %    | 2 %        |
| `battery.temp`   | > 45 °C   | > 55 °C   | 1.5 °C     |
| `motor_temp_max` | > 70 °C   | > 85 °C   | 2 °C       |
| `wifi_rssi`      | < −72 dBm | < −80 dBm | 3 dB       |
| `loc_confidence` | < 0.80    | < 0.60    | 0.05       |

### State and event rules

| Rule         | Condition                                                          | Severity     |
| ------------ | ------------------------------------------------------------------ | ------------ |
| `OFFLINE`    | Last Will fired, or no telemetry for 5 s                           | red          |
| `STUCK`      | `NAVIGATING` with < 0.2 m progress in 30 s (yellow) / 90 s (red)   | yellow → red |
| `ESTOP`      | Robot reports `ESTOP`                                              | red          |
| `FAULT`      | Robot reports `FAULT` with an error code                           | red          |
| `TASK_LATE`  | Task running > 2× its estimate, while the robot reports running it | yellow       |
| `NO_CHARGER` | Robot needs charge and no dock is free for 5 min (M4)              | yellow       |

All thresholds live in one Go file (a "limits database") with a test per rule.

---

## 6. Tasks & dispatch (Go)

### Task model

- **Kinds:**
  - `PICK` (humanoid, at a shelf location)
  - `MOVE_TOTE` (from → to station)
  - `CHARGE` (created by the system)
- **Priorities:** `P1` (urgent), `P2`, `P3`.
- **Lifecycle:** `queued` → `assigned` → `in_progress` → `done`. A task can also end as
  `failed` (with a reason) or `cancelled`.
- **Background workload:** a task generator creates realistic work, e.g. order waves every
  few minutes, with spikes.

### Dispatcher

When a task is queued, a robot frees up, or every 2 s, the dispatcher picks the best
(task, robot) pairs. A robot is eligible only if:

1. It has the task's **capability**.
2. It's `IDLE` and online, not paused, faulted or e-stopped, and has no other task (**one task per robot**).
3. It's above the **charge threshold** (30 %): below it, it's queued for a charger instead.
4. It can **reach** the pickup and the drop-off on the floor grid.
5. It passes the **battery reserve** check: the estimated energy for the task, plus the
   trip to the nearest charger, plus a margin of 10 percentage points, must be ≤ its
   current charge. Otherwise the robot is sent to charge.

Rules are checked in that order and the first failure is the rejection reason. `CHARGE`
tasks skip the battery rules. Estimates use BFS distances on the 1 m grid at 80 % of top
speed, the model's energy use from `contracts/robot-models.json`, and a 5 s handover.

Among eligible robots, the dispatcher picks the **shortest estimated time to start**
(path distance ÷ speed); ties go to the robot with more battery. The queue is matched
greedily in order: `P1` first, tasks that were sent back first within a priority, then
oldest. There's no preemption in the MVP.

**One robot per pickup cell:** a task whose shelf cell another robot is already heading to (an
active task, or one matched earlier in the same round) stays queued until that cell is free.
Two robots can't load from one cell at once, so the second would only wait in the aisle.

**No double assignment, ever:** this holds even with two operators clicking at once.

- **Database:** a conditional update (`WHERE status = 'queued' AND version = $v`) plus a
  unique partial index (one active task per robot).
- **Server:** one goroutine owns all task state (the API talks to it over a channel), and
  memory changes only after the database write succeeded.

**Chargers:** 6 docks for 30 robots. A charge queue orders robots by lowest charge first,
and a robot leaves a dock at 90 %, or 80 % if others are waiting.

**Operator override:** an operator can manually assign or reassign a task, which runs the
same eligibility checks with clear rejection reasons. They can also cancel a task, or pause
auto-dispatch.

**Recovery:** if a robot faults, is e-stopped or goes offline mid-task, its task goes back
to `queued` (at the front of its priority) and an event is logged. The same happens when an
assignment is rejected or times out, or when the robot's telemetry shows it isn't running
its task for more than 10 s (it restarted, a message was lost, or the server restarted with
an assignment in flight). A robot that keeps reporting a task it shouldn't have is sent
`CANCEL_TASK`. **Retry limit:** a task that goes wrong this way on its 3rd attempt is `failed`
("gave up after 3 attempts", with the last reason) rather than requeued, so an operator can
look at it. Operator actions that move a task (reassign, send to dock, e-stop) don't count as
failures of the task.

**Background workload:** steady Poisson orders sized to keep about 50 % of capable robots
busy (about 65–70 % with waves), a wave every 5 minutes (30 % of capable robots' worth of tasks), and every 4th wave a
spike at 2.5×. The backlog is capped at 2 queued tasks per capable robot.

---

## 7. Commands & audit trail

Operator commands:

- `PAUSE`
- `RESUME`
- `RETURN_TO_DOCK`
- `CANCEL_TASK`
- `ESTOP`
- `CLEAR_ESTOP` (needs a typed confirmation)

**Lifecycle:** `issued` → `delivered` (the broker acknowledged the QoS 1 publish) →
`accepted` | `rejected` (with reason) | `timed_out` (no ack within 10 s). Commands to an
offline robot are refused up front. `RETURN_TO_DOCK` drops the robot's task and creates a
`CHARGE` task for it; an `ESTOP` latches until `CLEAR_ESTOP`, which the operator confirms by
typing the robot's id.

**Audit log:** every command, task change and alarm ack is recorded with the operator's
name and timestamp, in the `events` table (`GET /api/audit`, operator actions only or
everything). The operator name is chosen on first visit and stored in the browser;
it isn't authentication.

---

## 8. History, replay & KPIs (TimescaleDB)

### Schema sketch

- **`robots`:** id, name, model, capabilities.
- **`telemetry`:** a **hypertable** with time, robot_id, pose, speed, state, soc, temps,
  rssi, loc_confidence, task_id and payload.
  - **Compression:** chunks older than 1 day.
  - **Retention:** raw data kept 7 days (3 days on the demo server).
- **`telemetry_1m`:** a **continuous aggregate** with avg/min/max per robot per minute, plus
  distance travelled.
- **`events`:** a hypertable of state changes, task transitions, commands and alarm
  transitions (jsonb details).
- **`alarms`, `incidents`, `tasks`, `commands`:** regular tables with an optimistic-lock
  `version` column.

### Writes

The server buffers telemetry and writes it with `COPY` every second, or every 500 rows.
This keeps the database off the live path. If the database is slow, the buffer is bounded:
the server drops the oldest rows and logs a metric rather than stalling the live view.

### Replay

Pick a time window; the server returns positions sampled at 1 Hz. The floor map replays
them at 1–60× speed, with alarm and command markers on the timeline. Clicking a marker
jumps to that moment.

- `GET /api/replay?from=<ms>&to=<ms>`: at most 30 minutes, gzip when the client accepts it
  (`contracts/schemas/replay.schema.json`). One track per robot, column-oriented (`t`, `x`,
  `y`, `theta`, `soc` arrays; positions rounded to 1 cm), and state/task as a list of
  changes rather than repeated per sample.
- Markers: alarms raised (and escalated to red), injected faults, and operator actions
  (acknowledgements, assignments, cancels, dispatch pause/resume, commands). Each marker uses
  a glyph as well as a color.
- Console: **Replay ▾** in the top bar (last 5, 10 or 30 minutes), and **⏵ Replay** on every
  alarm and incident (5 minutes either side, starting 30 s before and playing, with the robots
  involved ringed). Only the map replays: the alarm board, tables and KPIs stay live, and a
  badged bar above the map shows the replay time and the way back to live. The selected
  robot's state, task and battery at the replay time show above its live panel. A robot with
  no sample for 5 s replays as offline, as it does live.

### KPIs

- tasks per hour
- fleet utilization (% of time spent working)
- availability (% of robots not faulted or offline)
- mean time to assign
- alarms per hour
- energy per task

---

## 9. Web console (React)

- **Top bar:**
  - site and sim clock
  - connection state
  - robot count by state
  - open-alarm count
  - operator name
- **Floor map (center):**
  - **Drawing:** SVG or Canvas; the choice is made in M1 after a 200-robot performance check.
  - **Robots:** drawn as oriented icons. Color shows state, and the shape and label show
    the model and id, so color is never the only signal.
  - **Overlays:** the selected robot's path, zones, chargers and stations. A Wi-Fi heat map
    is a stretch goal.
  - **Interaction:** click a robot to select it.
- **Fleet table:**
  - **Columns:** battery bar, state, task, zone, health badge.
  - **Sorting and filtering:** sortable columns, and filters by state, model and zone.
- **Robot drawer:**
  - live values against their limits
  - charts (last 1 h from TimescaleDB, then live)
  - current task, recent events
  - command buttons with confirmation
- **Alarms and incidents panel:** unacknowledged first, then by severity and newest.
  Supports ack and ack-incident.
- **Task queue:**
  - columns: queued, active, done
  - a new-task form (click stations on the map)
  - an auto-dispatch toggle
  - manual assignment, with eligibility reasons shown
- **Replay mode:** timeline scrubber, speed control, event markers.
- **KPI strip,** an **About** dialog (tech stack) and a short **guided tour**.
- **Demo controls (demo mode only):** inject a fault, sim speed, reset the fleet.

---

## 10. Milestones

Each milestone starts with a short plan for Ben's OK and ends with tests green, a journal
entry and a commit.

### M0 — Toolchain & scaffold ✅

- **Install, with Ben's OK:**
  - **Go** (current stable) via Homebrew.
  - **uv**, which also installs a current Python (3.13+), since the system Python 3.9 is
    end-of-life.
- **Docker Compose:** TimescaleDB and Mosquitto, with health checks.
- **Skeletons:** `apps/web` (Vite + React + TS + Tailwind v4), `services/fleet` (Go module,
  `/health`) and `sim/` (uv project, one robot publishing to MQTT).
- **Tooling:**
  - **Lint:** `gofmt` + `go vet` + `staticcheck` for Go, Ruff + mypy for Python, ESLint +
    Prettier for TypeScript.
  - **Tests:** `go test -race`, pytest and Vitest.
- **Makefile:** `make dev` starts everything, plus `make test`, `make lint` and `make fmt`.
- **GitHub Actions CI** for all three languages, set up from day one this time.
- **Acceptance:** `make dev` shows one robot's telemetry arriving in the server log and a
  "connected" web page. `make test lint` is green and CI passes.

### M1 — Live fleet on the floor map (MVP part 1) ✅

- **Site and robots:** the site map JSON, and 30 robots doing random errands with A* and
  traffic rules.
- **Server:** ingest, in-memory fleet state, and a WebSocket hub (snapshot + deltas).
- **Web:** floor map with interpolated motion, fleet table, robot drawer (live values).
- **Contracts:** JSON Schemas plus contract tests in all three languages.
- **Acceptance:**
  - 30 robots move smoothly at 60 fps.
  - Under 250 ms from robot publish to browser (measured).
  - A* is tested against BFS on small grids.
  - The simulator is deterministic per seed (tested).

### M2 — Alerts & incidents (MVP part 2) ✅

- **Engine:** limit and state rules, lifecycle, hysteresis, Last Will offline detection,
  incident grouping.
- **Web:** alarms panel with ack. Alarmed robots pulse on the map.
- **Demo:** fault-injection controls (demo mode only).
- **Acceptance:**
  - Every rule has a table-driven test.
  - Killing the sim process marks every robot `OFFLINE` within 5 s.
  - An access-point failure produces **one** incident, not 6 separate alarms.

### M3 — History & KPIs (TimescaleDB) ✅

- **Database:** migrations, hypertables, compression and retention policies, the 1-minute
  continuous aggregate.
- **Server:** batched `COPY` writer.
- **Web:** history charts in the robot drawer, KPI strip.
- **Acceptance:**
  - An integration test (real TimescaleDB in Docker) covers insert → query → aggregate.
  - A 1-hour chart loads in < 300 ms.
  - The writer keeps up at 200 robots.

### M4 — Tasks, dispatch & commands ✅

- **Tasks and dispatch:** task generator, queue, dispatcher with all of §6's rules, charger
  scheduling.
- **Commands:** with the full lifecycle and acks.
- **Audit:** the audit log. **Web:** task-queue UI and command UI.
- **Acceptance:**
  - Table tests for every eligibility rule.
  - A concurrency test: 2 operators assigning the same task at once → exactly one wins.
  - A faulted robot's task is re-queued and picked up by another robot.

### M5 — Replay & incident review ✅

- **Replay API**, plus a replay mode on the floor map with a timeline and markers.
- **Acceptance:** replaying the last 10 minutes matches what happened live, including alarm
  markers at the right times.

### M6 — Load test, deploy & polish

- **Load test:** 200 robots at 2 Hz. Record server CPU and memory, WebSocket fan-out and
  database write rate, and put the numbers in the README.
- **Deploy:** **AWS** (see §11).
- **Polish:** README with architecture and GIFs, About dialog, guided tour.
- **Demo video:** 2 minutes.
- **Status (2026-12-09):** load test done (README); production stack, Terraform and runbook
  built and tested locally; About dialog and tour done. Deployed 2026-12-10 to
  https://robofleet.benscheer.dev. Left for Ben: record the GIFs and the demo video
  (`docs/DEMO-VIDEO.md`).

### M7 — Ops copilot (stretch)

- **What:** an LLM with read-only tools (fleet state, robot history, alarms, events) that
  answers operator questions and explains incidents, citing the data it used.
- **Model:** the current Claude model, picked at M7 against cost.
- **Cost control:** a spending cap; requests are rate-limited on the demo.

### Rough schedule

| Weekend | Milestones                                       |
| ------- | ------------------------------------------------ |
| 1       | M0–M2 (MVP: simulator + live dashboard + alerts) |
| 2       | M3–M4                                            |
| 3       | M5–M6; M7 if time allows                         |

---

## 11. Deployment (M6)

Netlify can't run this (long-lived Go server, MQTT broker, database), so:

- **Chosen:** one small **AWS Lightsail** instance (2 GB RAM, `small_3_0`) running
  `deploy/compose.prod.yaml`. Runbook: `docs/DEPLOY.md`.
  - **Containers:** Caddy (automatic HTTPS, serves the web build), the Go server,
    Mosquitto (not exposed publicly), TimescaleDB and the simulator.
  - **Cost:** $12/month with IPv4 (Lightsail pricing, December 2026). Lightsail bills
    stopped instances, so turn it off between interview seasons with `terraform destroy`.
  - **Why Lightsail:** AWS RDS doesn't offer the TimescaleDB extension, so the database runs
    on the instance.
- **Public demo safety** (`FLEET_PUBLIC=1`): visitors share one fleet. Demo controls and
  commands are allowed, but every POST is rate-limited per visitor (token buckets: 10 actions
  at once then 30 a minute; 2 fault injections then 3 a minute). Every 30 minutes, as
  operator "Demo reset", auto-dispatch resumes, the workload returns to 1× and paused or
  e-stopped robots are released (injected faults heal on their own). A banner explains this.
- **Terraform** (`deploy/terraform`): the instance, a static IP and the firewall (SSH only
  from the admin's address; only 80/443 public), with a first-boot script installing Docker.
- **Secrets:** `deploy/init-secrets.sh` writes random values to `.env.prod` (gitignored, never
  printed). The broker requires passwords and builds its hashed password file inside its own
  container at startup.

---

## 12. Quality bar

- **TypeScript:** `strict` + `noUncheckedIndexedAccess`. **Python:** type-hinted and
  mypy-clean. **Go:** `go vet`, `staticcheck` and `-race` clean.
- **Tests:** `make lint test` green before every commit. Conventional commits, one per
  meaningful step.
- **Explained code:** the dispatcher, the alarm engine and the simulator models get comments
  that explain _why_, so Ben can walk through them in an interview.
- **Performance:**
  - 60 fps map with 200 robots on a MacBook
  - < 250 ms publish → screen
  - initial load < 2 s
- **Accessibility:** color is never the only signal, everything is keyboard-navigable, and
  dialogs have focus management.

## 13. Security & secrets

- **Secrets:** `.env` holds local secrets and is gitignored; `.env.example` lists the
  variable names only. Claude never reads, prints, logs or commits `.env`.
- **Production:** the database and MQTT have their own passwords; MQTT isn't exposed to the
  internet; the Go server validates every message it receives (from browsers and robots).
- **Demo mode:** demo endpoints exist only in demo mode, and server-side rate limits apply
  to commands.
- **Copilot (M7):** the LLM API key is server-side only, with a hard spending cap at the
  provider.

## 14. Risks & mitigations

| Risk                                   | Mitigation                                                                |
| -------------------------------------- | ------------------------------------------------------------------------- |
| Three languages slow the first weekend | M0 is only tooling + one robot end to end; contracts keep them aligned.   |
| Go is new                              | Stdlib-first (`net/http` routing, `log/slog`); small, explained packages. |
| Traffic deadlocks in the simulator     | Wait-then-replan with a timeout; a deadlock test on a tight grid.         |
| Map performance at 200 robots          | Measure SVG vs Canvas in M1; interpolate, don't re-render per message.    |
| TimescaleDB on a 2 GB instance         | Compression + short retention on the demo; tune `shared_buffers`.         |
| Public visitors break the shared demo  | Rate limits, periodic reset, demo-only controls (§11).                    |
| Scope creep                            | M0–M2 = MVP. M3–M5 = target. M6 polish. M7 only if time allows.           |

## 15. Open questions (decide at the milestone where they come up)

1. **Name** for the app/site (e.g. "ATX Robot Ops")? Default: Robot Fleet Command Center.
2. ~~**M0:** MQTT vs. direct WebSockets~~ → MQTT (see decision log).
3. ~~**M1:** SVG vs. Canvas~~ → Canvas, by measurement (see decision log).
4. ~~**M3:** `sqlc` vs. hand-written `pgx` queries; migration tool~~ → hand-written pgx and a
   small in-house migration runner (see decision log).
5. ~~**M6:** Lightsail vs. ECS/Fargate; shared controls vs. read-only~~ → Lightsail with
   Terraform, shared controls with rate limits and a 30-minute reset.
6. **M7:** Build the copilot at all?

## 16. Decision log

| Date       | Decision                                                                                                                                                                                                                                                                                                               | Why                                                                                                                                                                                                                                                                           |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-08 | Build #1 "Robot Fleet Command Center" next                                                                                                                                                                                                                                                                             | Top priority on Ben's project list; strongest proof for physical-AI fleet software.                                                                                                                                                                                           |
| 2026-12-08 | Warehouse floor (2D) instead of a street map                                                                                                                                                                                                                                                                           | Matches humanoid/AMR fleets (Apptronik, Diligent); no map API keys or costs; full control of the scenario.                                                                                                                                                                    |
| 2026-12-08 | Stack: Go server, Python simulator, React/TS web, Postgres + TimescaleDB                                                                                                                                                                                                                                               | Matches the project list's "new skills" (Go, TimescaleDB); Python is the common language for robotics sims.                                                                                                                                                                   |
| 2026-12-08 | Ports 5273 / 8090 / 5434 / 1883                                                                                                                                                                                                                                                                                        | Both projects can run at the same time.                                                                                                                                                                                                                                       |
| 2026-12-08 | MQTT (Mosquitto 2.0.23) between robots and server; one MQTT connection per simulated robot                                                                                                                                                                                                                             | Realistic, and each robot gets its own Last Will: a hard-killed robot was announced offline in < 1 s.                                                                                                                                                                         |
| 2026-12-08 | Toolchain: Go 1.27.4 + uv 0.13 (Homebrew), Python 3.14 via uv, TimescaleDB 2.32.2-pg17 (not `-oss`: compression and continuous aggregates need the community edition)                                                                                                                                                  | Current stable releases; system Python 3.9 is end-of-life.                                                                                                                                                                                                                    |
| 2026-12-08 | Version-age policy in every language: pnpm `minimumReleaseAge`, uv `exclude-newer = "7 days"`, Go modules and Docker tags checked by hand (release ≥ a few days old)                                                                                                                                                   | Same supply-chain rule as the web side, applied everywhere.                                                                                                                                                                                                                   |
| 2026-12-08 | Go dev tools pinned with the `tool` directive in go.mod (`go tool staticcheck`)                                                                                                                                                                                                                                        | No global installs; CI and laptops use the same version.                                                                                                                                                                                                                      |
| 2026-12-08 | Infra in Docker; Go server, sim and Vite run on the host (`make dev`)                                                                                                                                                                                                                                                  | Fast reloads while developing; the all-in-Docker production compose comes in M6.                                                                                                                                                                                              |
| 2026-12-08 | Floor grid is 1 m cells (spec draft said 0.5 m), 4-connected                                                                                                                                                                                                                                                           | A robot is ~0.8 m, so one robot per cell makes the traffic rule simple and exact; 2,400 cells keeps A* fast in Python.                                                                                                                                                        |
| 2026-12-08 | Traffic: cell reservations, replan around held cells after 3 s blocked, random 1–3 s back-off if no detour                                                                                                                                                                                                             | No two robots can share a cell by construction; the random back-off breaks symmetric standoffs. A 10-minute, 30-robot test checks no collisions and no permanent jams.                                                                                                        |
| 2026-12-08 | Floor map on Canvas, not SVG                                                                                                                                                                                                                                                                                           | Measured with 200 moving robots in headless Chrome: Canvas 60 fps vs SVG 46 fps; at 1,000 robots, 60 vs 8 fps. SVG's cost is restyle/repaint, not JavaScript.                                                                                                                 |
| 2026-12-08 | Smooth motion via entity interpolation: the map draws each robot ~1.1 s in the past, blending between real samples                                                                                                                                                                                                     | Follows the real route exactly (no overshoot at corners like extrapolation). The table and detail panel show the newest values.                                                                                                                                               |
| 2026-12-08 | Server pushes a snapshot on connect, then batched deltas every 100 ms; slow browsers are disconnected, never waited for                                                                                                                                                                                                | Fixed message rate regardless of fleet size; one frozen tab can't stall everyone. Measured robot → browser latency p50 46 ms / p95 54 ms with 30 robots.                                                                                                                      |
| 2026-12-08 | TypeScript types generated from the JSON Schemas (json-schema-to-typescript); browser validates every message with Ajv; Go and Python validate fixtures and real output against the same schemas                                                                                                                       | One source of truth for three languages; CI fails if generated types are stale. Tuples use `minItems`/`maxItems` because the generator doesn't support `prefixItems`.                                                                                                         |
| 2026-12-08 | Alarm board model: one alarm per (robot, rule); peak latches; clears only past the hysteresis band; leaves the board only when cleared **and** acknowledged; a condition that returns before the ack re-opens the same alarm                                                                                           | Same lifecycle as control-room alarm systems. Nothing that happened while nobody was looking can silently disappear, and a flapping value can't flood the board.                                                                                                              |
| 2026-12-08 | The server sends the whole alarm board on every change (not diffs); limits are sent in the snapshot                                                                                                                                                                                                                    | The board is small. A missed message can't leave a console with a wrong board, and the console never keeps its own copy of the limits.                                                                                                                                        |
| 2026-12-08 | Incidents group same-rule alarms in the same zone within 60 s, with a rule-based suggested cause                                                                                                                                                                                                                       | A dead access point becomes one incident ("Likely Wi-Fi access point failure in Zone A") instead of 15 alarms. Measured: one AP failure → 1 incident.                                                                                                                         |
| 2026-12-08 | Faults are simulated as physical causes (a failing bearing heats a motor, a dead AP weakens signal), never as alarms                                                                                                                                                                                                   | The server has to _detect_ every fault from telemetry, exactly as with real robots, so the alarm engine is tested honestly.                                                                                                                                                   |
| 2026-12-08 | Demo fault injection: `POST /api/demo/faults` → MQTT `fleet/atx1/sim/faults`; the endpoint only exists with `FLEET_DEMO=1` (on in `make dev`); one fault per second                                                                                                                                                    | SPEC §13: demo endpoints exist only in demo mode, with a server-side rate limit.                                                                                                                                                                                              |
| 2026-12-08 | Operator name for acknowledgements is asked once and kept in the browser; acks and injected faults are logged as `audit:` lines                                                                                                                                                                                        | Names who did what before real accounts exist. M4 moves the audit trail into the database.                                                                                                                                                                                    |
| 2026-12-08 | Simulator traffic: robots go to the least-busy station, never park on a station, wait two cells back until a station is free (admission control), and head to charge at 30 % (below the alarm limit of 25 %)                                                                                                           | Fixing nuisance alarms found in testing: normal traffic raised 27 STUCK alarms per 30 min (station gridlock); now 0–1 at 30 robots. Normal operation must never look like a fault.                                                                                            |
| 2026-12-08 | `TASK_LATE` and `NO_CHARGER` move to M4                                                                                                                                                                                                                                                                                | They need tasks and charger assignment, which the dispatcher owns.                                                                                                                                                                                                            |
| 2026-12-08 | Postgres driver: pgx v5.13.0 (with pgxpool); migrations are embedded SQL files applied by a small in-house runner, statement by statement, under an advisory lock                                                                                                                                                      | No migration framework needed for a handful of files. TimescaleDB refuses to create continuous aggregates inside a transaction, so files aren't wrapped in one; each file is recorded only once all of it succeeded.                                                          |
| 2026-12-08 | The live path never waits for the database: telemetry is buffered and written with `COPY` every second or 500 rows; the buffer is capped at 20,000 rows and drops the oldest; failed batches are retried                                                                                                               | A slow or down database costs history, never the live view. Measured: 35,000 rows/s through the writer (a 200-robot fleet makes 200/s); a live 200-robot run wrote every row, 0 dropped, ~24 ms per flush.                                                                    |
| 2026-12-08 | Charts read raw rows for buckets under a minute and the 1-minute continuous aggregate (with real-time aggregation) for longer windows; about 300 points per chart                                                                                                                                                      | A 24-hour chart reads 1,440 rows per robot instead of 86,400. Measured: 1-hour chart query over 720,000 rows in 18 ms (target 300 ms); API responses 3–9 ms.                                                                                                                  |
| 2026-12-08 | KPIs: availability counts missing samples (offline robots) and faulted time against the seconds the fleet was reporting; utilization = navigating or working; distance = sum of 1 Hz speed samples                                                                                                                     | Simple, explainable definitions from one aggregate. Task KPIs (tasks per hour, time to assign, energy per task) arrive with the dispatcher in M4.                                                                                                                             |
| 2026-12-08 | Alarm transitions, acknowledgements and injected faults are stored in an `events` hypertable; alarm and incident ids continue from the history after a restart                                                                                                                                                         | The start of the audit trail in the database, and AL-0042 always means the same alarm.                                                                                                                                                                                        |
| 2026-12-08 | Charts drawn in SVG by hand (no chart library): small multiples per channel sharing one crosshair (keyboard-operable), min–max band, yellow/red limit lines, a table view                                                                                                                                              | Matches the console, no new dependency. Yellow vs red fails a colorblind (deuteranopia) contrast check, so limit lines also differ by dash pattern and are labelled with the ▲/◆ glyphs used everywhere else.                                                                 |
| 2026-12-08 | Integration tests run against a real TimescaleDB: `make test-integration` locally (Docker), a service container in CI; each test gets its own throwaway database                                                                                                                                                       | Tests the real SQL (hypertables, aggregates, policies), not a mock. They skip cleanly when no database is configured, so `make test` needs no Docker.                                                                                                                         |
| 2026-12-09 | Robot models (speed, energy per metre and per second of work, payload, capabilities) live in `contracts/robot-models.json`, read by the simulator and the server                                                                                                                                                       | The dispatcher's estimates and the simulated batteries come from the same numbers, so a reserve check means something.                                                                                                                                                        |
| 2026-12-09 | Battery reserve margin is 10 percentage points of charge (task energy + trip to the nearest charger + 10 ≤ current charge)                                                                                                                                                                                             | The spec said "10 %" without saying of what. Percentage points are simpler to explain and stricter at low charge, where it matters.                                                                                                                                           |
| 2026-12-09 | Task state: one manager goroutine owns it; each write is `UPDATE … WHERE id = $1 AND version = $2` plus a unique partial index (one assigned or in-progress task per robot); memory changes only after the write succeeds                                                                                              | Double assignment is impossible at both levels. Tested: 8 operators racing in the manager and 16 writers racing in Postgres, exactly one wins each time.                                                                                                                      |
| 2026-12-09 | Greedy matching in queue order, nearest robot by drive time (BFS on the grid), no preemption                                                                                                                                                                                                                           | Easy to explain and test, and good enough at 30 robots. An optimal assignment solver can replace `Plan` later behind the same interface.                                                                                                                                      |
| 2026-12-09 | Charging stays automatic when auto-dispatch is paused; robots at ≥ 80 % give up their dock when others wait, otherwise charge to 90 %                                                                                                                                                                                  | Pausing dispatch is for hand-assigning work, not for stranding robots on low batteries.                                                                                                                                                                                       |
| 2026-12-09 | `delivered` = the broker's PUBACK; `accepted`/`rejected` = the robot's ack; 10 s timeout; an assignment that times out goes back to the queue                                                                                                                                                                          | Separates "the network took it" from "the robot agreed", which is the difference an operator needs when something hangs.                                                                                                                                                      |
| 2026-12-09 | `RETURN_TO_DOCK` creates a `CHARGE` task (the only preemption: the robot's current task is requeued)                                                                                                                                                                                                                   | One mechanism for every trip to a charger, so docks are never double-booked between automatic and manual charging.                                                                                                                                                            |
| 2026-12-09 | The simulator runs only server-assigned tasks; `--standalone` keeps a built-in dispatcher for running the sim alone                                                                                                                                                                                                    | The server is the single source of truth for work. Standalone mode keeps the simulator usable in tests without a server.                                                                                                                                                      |
| 2026-12-09 | Generator sized from measured cycle times (tote task 95 s, pick 165 s), not travel estimates; steady orders keep 50 % of robots busy, about 65–70 % with waves                                                                                                                                                         | Measured at full load: travel-only figures (75 s / 130 s) left out queuing at stations, so the "60 % busy" target was really saturation. Even at a true ~80 %, random arrivals kept a standing queue; at ~65–70 % each wave drains before the next.                           |
| 2026-12-09 | Stray-task cancels wait 5 s; audit events recorded at the same instant are nudged 1 µs apart                                                                                                                                                                                                                           | Found in the live run: telemetry can predate a `done` event, which caused needless `CANCEL_TASK`s, and same-instant events read out of order in the log.                                                                                                                      |
| 2026-12-09 | Idle robots drive to marked parking spots in the site map (`parking` rects; the nearest free one, claimed before driving)                                                                                                                                                                                              | Found in the M4 live run: with real dispatch, idle robots waited where they finished, crowding the pack stations, and arriving robots queued behind them (3 STUCK and ~10 TASK_LATE alarms). Real sites have staging areas; the map draws them.                               |
| 2026-12-09 | Each robot's commands are published in order through its own outbox goroutine                                                                                                                                                                                                                                          | One goroutine per command let two quick commands to one robot (PAUSE, RESUME) arrive swapped. Found as a flaky test; different robots still publish in parallel.                                                                                                              |
| 2026-12-09 | Replay: `GET /api/replay` serves at most 30 minutes, column-oriented with state changes run-length encoded, gzip from the standard library; the console replays only the map, the panels stay live                                                                                                                     | A 30-robot, 10-minute window is a few hundred KB before gzip. Keeping the alarm board live means an operator reviewing an incident never misses a new one. No shareable replay links yet (possible in M6).                                                                    |
| 2026-12-09 | History keeps about one sample per robot per second whatever the telemetry rate (state or task changes are always kept); the live view gets every sample                                                                                                                                                               | Storage, the 1 Hz KPIs (distance is a sum of speed samples) and replay stay correct at 2 Hz or 10 Hz. Load test: 200 robots at 2 Hz, ~200 rows/s stored, 0 dropped.                                                                                                           |
| 2026-12-09 | Public demo: shared controls, per-visitor token-bucket rate limits on every POST, and a 30-minute reset of operator actions; X-Forwarded-For is trusted only behind our own proxy                                                                                                                                      | Visitors can try everything, but nobody can wreck the demo for long. Faults need no reset because they heal on their own. Trusting the header only behind Caddy stops visitors dodging the limit with a forged address.                                                       |
| 2026-12-09 | Deploy: Lightsail + Docker Compose behind Caddy, created with Terraform (pinned 1.17.3, AWS provider 6.75.0); the server image is a static binary in scratch (16 MB)                                                                                                                                                   | Cheapest and simplest host that runs TimescaleDB; Caddy does HTTPS with no extra setup; Terraform makes the firewall reviewable and the whole thing disposable between interview seasons.                                                                                     |
| 2026-12-09 | Contract validators are compiled at build time (Ajv standalone) instead of in the browser                                                                                                                                                                                                                              | Ajv compiles with `new Function`, which a strict Content-Security-Policy (no 'unsafe-eval') blocks: the production console loaded blank. Precompiling keeps the strict CSP and drops the compiler from the bundle.                                                            |
| 2026-12-09 | Map labels are decluttered each frame: placed greedily (selected robot, then robots with alarms, then by id) and skipped where they'd overlap                                                                                                                                                                          | At 200 robots every label drawn made an unreadable smear around busy stations. Robots always draw; only colliding text is dropped. Grid-bucketed, so about linear per frame.                                                                                                  |
| 2026-12-09 | Time to assign covers tasks created inside the KPI window                                                                                                                                                                                                                                                              | Tasks left queued across a server restart otherwise counted hours of downtime as waiting (the KPI read 8,588 s after a restart).                                                                                                                                              |
| 2026-12-11 | Simulator deadlock handling: a robot that can't get round follows the wait-for chain; if it loops back, the lowest-id robot able to make way detours or steps aside (and pauses) while the rest wait; a robot waiting 2 minutes on traffic gives its task back. Stations serve waiting robots first come, first served | The live demo froze overnight: two robots each headed for the cell the other stood on, waited forever, and requeued tasks sent the whole fleet into the same aisle. Cell reservations prevent collisions but not deadlocks. Soak test: 8 seeds × 12 simulated hours, no jams. |
| 2026-12-11 | Dispatch: one robot per pickup cell; a task fails after 3 attempts that went wrong on their own (robot failed, refused or never answered it)                                                                                                                                                                           | After the overnight jam, 25 leftover tasks (several for the same shelf cell, requeued up to 6 times) were handed out first and sent 27 robots to about 10 cells in one aisle. Retrying forever hid the problem; a failed task is visible to an operator.                      |
