-- Tasks: an ordinary table, not a hypertable. Rows are updated in place as a task moves
-- through its lifecycle, and there are only thousands a day.
--
-- No double assignment, ever (SPEC §6), enforced by the database as well as by the server:
--   * every update is conditional on the version the writer read (optimistic concurrency):
--     UPDATE ... WHERE id = $1 AND version = $2, so of two concurrent writers one finds 0 rows;
--   * a unique partial index allows at most one active task per robot.
CREATE TABLE tasks (
    id          text PRIMARY KEY,
    kind        text NOT NULL CHECK (kind IN ('PICK', 'MOVE_TOTE', 'CHARGE')),
    priority    text NOT NULL CHECK (priority IN ('P1', 'P2', 'P3')),
    status      text NOT NULL CHECK (status IN ('queued', 'assigned', 'in_progress', 'done', 'failed', 'cancelled')),
    version     integer NOT NULL,
    robot_id    text,
    pickup      jsonb,
    dropoff     jsonb NOT NULL,
    work_s      double precision NOT NULL,
    estimate_s  double precision,
    created_at  timestamptz NOT NULL,
    assigned_at timestamptz,
    started_at  timestamptz,
    finished_at timestamptz,
    created_by  text NOT NULL,
    requeues    integer NOT NULL DEFAULT 0,
    reason      text,
    soc_start   double precision, -- battery when assigned, for the energy-per-task KPI
    energy_pct  double precision, -- battery used, once done
    CHECK ((status IN ('assigned', 'in_progress')) = (robot_id IS NOT NULL) OR status IN ('done', 'failed', 'cancelled'))
);
CREATE UNIQUE INDEX tasks_one_active_per_robot ON tasks (robot_id) WHERE status IN ('assigned', 'in_progress');
CREATE INDEX tasks_open ON tasks (status) WHERE status IN ('queued', 'assigned', 'in_progress');
CREATE INDEX tasks_finished_at ON tasks (finished_at);
CREATE INDEX tasks_assigned_at ON tasks (assigned_at);
