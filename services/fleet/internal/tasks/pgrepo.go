package tasks

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// PGRepo stores tasks in Postgres (history/migrations/0004_tasks.sql).
type PGRepo struct{ pool *pgxpool.Pool }

func NewPGRepo(pool *pgxpool.Pool) *PGRepo { return &PGRepo{pool: pool} }

const uniqueViolation = "23505"

func ts(ms *int64) *time.Time {
	if ms == nil {
		return nil
	}
	t := time.UnixMilli(*ms)
	return &t
}

func ms(t *time.Time) *int64 {
	if t == nil {
		return nil
	}
	v := t.UnixMilli()
	return &v
}

func mapErr(err error) error {
	var pg *pgconn.PgError
	if errors.As(err, &pg) && pg.Code == uniqueViolation {
		return ErrRobotBusy
	}
	return err
}

func (r *PGRepo) Insert(ctx context.Context, t *dispatch.Task) error {
	pickup, _ := json.Marshal(t.Pickup) // "null" for a charge task
	dropoff, _ := json.Marshal(t.Dropoff)
	_, err := r.pool.Exec(ctx, `
		INSERT INTO tasks (id, kind, priority, status, version, robot_id, pickup, dropoff, work_s,
		  estimate_s, created_at, assigned_at, started_at, finished_at, created_by, requeues, reason,
		  soc_start, energy_pct)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19)`,
		t.ID, t.Kind, t.Priority, t.Status, t.Version, t.RobotID, pickup, dropoff, t.WorkS,
		t.EstimateS, time.UnixMilli(t.CreatedAt), ts(t.AssignedAt), ts(t.StartedAt), ts(t.FinishedAt),
		t.CreatedBy, t.Requeues, t.Reason, t.SOCStart, t.EnergyPct)
	return mapErr(err)
}

// Update writes every mutable column, but only if nobody else changed the row since we read
// it: the version in the WHERE clause is the one we read. Postgres row locking makes the
// check-and-write atomic, so of two concurrent updates from the same version exactly one
// matches a row; the other gets 0 rows and ErrConflict.
func (r *PGRepo) Update(ctx context.Context, t *dispatch.Task, prevVersion int) error {
	tag, err := r.pool.Exec(ctx, `
		UPDATE tasks SET status = $3, version = $4, robot_id = $5, estimate_s = $6,
		  assigned_at = $7, started_at = $8, finished_at = $9, requeues = $10, reason = $11,
		  soc_start = $12, energy_pct = $13, priority = $14
		WHERE id = $1 AND version = $2`,
		t.ID, prevVersion, t.Status, t.Version, t.RobotID, t.EstimateS, ts(t.AssignedAt),
		ts(t.StartedAt), ts(t.FinishedAt), t.Requeues, t.Reason, t.SOCStart, t.EnergyPct, t.Priority)
	if err != nil {
		return mapErr(err)
	}
	if tag.RowsAffected() == 0 {
		return ErrConflict
	}
	return nil
}

func (r *PGRepo) Load(ctx context.Context, finishedSince time.Time) ([]*dispatch.Task, error) {
	rows, err := r.pool.Query(ctx, `
		SELECT id, kind, priority, status, version, robot_id, pickup, dropoff, work_s, estimate_s,
		  created_at, assigned_at, started_at, finished_at, created_by, requeues, reason, soc_start, energy_pct
		FROM tasks
		WHERE status IN ('queued', 'assigned', 'in_progress') OR finished_at >= $1
		ORDER BY id`, finishedSince)
	if err != nil {
		return nil, err
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (*dispatch.Task, error) {
		var t dispatch.Task
		var pickup *telemetry.Location
		var created time.Time
		var assigned, started, finished *time.Time
		if err := row.Scan(&t.ID, &t.Kind, &t.Priority, &t.Status, &t.Version, &t.RobotID, &pickup,
			&t.Dropoff, &t.WorkS, &t.EstimateS, &created, &assigned, &started, &finished, &t.CreatedBy,
			&t.Requeues, &t.Reason, &t.SOCStart, &t.EnergyPct); err != nil {
			return nil, err
		}
		t.Pickup, t.CreatedAt = pickup, created.UnixMilli()
		t.AssignedAt, t.StartedAt, t.FinishedAt = ms(assigned), ms(started), ms(finished)
		return &t, nil
	})
}

func (r *PGRepo) NextIDs(ctx context.Context) (task, command int, err error) {
	err = r.pool.QueryRow(ctx, `
		SELECT (SELECT coalesce(max(substring(id FROM 3)::int), 0) FROM tasks),
		       (SELECT coalesce(max(substring(ref FROM 3)::int), 0) FROM events WHERE kind = 'command.issued')`).
		Scan(&task, &command)
	return task, command, err
}
