package history

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"math"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/contracttest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dbtest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

var quiet = slog.New(slog.NewTextHandler(io.Discard, nil))

func migrated(t testing.TB) *pgxpool.Pool {
	return dbtest.New(t, func(ctx context.Context, p *pgxpool.Pool) error {
		_, err := Migrate(ctx, p)
		return err
	})
}

// sample is robot `id` at time `at`, with battery falling 1 % a minute from 90 %.
func sample(id, state string, at time.Time, start time.Time) telemetry.Telemetry {
	minutes := at.Sub(start).Minutes()
	return telemetry.Telemetry{RobotID: id, Model: "AMR", T: at.UnixMilli(), State: state,
		Pose: telemetry.Pose{X: 10, Y: 12}, Speed: 1, Battery: telemetry.Battery{SOC: 90 - minutes, Temp: 30},
		MotorTempMax: 40, WifiRSSI: -60, LocConfidence: 0.97, ErrorCodes: []string{}}
}

func TestStatementSplitting(t *testing.T) {
	got := statements("-- comment\nCREATE TABLE a (\n  x int\n);\n\nSELECT f('a',\n 1);\n")
	if len(got) != 2 || got[0] != "CREATE TABLE a (\n  x int\n);" || got[1] != "SELECT f('a',\n 1);" {
		t.Errorf("statements = %q", got)
	}
}

func TestBucketFor(t *testing.T) {
	cases := []struct {
		window time.Duration
		want   time.Duration
	}{
		{15 * time.Minute, 5 * time.Second},
		{time.Hour, 15 * time.Second},
		{6 * time.Hour, 2 * time.Minute},
		{24 * time.Hour, 5 * time.Minute},
		{1000 * time.Hour, time.Hour},
	}
	for _, c := range cases {
		if got := BucketFor(c.window); got != c.want {
			t.Errorf("BucketFor(%v) = %v, want %v", c.window, got, c.want)
		}
	}
}

func TestWriterKeepsRowsWhenTheDatabaseIsDown(t *testing.T) {
	// Nothing listens on port 1, so every flush fails fast.
	pool, err := pgxpool.New(context.Background(), "postgres://x@127.0.0.1:1/x?connect_timeout=1")
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	w := NewWriter(pool, quiet)
	start := time.Now()
	for i := range MaxBuffered + 50 {
		w.Add(sample("AMR-01", "IDLE", start.Add(time.Duration(i)*time.Second), start))
	}
	w.Flush(context.Background())
	s := w.Stats()
	if s.Buffered != MaxBuffered || s.Dropped != 50 || s.Written != 0 || s.FailedFlushs != 1 {
		t.Errorf("stats = %+v; want the newest %d rows kept for retry and 50 dropped", s, MaxBuffered)
	}
}

func TestWriterKeepsAboutOneSamplePerSecond(t *testing.T) {
	start := time.UnixMilli(1_800_000_000_000)
	at := func(ms int) time.Time { return start.Add(time.Duration(ms) * time.Millisecond) }
	task := "T-0001"
	withTask := func(s telemetry.Telemetry) telemetry.Telemetry { s.TaskID = &task; return s }
	cases := []struct {
		name    string
		samples []telemetry.Telemetry
		kept    int
	}{
		{"1 Hz with jitter: all kept", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(0), start), sample("AMR-01", "IDLE", at(950), start),
			sample("AMR-01", "IDLE", at(1920), start)}, 3},
		{"2 Hz: every other one", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(0), start), sample("AMR-01", "IDLE", at(500), start),
			sample("AMR-01", "IDLE", at(1000), start), sample("AMR-01", "IDLE", at(1500), start)}, 2},
		{"a state change is always kept", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(0), start), sample("AMR-01", "FAULT", at(500), start)}, 2},
		{"a task change is always kept", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(0), start), withTask(sample("AMR-01", "IDLE", at(500), start))}, 2},
		{"robots are thinned separately", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(0), start), sample("AMR-02", "IDLE", at(100), start)}, 2},
		{"an older sample (clock jump) is kept", []telemetry.Telemetry{
			sample("AMR-01", "IDLE", at(5000), start), sample("AMR-01", "IDLE", at(4800), start)}, 2},
	}
	for _, c := range cases {
		w := NewWriter(nil, quiet)
		for _, s := range c.samples {
			w.Add(s)
		}
		if s := w.Stats(); s.Buffered != c.kept || s.Thinned != int64(len(c.samples)-c.kept) {
			t.Errorf("%s: kept %d, thinned %d; want %d kept", c.name, s.Buffered, s.Thinned, c.kept)
		}
	}
}

