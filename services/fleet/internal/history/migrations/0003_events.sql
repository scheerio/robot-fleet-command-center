-- Things that happened: alarm transitions, acknowledgements, injected faults. M4 adds task
-- transitions and commands. Details vary by kind, so they live in jsonb.
CREATE TABLE events (
    time     timestamptz NOT NULL,
    kind     text        NOT NULL, -- e.g. alarm.raised, alarm.acked, fault.injected
    robot_id text,
    ref      text,                 -- alarm / incident id
    actor    text,                 -- operator name for human actions
    details  jsonb       NOT NULL DEFAULT '{}'
);
SELECT create_hypertable('events', by_range('time', INTERVAL '7 days'));
CREATE INDEX events_kind_time ON events (kind, time DESC);
CREATE INDEX events_robot_time ON events (robot_id, time DESC) WHERE robot_id IS NOT NULL;
SELECT add_retention_policy('events', INTERVAL '90 days');
