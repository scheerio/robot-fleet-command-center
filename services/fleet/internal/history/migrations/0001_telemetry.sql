-- Raw robot telemetry, one row per message (1 Hz per robot).
CREATE EXTENSION IF NOT EXISTS timescaledb;

CREATE TABLE telemetry (
    time           timestamptz NOT NULL, -- the robot's own timestamp (telemetry.t)
    robot_id       text        NOT NULL,
    model          text        NOT NULL,
    state          text        NOT NULL,
    x              real        NOT NULL,
    y              real        NOT NULL,
    theta          real        NOT NULL,
    speed          real        NOT NULL,
    soc            real        NOT NULL,
    battery_temp   real        NOT NULL,
    motor_temp     real        NOT NULL,
    rssi           real        NOT NULL,
    loc_confidence real        NOT NULL,
    payload_kg     real        NOT NULL,
    task_id        text,
    error_codes    text[]      NOT NULL DEFAULT '{}'
);

-- A hypertable is partitioned by time into chunks (1 day each here). Queries over a time
-- range only touch the chunks that overlap it, and old chunks can be compressed or dropped
-- whole, which is far cheaper than DELETE.
SELECT create_hypertable('telemetry', by_range('time', INTERVAL '1 day'));
CREATE INDEX telemetry_robot_time ON telemetry (robot_id, time DESC);

-- Compression: chunks older than a day are rewritten column by column, grouped per robot.
-- Telemetry compresses very well (slowly changing numbers), typically 10x or more.
ALTER TABLE telemetry SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'robot_id',
    timescaledb.compress_orderby = 'time DESC'
);
SELECT add_compression_policy('telemetry', INTERVAL '1 day');
SELECT add_retention_policy('telemetry', INTERVAL '7 days');
