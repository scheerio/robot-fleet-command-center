package history

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// Channels are the charted telemetry channels, named like alarms.Limit.Channel so the console
// can draw each chart's limit lines. column is the name in telemetry and telemetry_1m.
var Channels = []struct{ Name, column string }{
	{"battery.soc", "soc"},
	{"battery.temp", "battery_temp"},
	{"motor_temp_max", "motor_temp"},
	{"wifi_rssi", "rssi"},
	{"loc_confidence", "loc_confidence"},
}

// Series is one channel bucketed over time; Avg[i], Min[i], Max[i] belong to History.T[i].
type Series struct {
	Avg []float64 `json:"avg"`
	Min []float64 `json:"min"`
	Max []float64 `json:"max"`
}

// History is GET /api/robots/{id}/history (contracts/schemas/history.schema.json).
type History struct {
	RobotID  string            `json:"robot_id"`
	From     int64             `json:"from"`
	To       int64             `json:"to"`
	BucketMs int64             `json:"bucket_ms"`
	Source   string            `json:"source"` // "raw" or "1m"
	T        []int64           `json:"t"`      // bucket start times, ms
	Series   map[string]Series `json:"series"`
}

// TargetPoints is about how many points a chart needs: one per 1-2 pixels of a panel chart.
const TargetPoints = 300

var buckets = []time.Duration{time.Second, 5 * time.Second, 10 * time.Second, 15 * time.Second,
	30 * time.Second, time.Minute, 2 * time.Minute, 5 * time.Minute, 10 * time.Minute,
	15 * time.Minute, 30 * time.Minute, time.Hour}

// BucketFor picks the smallest "round" bucket that gives at most TargetPoints points.
// 15 min → 5 s, 1 h → 15 s, 6 h → 2 min, 24 h → 5 min.
func BucketFor(window time.Duration) time.Duration {
	for _, b := range buckets {
		if window/b <= TargetPoints {
			return b
		}
	}
	return buckets[len(buckets)-1]
}

type Queries struct{ pool *pgxpool.Pool }

func NewQueries(pool *pgxpool.Pool) *Queries { return &Queries{pool: pool} }

