# Build Journal

A running, high-level log of how this project was built: what was done, which tools were used,
and the notable decisions or snags along the way. Newest entries at the bottom of each day.
Detailed rationale lives in the [SPEC decision log](../SPEC.md#16-decision-log).

---

## 2026-12-08: Choosing the project and writing the spec

- **Picked the project.** Chose "Robot Fleet Command Center" from my 2026–27 project list (the top priority, aimed at physical-AI fleet software teams). Claude Code read the list and compared the top candidates with me.
- **Wrote the spec.** Claude Code drafted `SPEC.md`: a Python robot simulator talking MQTT to a Go fleet server, TimescaleDB for history, and a React console. It covers the floor and robot models, the alarm and dispatch rules, milestones M0–M7 with acceptance criteria, deployment on AWS, risks and open questions. A 2D warehouse floor was chosen over a street map to match humanoid/AMR fleets and avoid map API costs.
- **Set up the repo.** Created the project folder with `SPEC.md`, `CLAUDE.md` (working rules for AI coding sessions), a README stub, `.gitignore` and `.editorconfig`, and made the first **git** commit for publishing with **GitHub Desktop**. No code or dependencies yet: installing Go and uv is the first step of M0, pending approval.
