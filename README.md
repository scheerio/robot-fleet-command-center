# Robot Fleet Command Center

A real-time operations console for a simulated fleet of warehouse robots: a live floor map,
alerts and incidents, task dispatch with conflict rules, commands with an audit trail, and
TimescaleDB-backed history and replay.

> 🚧 In development (Milestone 5 of 7 done). See [SPEC.md](SPEC.md) for the plan and
> [docs/JOURNAL.md](docs/JOURNAL.md) for the build log.

![The console: the live floor with fleet and task KPIs for the last hour, the task queue under the map with assign and cancel actions, and one robot's panel with its operator commands and their acknowledgements](docs/images/console-m4.png)

**Stack:** Go · Python · React + TypeScript · PostgreSQL + TimescaleDB · MQTT (Mosquitto) · Docker

## Run it locally

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running),
Go 1.27+, [uv](https://docs.astral.sh/uv/), Node 26 with pnpm (via corepack).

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
- **Fleet size:** `ROBOTS=40 make dev` (default 30). The floor's four pack-out stations saturate
  at around 45 robots; above that, real congestion shows up as STUCK alarms.

| Part                 | Where            | Language                  |
| -------------------- | ---------------- | ------------------------- |
| Web console          | `apps/web`       | React + TypeScript (Vite) |
| Fleet server         | `services/fleet` | Go                        |
| Robot simulator      | `sim`            | Python                    |
| Message contracts    | `contracts`      | JSON Schema               |
| Local infrastructure | `deploy`         | Docker Compose            |
