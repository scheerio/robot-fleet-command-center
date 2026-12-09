# Contracts

The messages shared by the simulator (Python), the fleet server (Go) and the web console
(TypeScript). **Change a schema here first**, then update all three languages. Each language
has a test that loads the fixtures below, so a mismatch fails CI.

- `schemas/telemetry.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/telemetry`, 1 Hz, QoS 0.
- `schemas/ws.schema.json`: server → console WebSocket messages (`snapshot` on connect with robots,
  alarm board and limits; then `robots` deltas about every 100 ms and `alarms` when the board changes).
- `schemas/fault.schema.json`: demo fault injection, console → server (`POST /api/demo/faults`) →
  simulator (topic `fleet/atx1/sim/faults`).
- `schemas/ack.schema.json`: body of the alarm and incident acknowledge requests.
- `schemas/history.schema.json`: one robot's charted telemetry over time (`GET /api/robots/{id}/history`).
- `schemas/kpis.schema.json`: fleet KPIs over a window (`GET /api/kpis`).
- `schemas/site.schema.json` + `site-atx1.json`: the floor map (zones, racks, stations, chargers,
  Wi-Fi access points) used by all three parts.
- `schemas/status.schema.json`: robot → server, topic `fleet/atx1/robots/{id}/status`, retained,
  QoS 1. The robot publishes `online` when it connects; the broker publishes the robot's Last Will
  (`offline`) if the connection dies.

Units are SI unless the field name says otherwise; times are Unix milliseconds (UTC).