func TestMigrationsApplyOnceAndSetUpTimescale(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	again, err := Migrate(ctx, pool)
	if err != nil || len(again) != 0 {
		t.Fatalf("second run applied %v (err %v), want nothing", again, err)
	}
	var hypertables, jobs int
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM timescaledb_information.hypertables`).Scan(&hypertables)
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM timescaledb_information.jobs
		WHERE proc_name IN ('policy_compression', 'policy_retention', 'policy_refresh_continuous_aggregate')`).Scan(&jobs)
	// telemetry + events (+ the aggregate's internal hypertable)
	if hypertables < 2 {
		t.Errorf("hypertables = %d", hypertables)
	}
	// compression + 3 retention + 1 refresh
	if jobs != 5 {
		t.Errorf("policy jobs = %d, want 5", jobs)
	}
}

func TestInsertQueryAggregate(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	w := NewWriter(pool, quiet)
	// Aligned to 5 minutes, so the 24-hour view (5-minute buckets) holds exactly two buckets.
	end := time.Now().Truncate(5 * time.Minute)
	start := end.Add(-10 * time.Minute)
	for at := start; at.Before(end); at = at.Add(time.Second) {
		w.Add(sample("AMR-01", "NAVIGATING", at, start))
		w.Add(sample("AMR-02", "IDLE", at, start))
	}
	w.Flush(ctx)
	if s := w.Stats(); s.Written != 1200 || s.Buffered != 0 {
		t.Fatalf("writer stats = %+v", s)
	}

	t.Run("short windows read raw rows", func(t *testing.T) {
		h, err := NewQueries(pool).RobotHistory(ctx, "AMR-01", 15*time.Minute, end)
		if err != nil {
			t.Fatal(err)
		}
		soc := h.Series["battery.soc"]
		if h.Source != "raw" || h.BucketMs != 5000 || len(h.T) != 120 || len(soc.Avg) != 120 {
			t.Fatalf("source=%s bucket=%d points=%d", h.Source, h.BucketMs, len(h.T))
		}
		// First 5 s bucket: samples at 0..4 s, battery 90 → 89.93 %.
		if soc.Max[0] != 90 || math.Abs(soc.Min[0]-(90-4.0/60)) > 0.001 {
			t.Errorf("first bucket max/min = %v/%v", soc.Max[0], soc.Min[0])
		}
	})

	t.Run("long windows read the 1-minute aggregate, before and after it is materialized", func(t *testing.T) {
		q := NewQueries(pool)
		before, err := q.RobotHistory(ctx, "AMR-01", 24*time.Hour, end)
		if err != nil {
			t.Fatal(err)
		}
		// Real-time aggregation: nothing is materialized yet, but the data is there.
		if before.Source != "1m" || len(before.T) != 2 { // 10 minutes in 5-minute buckets
			t.Fatalf("before refresh: source=%s points=%d", before.Source, len(before.T))
		}
		if _, err := pool.Exec(ctx, `CALL refresh_continuous_aggregate('telemetry_1m', NULL, NULL)`); err != nil {
			t.Fatal(err)
		}
		after, err := q.RobotHistory(ctx, "AMR-01", 24*time.Hour, end)
		if err != nil {
			t.Fatal(err)
		}
		if got, want := after.Series["battery.soc"].Avg, before.Series["battery.soc"].Avg; got[0] != want[0] {
			t.Errorf("materialized avg %v != real-time avg %v", got, want)
		}
		// First 5 minutes: battery 90 → 85, so the average is ~87.5.
		if avg := after.Series["battery.soc"].Avg[0]; math.Abs(avg-87.508) > 0.01 {
			t.Errorf("5-minute average = %v, want ~87.5", avg)
		}
	})

	t.Run("KPIs", func(t *testing.T) {
		w.AddEvent(Event{Time: end.Add(-time.Minute), Kind: "alarm.raised", RobotID: "AMR-01", Ref: "AL-0007"})
		w.AddEvent(Event{Time: end.Add(-time.Minute), Kind: "incident.opened", Ref: "IN-0003"})
		w.Flush(ctx)
		q := NewQueries(pool)
		k, err := q.FleetKPIs(ctx, time.Hour, end)
		if err != nil {
			t.Fatal(err)
		}
		// Both robots reported every second for 10 minutes; one was busy the whole time.
		if k.Robots != 2 || *k.Availability != 1 || *k.Utilization != 0.5 || k.AlarmsPerHour != 1 {
			t.Errorf("kpis = %+v (availability %v, utilization %v)", k, *k.Availability, *k.Utilization)
		}
		if k.DistanceKm != 1.2 { // two robots at 1 m/s for 600 s
			t.Errorf("distance = %v km", k.DistanceKm)
		}
		a, i, err := q.NextIDs(ctx)
		if err != nil || a != 7 || i != 3 {
			t.Errorf("NextIDs = %d, %d, %v", a, i, err)
		}
	})
}

