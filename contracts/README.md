# Contracts

The messages shared by the simulator (Python), the fleet server (Go) and the web console
(TypeScript). **Change a schema here first**, then update all three languages. Each language
has a test that loads the fixtures below, so a mismatch fails CI.

- `schemas/telemetry.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/telemetry`, 1 Hz, QoS 0.
- `schemas/ws.schema.json`: server → console WebSocket messages (`snapshot` on connect with robots,
  alarm board, limits and dispatch state; then `robots` deltas about every 100 ms, `alarms` when the
  board changes and `dispatch` when tasks, commands or chargers change).
- `schemas/command.schema.json`: server → robot, topic `fleet/atx1/robots/{id}/commands`, QoS 1,
  not retained. `ASSIGN_TASK` carries the task; robots ignore a command id they've already seen.
- `schemas/command-ack.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/acks`, QoS 1:
  `accepted` or `rejected` with a reason, per command id.
- `schemas/task-event.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/tasks`, QoS 1: a
  task finished (`done`) or was dropped (`failed` with a reason).
- `schemas/task.schema.json`: a task as the console sees it (dispatch messages and the task API).
- `schemas/task-action.schema.json`, `command-request.schema.json`, `dispatch-control.schema.json`:
  bodies of `POST /api/tasks/{id}/assign|cancel`, `POST /api/robots/{id}/commands` and
  `POST /api/dispatch`. Task actions carry the task version the operator saw.
- `schemas/audit.schema.json`: the audit trail (`GET /api/audit`).
- `schemas/replay.schema.json`: a recorded window of the floor for replay (`GET /api/replay`):
  per-robot sample arrays, state changes and timeline markers.
- `schemas/robot-models.schema.json` + `robot-models.json`: speed, energy use, payload and
  capabilities of each robot model, used by the simulator's batteries and the dispatcher's
  estimates.
- `schemas/fault.schema.json`: demo fault injection, console → server (`POST /api/demo/faults`) →
  simulator (topic `fleet/atx1/sim/faults`).
- `schemas/ack.schema.json`: body of the alarm and incident acknowledge requests.
- `schemas/history.schema.json`: one robot's charted telemetry over time (`GET /api/robots/{id}/history`).
- `schemas/kpis.schema.json`: fleet KPIs over a window (`GET /api/kpis`).
- `schemas/site.schema.json` + `site-atx1.json`: the floor map (zones, racks, stations, chargers,
  Wi-Fi access points, parking) used by all three parts.
- `schemas/status.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/status`, retained,
  QoS 1. The robot publishes `online` when it connects; the broker publishes the robot's Last Will
  (`offline`) if the connection dies.

Units are SI unless the field name says otherwise; times are Unix milliseconds (UTC).
