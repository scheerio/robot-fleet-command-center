# Build Journal

A running, high-level log of how this project was built: what was done, which tools were used,
and the notable decisions or snags along the way. Newest entries at the bottom of each day.
Detailed rationale lives in the [SPEC decision log](../SPEC.md#16-decision-log).

---

## 2026-12-08: Choosing the project and writing the spec

- **Picked the project.** Chose "Robot Fleet Command Center" from my 2026–27 project list (the top priority, aimed at physical-AI fleet software teams). Claude Code read the list and compared the top candidates with me.
- **Wrote the spec.** Claude Code drafted `SPEC.md`: a Python robot simulator talking MQTT to a Go fleet server, TimescaleDB for history, and a React console. It covers the floor and robot models, the alarm and dispatch rules, milestones M0–M7 with acceptance criteria, deployment on AWS, risks and open questions. A 2D warehouse floor was chosen over a street map to match humanoid/AMR fleets and avoid map API costs.
- **Set up the repo.** Created the project folder with `SPEC.md`, `CLAUDE.md` (working rules for AI coding sessions), a README stub, `.gitignore` and `.editorconfig`, and made the first **git** commit for publishing with **GitHub Desktop**. No code or dependencies yet: installing Go and uv is the first step of M0, pending approval.

## 2026-12-08: Milestone 0 (toolchain and scaffold)

- **Installed the toolchain.** Installed **Go 1.27** and **uv** with **Homebrew**, which first updated itself from a 2022 version. **uv** installed Python 3.14 just for the simulator, leaving the system's end-of-life Python 3.9 alone. Pinned the **TimescaleDB** and **Mosquitto** Docker images to releases at least a week old, and applied the same "at least a few days old" rule to Go modules and Python packages (uv's `exclude-newer = "7 days"`).
- **Scaffolded three languages.** A **Go** fleet server (stdlib `net/http`, `log/slog`, Eclipse **Paho** MQTT client) that subscribes to robot topics and serves `/api/status`. A **Python** simulator (**Pydantic** messages, **paho-mqtt**) with one robot patrolling an aisle. A **React + Vite + Tailwind** page that shows the end-to-end status. Message formats live once in `contracts/` as **JSON Schema**, and both the Go and Python tests load the same fixtures.
- **One-command workflow and CI.** `make dev` starts **Docker Compose** (TimescaleDB, Mosquitto), the server, the simulator and Vite together; `make test` and `make lint` cover all three languages (`go test -race`, **staticcheck**, **Ruff**, strict **mypy**, **ESLint**, **Prettier**, **Vitest**). Added a **GitHub Actions** workflow with one job per language.
- **Verified end to end.** Watched one robot's telemetry flow through MQTT into the Go server at 1 Hz and the web page report "Connected · 1 robot reporting". Hard-killing the simulator made the broker publish the robot's **Last Will** ("offline") in under a second. That test also caught a bug in the dev script: stopping it left the real server processes running, because it only killed the log-prefixing pipes. Fixed it by signalling the whole process group, and re-tested.

## 2026-12-08: Milestone 1 (live fleet on the floor map)

- **Designed the floor and shared it.** Generated `contracts/site-atx1.json`, a 60 × 40 m warehouse with four storage zones, 16 rack rows, pick, pack and dock stations, 6 chargers and 5 Wi-Fi access points, plus a JSON Schema for it. The simulator plans on it, the server and console use it for zones, and the console draws it.
- **Built the robot simulator.** In **Python**, 24 tote AMRs and 6 humanoids run errands (fetch a tote → pack-out, or pick items → pick station) using **A\*** pathfinding, with a cell-reservation traffic rule, replanning and random back-off, battery drain and charging, and first-order thermal models. Each robot has its own MQTT connection and Last Will. **pytest** checks A\* against breadth-first search on 300 random grids, and runs 30 robots for 10 simulated minutes to prove there are no collisions and no permanent traffic jams.
- **Built the live fleet server.** In **Go**, an in-memory fleet store fed by MQTT, plus a **WebSocket** hub (`coder/websocket`) that sends a snapshot on connect, then batched deltas every 100 ms. Slow browsers are disconnected instead of stalling everyone, and browser origins are checked. Table-driven and race-detector tests cover the store, hub and online/offline handling.
- **Built the console.** In **React**, a **Canvas** floor map with smooth motion (entity interpolation), state colors plus shapes and labels, and the selected robot's route. It also has a sortable, filterable fleet table you can use from the keyboard, a live robot detail panel, and a top bar with state counts, connection status and live latency.
- **One contract, three languages.** TypeScript types are generated from the **JSON Schemas** (`json-schema-to-typescript`), the browser validates every message with **Ajv**, and Go (`santhosh-tekuri/jsonschema`) and Python (`jsonschema`) validate fixtures and real output against the same files. CI fails if the generated types are out of date. Snag: the generator didn't understand `prefixItems` tuples, so coordinates are now described with `minItems`/`maxItems`.
- **Measured instead of guessed.** A headless-Chrome benchmark over the **Chrome DevTools Protocol** picked Canvas over SVG: 60 vs 46 fps with 200 robots, and 60 vs 8 fps with 1,000. End to end with 30 robots, robot → browser latency is p50 46 ms and p95 54 ms (target < 250 ms), and the map runs at 60 fps. Hard-killing the simulator turned all 30 robots "Offline" in the console within seconds. The measurements also caught two bugs, now fixed: startup latency outliers skewing p95, and a compass heading showing 360° instead of 0°.