func TestKPIsRightAfterStartUp(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	w := NewWriter(pool, quiet)
	// The fleet has only been up for 5 seconds of the current minute, all healthy.
	now := time.Now().Truncate(time.Minute).Add(5 * time.Second)
	for at := now.Add(-5 * time.Second); at.Before(now); at = at.Add(time.Second) {
		for _, id := range []string{"AMR-01", "AMR-02"} {
			w.Add(sample(id, "IDLE", at, at))
		}
	}
	w.Flush(ctx)
	k, err := NewQueries(pool).FleetKPIs(ctx, time.Hour, now)
	if err != nil {
		t.Fatal(err)
	}
	if *k.Availability != 1 {
		t.Errorf("availability = %v, want 1 (a partial minute is not missing data)", *k.Availability)
	}
}

func TestKPIsCountOfflineAndFaultedTime(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	w := NewWriter(pool, quiet)
	end := time.Now().Truncate(time.Minute)
	start := end.Add(-10 * time.Minute)
	for at := start; at.Before(end); at = at.Add(time.Second) {
		w.Add(sample("AMR-01", "WORKING", at, start))
		// AMR-02 is offline for the second half (no samples) and faulted for 1 minute.
		if at.Before(start.Add(5 * time.Minute)) {
			state := "IDLE"
			if at.Before(start.Add(time.Minute)) {
				state = "FAULT"
			}
			w.Add(sample("AMR-02", state, at, start))
		}
	}
	w.Flush(ctx)
	k, err := NewQueries(pool).FleetKPIs(ctx, time.Hour, end)
	if err != nil {
		t.Fatal(err)
	}
	// Expected 2 robots x 600 s = 1200 s; available = 600 (AMR-01) + 300 - 60 (AMR-02) = 840.
	if *k.Availability != 0.7 {
		t.Errorf("availability = %v, want 0.7", *k.Availability)
	}
	// Online 900 s, busy 600 s.
	if math.Abs(*k.Utilization-0.667) > 0.001 {
		t.Errorf("utilization = %v, want 0.667", *k.Utilization)
	}
}

