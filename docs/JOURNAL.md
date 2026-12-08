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