// RobotHistory returns avg/min/max per bucket of every charted channel for one robot over
// [to-window, to]. Buckets under a minute come from raw rows; a minute or more come from
// the 1-minute continuous aggregate, which is what keeps a 24-hour chart fast.
func (q *Queries) RobotHistory(ctx context.Context, robotID string, window time.Duration, to time.Time) (*History, error) {
	bucket := BucketFor(window)
	from := to.Add(-window)
	h := &History{RobotID: robotID, From: from.UnixMilli(), To: to.UnixMilli(),
		BucketMs: bucket.Milliseconds(), Series: map[string]Series{}}

	var sql string
	if bucket < time.Minute {
		h.Source = "raw"
		sql = "SELECT time_bucket($1::interval, time) AS b"
		for _, c := range Channels {
			sql += fmt.Sprintf(", avg(%[1]s), min(%[1]s), max(%[1]s)", c.column)
		}
		sql += " FROM telemetry WHERE robot_id = $2 AND time >= $3 AND time <= $4 GROUP BY b ORDER BY b"
	} else {
		h.Source = "1m"
		// Re-bucket the minutes. The average of averages is weighted by sample count, so a
		// minute with 20 samples doesn't count as much as one with 60.
		sql = "SELECT time_bucket($1::interval, bucket) AS b"
		for _, c := range Channels {
			sql += fmt.Sprintf(", sum(%[1]s_avg * samples) / sum(samples), min(%[1]s_min), max(%[1]s_max)", c.column)
		}
		sql += " FROM telemetry_1m WHERE robot_id = $2 AND bucket >= $3 AND bucket <= $4 GROUP BY b ORDER BY b"
	}

	rows, err := q.pool.Query(ctx, sql, bucket, robotID, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	series := make([]Series, len(Channels))
	for rows.Next() {
		var b time.Time
		vals := make([]float64, 3*len(Channels))
		dest := []any{&b}
		for i := range vals {
			dest = append(dest, &vals[i])
		}
		if err := rows.Scan(dest...); err != nil {
			return nil, err
		}
		h.T = append(h.T, b.UnixMilli())
		for i := range Channels {
			s := &series[i]
			s.Avg = append(s.Avg, round(vals[3*i]))
			s.Min = append(s.Min, round(vals[3*i+1]))
			s.Max = append(s.Max, round(vals[3*i+2]))
		}
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if h.T == nil {
		h.T = []int64{}
	}
	for i, c := range Channels {
		s := series[i]
		if s.Avg == nil {
			s = Series{Avg: []float64{}, Min: []float64{}, Max: []float64{}}
		}
		h.Series[c.Name] = s
	}
	return h, nil
}

// KPIs is GET /api/kpis (contracts/schemas/kpis.schema.json).
type KPIs struct {
	WindowMinutes int `json:"window_minutes"`
	Robots        int `json:"robots"`
	// Availability and Utilization are 0-1, or null before there's any data.
	Availability  *float64 `json:"availability"`
	Utilization   *float64 `json:"utilization"`
	AlarmsPerHour float64  `json:"alarms_per_hour"`
	DistanceKm    float64  `json:"distance_km"`
	// Task KPIs count PICK and MOVE_TOTE work (not charging).
	TasksDone        int      `json:"tasks_done"`
	TasksPerHour     float64  `json:"tasks_per_hour"`
	TimeToAssignS    *float64 `json:"time_to_assign_s"`    // mean created -> assigned
	EnergyPerTaskPct *float64 `json:"energy_per_task_pct"` // mean battery used per finished task
}

// FleetKPIs summarizes the last `window` from the 1-minute aggregate and the events table.
//
//   - availability: share of robot-time that was online and not faulted or e-stopped. A
//     robot that stops reporting (offline) produces no samples, so its missing seconds count
//     against availability. Expected robot-seconds = robots seen x seconds the fleet was
//     reporting, where each minute counts as many seconds as its busiest robot reported (so
//     the minute in progress, or the first minute after start-up, isn't counted as a full 60).
//     Limitation: a minute in which *no* robot reported doesn't count at all.
//   - utilization: share of online time spent navigating or working.
//   - distance: sum of speed samples (1 Hz, so metres).
func (q *Queries) FleetKPIs(ctx context.Context, window time.Duration, now time.Time) (*KPIs, error) {
	from := now.Add(-window)
	k := &KPIs{WindowMinutes: int(window.Minutes())}
	var samples, busy, faulted, fleetSeconds int64
	var distance float64
	err := q.pool.QueryRow(ctx, `
		WITH minutes AS (
			SELECT bucket, max(samples) AS fleet_seconds, sum(samples) AS samples,
			       sum(busy) AS busy, sum(faulted) AS faulted, sum(distance_m) AS distance_m
			FROM telemetry_1m WHERE bucket >= $1 AND bucket <= $2 GROUP BY bucket)
		SELECT (SELECT count(DISTINCT robot_id) FROM telemetry_1m WHERE bucket >= $1 AND bucket <= $2),
		       coalesce(sum(fleet_seconds), 0), coalesce(sum(samples), 0), coalesce(sum(busy), 0),
		       coalesce(sum(faulted), 0), coalesce(sum(distance_m), 0)
		FROM minutes`, from, now).
		Scan(&k.Robots, &fleetSeconds, &samples, &busy, &faulted, &distance)
	if err != nil {
		return nil, err
	}
	if expected := int64(k.Robots) * fleetSeconds; expected > 0 {
		a := round(min(1, float64(samples-faulted)/float64(expected)))
		k.Availability = &a
	}
	if samples > 0 {
		u := round(float64(busy) / float64(samples))
		k.Utilization = &u
	}
	k.DistanceKm = round(distance / 1000)

	var raised int64
	if err := q.pool.QueryRow(ctx, `SELECT count(*) FROM events
		WHERE kind = 'alarm.raised' AND time >= $1 AND time <= $2`, from, now).Scan(&raised); err != nil {
		return nil, err
	}
	k.AlarmsPerHour = round(float64(raised) / window.Hours())

	// Time to assign is measured on the latest assignment (a requeued task's clock restarts
	// at its creation, so requeues show up as slower assignment, which they are), for tasks
	// created inside the window. Otherwise tasks left queued while the server was stopped
	// count hours of downtime as waiting the moment it starts again.
	if err := q.pool.QueryRow(ctx, `
		SELECT (SELECT count(*) FROM tasks WHERE kind <> 'CHARGE' AND status = 'done' AND finished_at >= $1 AND finished_at <= $2),
		       (SELECT avg(extract(epoch FROM assigned_at - created_at)) FROM tasks
		         WHERE kind <> 'CHARGE' AND created_at >= $1 AND assigned_at <= $2),
		       (SELECT avg(energy_pct) FROM tasks
		         WHERE kind <> 'CHARGE' AND status = 'done' AND finished_at >= $1 AND finished_at <= $2)`,
		from, now).Scan(&k.TasksDone, &k.TimeToAssignS, &k.EnergyPerTaskPct); err != nil {
		return nil, err
	}
	k.TasksPerHour = round(float64(k.TasksDone) / window.Hours())
	for _, p := range []*float64{k.TimeToAssignS, k.EnergyPerTaskPct} {
		if p != nil {
			*p = round(*p)
		}
	}
	return k, nil
}

// NextIDs returns the highest alarm and incident numbers already recorded, so ids stay
// unique across server restarts (AL-0042 is never reused for a different alarm).
func (q *Queries) NextIDs(ctx context.Context) (alarm, incident int, err error) {
	err = q.pool.QueryRow(ctx, `
		SELECT
		  coalesce(max(substring(ref FROM 4)::int) FILTER (WHERE kind = 'alarm.raised'), 0),
		  coalesce(max(substring(ref FROM 4)::int) FILTER (WHERE kind = 'incident.opened'), 0)
		FROM events WHERE kind IN ('alarm.raised', 'incident.opened')`).Scan(&alarm, &incident)
	return alarm, incident, err
}

func round(v float64) float64 {
	const p = 1000
	if v < 0 {
		return -float64(int64(-v*p+0.5)) / p
	}
	return float64(int64(v*p+0.5)) / p
}