// The M3 targets: a 1-hour chart loads in < 300 ms, and the writer keeps up with 200 robots.
func TestPerformanceAt200Robots(t *testing.T) {
	if testing.Short() {
		t.Skip("slow")
	}
	pool := migrated(t)
	ctx := context.Background()
	const robots = 200
	end := time.Now().Truncate(time.Minute) // aligned, so the hour is exactly 240 buckets
	start := end.Add(-time.Hour)

	// Writer throughput: two minutes of a 200-robot fleet, as fast as it will go.
	w := NewWriter(pool, quiet)
	began := time.Now()
	n := 0
	for at := start; at.Before(start.Add(2 * time.Minute)); at = at.Add(time.Second) {
		for r := range robots {
			w.Add(sample(robotID(r), "NAVIGATING", at, start))
			n++
		}
		w.Flush(ctx) // one flush per simulated second, as in production
	}
	rate := float64(n) / time.Since(began).Seconds()
	t.Logf("writer: %d rows at %.0f rows/s (a 200-robot fleet makes 200 rows/s)", n, rate)
	if s := w.Stats(); s.Dropped != 0 || s.Written != int64(n) {
		t.Fatalf("writer stats = %+v", s)
	}
	if rate < 10*robots {
		t.Errorf("writer manages %.0f rows/s, want at least 10x the fleet's %d rows/s", rate, robots)
	}

	// Fill the rest of the hour directly with COPY (fast setup), then time the 1-hour chart.
	_, err := pool.CopyFrom(ctx, pgx.Identifier{"telemetry"}, telemetryColumns,
		pgx.CopyFromFunc(func() func() ([]any, error) {
			at, r := start.Add(2*time.Minute), 0
			return func() ([]any, error) {
				if !at.Before(end) {
					return nil, nil
				}
				s := sample(robotID(r), "NAVIGATING", at, start)
				row := []any{time.UnixMilli(s.T), s.RobotID, s.Model, s.State, s.Pose.X, s.Pose.Y,
					s.Pose.Theta, s.Speed, s.Battery.SOC, s.Battery.Temp, s.MotorTempMax, s.WifiRSSI,
					s.LocConfidence, s.PayloadKg, s.TaskID, s.ErrorCodes}
				if r++; r == robots {
					r, at = 0, at.Add(time.Second)
				}
				return row, nil
			}
		}()))
	if err != nil {
		t.Fatal(err)
	}
	_, _ = pool.Exec(ctx, "ANALYZE telemetry")

	q := NewQueries(pool)
	var worst time.Duration
	for range 5 {
		began := time.Now()
		h, err := q.RobotHistory(ctx, "AMR-077", time.Hour, end)
		if err != nil {
			t.Fatal(err)
		}
		worst = max(worst, time.Since(began))
		if len(h.T) != 240 {
			t.Fatalf("points = %d, want 240", len(h.T))
		}
	}
	t.Logf("1-hour chart query over %d rows: worst of 5 = %v", robots*3600, worst)
	if worst > 300*time.Millisecond {
		t.Errorf("1-hour chart took %v, want < 300 ms", worst)
	}

	// Replay: every robot's samples over a window, as JSON (and gzipped, as the API sends it).
	for _, window := range []time.Duration{10 * time.Minute, MaxReplay} {
		var worst time.Duration
		var rep *Replay
		for range 3 {
			began := time.Now()
			r, err := q.Replay(ctx, end.Add(-window), end)
			if err != nil {
				t.Fatal(err)
			}
			worst, rep = max(worst, time.Since(began)), r
		}
		var raw, zipped bytes.Buffer
		_ = json.NewEncoder(&raw).Encode(rep)
		gz := gzip.NewWriter(&zipped)
		_, _ = gz.Write(raw.Bytes())
		_ = gz.Close()
		t.Logf("%v replay of %d robots (%d samples): worst of 3 = %v, %.1f MB JSON, %.2f MB gzipped",
			window, len(rep.Robots), robots*int(window.Seconds()), worst,
			float64(raw.Len())/1e6, float64(zipped.Len())/1e6)
		if len(rep.Robots) != robots || len(rep.Robots[0].T) != int(window.Seconds()) {
			t.Fatalf("replay: %d robots, %d samples each", len(rep.Robots), len(rep.Robots[0].T))
		}
		if window == 10*time.Minute && worst > time.Second {
			t.Errorf("10-minute replay of %d robots took %v, want < 1 s", robots, worst)
		}
	}
}

func robotID(i int) string {
	return "AMR-" + string(rune('0'+i/100)) + string(rune('0'+i/10%10)) + string(rune('0'+i%10))
}

