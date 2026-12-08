# Robot Fleet Command Center

A real-time operations console for a simulated fleet of warehouse robots: a live floor map,
alerts and incidents, task dispatch with conflict rules, commands with an audit trail, and
TimescaleDB-backed history and replay.

> 🚧 In development (Milestone 2 of 7 done). See [SPEC.md](SPEC.md) for the plan and
> [docs/JOURNAL.md](docs/JOURNAL.md) for the build log.

![The console during an injected Wi-Fi access-point failure: robots in Zone B ringed in red and amber, one incident grouping their alarms, and the selected robot's values next to their limits](docs/images/console-m2.png)

**Stack:** Go · Python · React + TypeScript · PostgreSQL + TimescaleDB · MQTT (Mosquitto) · Docker

## Run it locally

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running),
Go 1.27+, [uv](https://docs.astral.sh/uv/), Node 26 with pnpm (via corepack).

```sh
make dev     # TimescaleDB + Mosquitto in Docker, then the Go server, simulator and web console
```

Open <http://localhost:5273>. `make test` and `make lint` check all three languages;
`make down` stops the containers.

- **Break something:** `make dev` runs in demo mode, so the top bar has **Demo: inject fault**
  (motor overheat, dead Wi-Fi access point, blocked aisle, robot crash and more). Watch the
  alarms and incidents appear, then acknowledge them.
- **Fleet size:** `ROBOTS=40 make dev` (default 30). The floor's four pack-out stations saturate
  at around 45 robots; above that, real congestion shows up as STUCK alarms.

| Part                 | Where            | Language                  |
| -------------------- | ---------------- | ------------------------- |
| Web console          | `apps/web`       | React + TypeScript (Vite) |
| Fleet server         | `services/fleet` | Go                        |
| Robot simulator      | `sim`            | Python                    |
| Message contracts    | `contracts`      | JSON Schema               |
| Local infrastructure | `deploy`         | Docker Compose            |
