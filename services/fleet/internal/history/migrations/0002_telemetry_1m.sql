-- One row per robot per minute, maintained incrementally by TimescaleDB (a "continuous
-- aggregate"). Long-range charts and KPIs read this instead of scanning raw rows: a day is
-- 1,440 rows per robot instead of 86,400.
CREATE MATERIALIZED VIEW telemetry_1m
WITH (timescaledb.continuous, timescaledb.materialized_only = false) AS
SELECT
    time_bucket(INTERVAL '1 minute', time) AS bucket,
    robot_id,
    count(*)                                                    AS samples,
    count(*) FILTER (WHERE state IN ('NAVIGATING', 'WORKING'))  AS busy,
    count(*) FILTER (WHERE state IN ('FAULT', 'ESTOP'))         AS faulted,
    -- Robots report once a second, so the sum of speeds is metres travelled.
    sum(speed)                  AS distance_m,
    avg(soc)                    AS soc_avg,
    min(soc)                    AS soc_min,
    max(soc)                    AS soc_max,
    avg(battery_temp)           AS battery_temp_avg,
    min(battery_temp)           AS battery_temp_min,
    max(battery_temp)           AS battery_temp_max,
    avg(motor_temp)             AS motor_temp_avg,
    min(motor_temp)             AS motor_temp_min,
    max(motor_temp)             AS motor_temp_max,
    avg(rssi)                   AS rssi_avg,
    min(rssi)                   AS rssi_min,
    max(rssi)                   AS rssi_max,
    avg(loc_confidence)         AS loc_confidence_avg,
    min(loc_confidence)         AS loc_confidence_min,
    max(loc_confidence)         AS loc_confidence_max
FROM telemetry
GROUP BY bucket, robot_id
WITH NO DATA;

-- materialized_only = false is "real-time aggregation": a query reads the materialized
-- minutes plus the newest raw rows that haven't been folded in yet, so charts are never stale.
SELECT add_continuous_aggregate_policy('telemetry_1m',
    start_offset => INTERVAL '2 hours',
    end_offset => INTERVAL '1 minute',
    schedule_interval => INTERVAL '1 minute');
-- Keep the summaries longer than the raw data.
SELECT add_retention_policy('telemetry_1m', INTERVAL '30 days');