func TestTaskKPIs(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	now := time.Now()
	ins := func(id, kind, status string, created, assigned, finished time.Duration, energy any) {
		t.Helper()
		var fin any
		if finished > 0 {
			fin = now.Add(-finished)
		}
		if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, kind, priority, status, version, robot_id, dropoff,
			work_s, created_at, assigned_at, finished_at, created_by, energy_pct)
			VALUES ($1, $2, 'P2', $3, 3, NULL, '{"label":"PK-1","x":1,"y":1}', 8, $4, $5, $6, 'test', $7)`,
			id, kind, status, now.Add(-created), now.Add(-assigned), fin, energy); err != nil {
			t.Fatal(err)
		}
	}
	ins("T-0001", "MOVE_TOTE", "done", 30*time.Minute, 30*time.Minute-2*time.Second, 28*time.Minute, 1.5)
	ins("T-0002", "PICK", "done", 20*time.Minute, 20*time.Minute-4*time.Second, 18*time.Minute, 2.5)
	ins("T-0003", "MOVE_TOTE", "failed", 10*time.Minute, 10*time.Minute-6*time.Second, 9*time.Minute, nil)
	ins("T-0004", "CHARGE", "done", 10*time.Minute, 10*time.Minute, 5*time.Minute, nil) // not work
	ins("T-0005", "MOVE_TOTE", "done", 3*time.Hour, 3*time.Hour, 2*time.Hour, 9.0)      // too old
	// Queued before a server restart, assigned just now: hours of downtime, not waiting.
	ins("T-0006", "PICK", "failed", 5*time.Hour, 2*time.Second, time.Second, nil)
	k, err := NewQueries(pool).FleetKPIs(ctx, 30*time.Minute+time.Second, now)
	if err != nil {
		t.Fatal(err)
	}
	if k.TasksDone != 2 || math.Abs(k.TasksPerHour-4) > 0.01 {
		t.Errorf("tasks done %d (%v/h), want 2 (4/h)", k.TasksDone, k.TasksPerHour)
	}
	if k.TimeToAssignS == nil || *k.TimeToAssignS != 4 {
		t.Errorf("time to assign = %v, want 4 s (2, 4, 6)", k.TimeToAssignS)
	}
	if k.EnergyPerTaskPct == nil || *k.EnergyPerTaskPct != 2 {
		t.Errorf("energy per task = %v, want 2 %%", k.EnergyPerTaskPct)
	}
}

func TestAudit(t *testing.T) {
	pool := migrated(t)
	ctx := context.Background()
	w := NewWriter(pool, quiet)
	at := time.Now().Add(-time.Minute)
	ev := func(kind, robot, ref, actor string, details map[string]any) {
		at = at.Add(time.Second)
		w.AddEvent(Event{Time: at, Kind: kind, RobotID: robot, Ref: ref, Actor: actor, Details: details})
	}
	ev("alarm.raised", "AMR-01", "AL-0001", "", map[string]any{"message": "Battery 24 %"}) // not audit
	ev("alarm.acked", "AMR-01", "AL-0001", "Ben", map[string]any{"message": "Battery 24 %"})
	ev("task.assigned", "AMR-02", "T-0001", "dispatcher", map[string]any{"summary": "dispatcher assigned T-0001 to AMR-02"})
	ev("command.issued", "AMR-02", "C-0001", "Ana", map[string]any{"summary": "Ana: Pause → AMR-02"})
	ev("command.accepted", "AMR-02", "C-0001", "AMR-02", map[string]any{"summary": "AMR-02 accepted C-0001 (Pause)"})
	ev("fault.injected", "", "", "", map[string]any{"fault": "AP_FAILURE"})
	w.Flush(ctx)
	q := NewQueries(pool)

	all, err := q.Audit(ctx, 50, "", false)
	if err != nil {
		t.Fatal(err)
	}
	var got []string
	for _, e := range all.Entries {
		got = append(got, e.Summary)
	}
	want := []string{"Demo controls injected AP_FAILURE on a random target", "AMR-02 accepted C-0001 (Pause)",
		"Ana: Pause → AMR-02", "dispatcher assigned T-0001 to AMR-02", "Ben acknowledged AL-0001 on AMR-01: Battery 24 %"}
	if strings.Join(got, "|") != strings.Join(want, "|") {
		t.Errorf("all:\n got %q\nwant %q", got, want)
	}
	people, _ := q.Audit(ctx, 50, "", true)
	if len(people.Entries) != 2 || people.Entries[0].Actor != "Ana" || people.Entries[1].Actor != "Ben" {
		t.Errorf("operator scope = %+v", people.Entries)
	}
	one, _ := q.Audit(ctx, 1, "AMR-02", false)
	if len(one.Entries) != 1 || one.Entries[0].Ref == nil || *one.Entries[0].Ref != "C-0001" {
		t.Errorf("robot filter + limit = %+v", one.Entries)
	}
	contracttest.ValidateValue(t, contracttest.Schema(t, "audit.schema.json"), all)
}
