# Robot Fleet Command Center

A real-time operations console for a simulated fleet of warehouse robots: a live floor map,
alerts and incidents, task dispatch with conflict rules, commands with an audit trail, and
TimescaleDB-backed history and replay.

> 🚧 In development. See [SPEC.md](SPEC.md) for the plan and [docs/JOURNAL.md](docs/JOURNAL.md)
> for the build log.

**Stack:** Go · Python · React + TypeScript · PostgreSQL + TimescaleDB · MQTT (Mosquitto) · Docker

## Run it locally

Prerequisites: [Docker Desktop](https://www.docker.com/products/docker-desktop/) (running),
Go 1.27+, [uv](https://docs.astral.sh/uv/), Node 26 with pnpm (via corepack).

```sh
make dev     # TimescaleDB + Mosquitto in Docker, then the Go server, simulator and web console
```

Open <http://localhost:5273>. `make test` and `make lint` check all three languages;
`make down` stops the containers. Start more robots with `ROBOTS=5 make dev`.

| Part                 | Where            | Language                  |
| -------------------- | ---------------- | ------------------------- |
| Web console          | `apps/web`       | React + TypeScript (Vite) |
| Fleet server         | `services/fleet` | Go                        |
| Robot simulator      | `sim`            | Python                    |
| Message contracts    | `contracts`      | JSON Schema               |
| Local infrastructure | `deploy`         | Docker Compose            |
