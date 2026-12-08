# Robot Fleet Command Center

## Goal

Portfolio project: a real-time operations console for a simulated fleet of warehouse robots
(AMRs + humanoids) at a fictional Austin site, ATX-1. Live floor map, alerts, task dispatch,
commands with an audit trail, and TimescaleDB-backed history/replay. Audience: hiring managers
for physical-AI fleet software (Apptronik, Tesla, TerraFirma, Base Power, Diligent).
Polish and clarity matter more than feature count.

**Read `SPEC.md` first.** It holds the architecture, rules (alarms, dispatch), milestones with
acceptance criteria and the decision log. Keep the decision log updated when plans change.

## Stack (planned; versions pinned at M0)

- apps/web: Vite + React + TypeScript (strict) + Tailwind CSS v4, pnpm, Node 26 LTS
- services/fleet: Go (stdlib-first: net/http, log/slog), Postgres + TimescaleDB
- sim: Python (uv), Pydantic, MQTT client
- Mosquitto (MQTT) and TimescaleDB run in Docker Compose
- Shared message schemas in `contracts/` (JSON Schema) — the single source of truth
- Tests: go test -race, pytest, Vitest · Lint: gofmt/go vet/staticcheck, Ruff/mypy, ESLint/Prettier

## Local ports

Web 5273 · fleet server 8090 · Postgres 5434 · MQTT 1883. Ben may also be running Mission
Telemetry Viewer (5173/8787). Check ports with `lsof` before starting servers, and stop only
processes you started (by PID), never by port.

## Rules

- Plan first, then implement. Show the plan and wait for Ben's OK at the start of each milestone.
- Small commits per milestone, conventional commit messages. Ben publishes from GitHub Desktop.
- Every rule in the alarm engine and dispatcher gets a table-driven test. Explain non-obvious
  logic (dispatch, alarms, simulator models, concurrency) in code comments so Ben can explain
  it in interviews.
- Message formats change in `contracts/` first, then in all three languages, with contract tests.
- Secrets live only in `.env` (gitignored). Never read, print, log or commit them. Never ask
  Ben to paste secrets into the chat.
- Don't install anything (Homebrew, Go modules, Python or npm packages, Docker images) without
  asking. Ask before adding a heavy dependency.
- Pin dependency versions that are at least a few days old. pnpm's minimumReleaseAge policy
  enforces this for npm packages, so don't add exclusions to bypass it.
- Never touch files outside this repo.
- No employer code, data or references.
- If something's ambiguous, ask instead of guessing.
- Keep `docs/JOURNAL.md` up to date as work happens: add high-level bullets (2–3 sentences
  each) for completed tasks, naming the tools used and any notable snags or decisions.
