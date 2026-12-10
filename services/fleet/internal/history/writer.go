package history

import (
	"context"
	"encoding/json"
	"log/slog"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// Event is one row of the events table.
type Event struct {
	Time    time.Time
	Kind    string
	RobotID string // "" for fleet-wide events
	Ref     string
	Actor   string
	Details map[string]any
}

// WriterStats is what the writer has done since it started.
type WriterStats struct {
	Written      int64         // telemetry rows stored
	Dropped      int64         // telemetry rows thrown away because the buffer was full
	Thinned      int64         // samples not stored because history keeps ~1 per second
	Events       int64         // event rows stored
	Buffered     int           // telemetry rows waiting right now
	LastFlush    time.Duration // how long the last COPY took
	FailedFlushs int64
}

const (
	// FlushEvery and FlushRows: write once a second, or sooner if 500 rows are waiting.
	FlushEvery = time.Second
	FlushRows  = 500
	// MaxBuffered bounds memory if the database is slow or down: about 100 s of a 200-robot
	// fleet. Past this the oldest rows are dropped (and counted) so the live view never waits
	// for the database.
	MaxBuffered = 20_000
)

// Writer buffers telemetry and events in memory and writes them in batches with COPY, the
// fastest way to load rows into Postgres. Add never blocks: the live path (MQTT → WebSocket)
// must not slow down because the database did.
type Writer struct {
	pool *pgxpool.Pool
	log  *slog.Logger

	mu     sync.Mutex
	rows   []telemetry.Telemetry
	events []Event
	stats  WriterStats
	kick   chan struct{}
	last   map[string]kept // the last sample stored per robot, for thinning
}

type kept struct {
	t     int64
	state string
	task  string
}

// HistoryInterval: history keeps about one sample per robot per second, whatever rate the
// robots report at. The live view gets every sample; storage, the 1 Hz KPIs (distance is a sum
// of speed samples) and replay stay the same at 2 Hz or 10 Hz. A sample that changes the
// robot's state or task is always kept, so history never misses when something changed.
// 900 ms rather than 1000 so 1 Hz telemetry with a little jitter is never thinned.
const HistoryInterval = 900 * time.Millisecond

func NewWriter(pool *pgxpool.Pool, log *slog.Logger) *Writer {
	return &Writer{pool: pool, log: log, kick: make(chan struct{}, 1), last: map[string]kept{}}
}

// Add queues one telemetry message.
func (w *Writer) Add(t telemetry.Telemetry) {
	w.mu.Lock()
	k := kept{t: t.T, state: t.State}
	if t.TaskID != nil {
		k.task = *t.TaskID
	}
	if prev, ok := w.last[t.RobotID]; ok && k.state == prev.state && k.task == prev.task &&
		k.t >= prev.t && k.t-prev.t < HistoryInterval.Milliseconds() {
		w.stats.Thinned++
		w.mu.Unlock()
		return
	}
	w.last[t.RobotID] = k
	if len(w.rows) >= MaxBuffered {
		// Drop the oldest: when the database comes back, recent history is worth more.
		w.rows = w.rows[1:]
		w.stats.Dropped++
	}
	w.rows = append(w.rows, t)
	full := len(w.rows) >= FlushRows
	w.mu.Unlock()
	if full {
		select {
		case w.kick <- struct{}{}:
		default:
		}
	}
}

// AddEvent queues one event. Events are rare, so they're never dropped.
func (w *Writer) AddEvent(e Event) {
	w.mu.Lock()
	w.events = append(w.events, e)
	w.mu.Unlock()
}

// Stats returns a copy of the counters.
func (w *Writer) Stats() WriterStats {
	w.mu.Lock()
	defer w.mu.Unlock()
	s := w.stats
	s.Buffered = len(w.rows)
	return s
}

// Run flushes every second (or when 500 rows are waiting) until ctx ends, then flushes once
// more so a clean shutdown loses nothing.
func (w *Writer) Run(ctx context.Context) {
	tick := time.NewTicker(FlushEvery)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			final, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			w.Flush(final)
			cancel()
			return
		case <-tick.C:
		case <-w.kick:
		}
		w.Flush(ctx)
	}
}

// Flush writes everything buffered. On failure the rows go back to the front of the buffer
// (still bounded by MaxBuffered) to be retried on the next flush.
func (w *Writer) Flush(ctx context.Context) {
	w.mu.Lock()
	rows, events := w.rows, w.events
	w.rows, w.events = nil, nil
	w.mu.Unlock()
	if len(rows) == 0 && len(events) == 0 {
		return
	}

	start := time.Now()
	err := w.copy(ctx, rows, events)
	took := time.Since(start)

	w.mu.Lock()
	defer w.mu.Unlock()
	if err != nil {
		w.stats.FailedFlushs++
		w.rows = append(rows, w.rows...)
		if over := len(w.rows) - MaxBuffered; over > 0 {
			w.rows = w.rows[over:]
			w.stats.Dropped += int64(over)
		}
		w.events = append(events, w.events...)
		w.log.Warn("history write failed; will retry", "err", err, "buffered", len(w.rows))
		return
	}
	w.stats.Written += int64(len(rows))
	w.stats.Events += int64(len(events))
	w.stats.LastFlush = took
}

var telemetryColumns = []string{"time", "robot_id", "model", "state", "x", "y", "theta", "speed",
	"soc", "battery_temp", "motor_temp", "rssi", "loc_confidence", "payload_kg", "task_id", "error_codes"}

func (w *Writer) copy(ctx context.Context, rows []telemetry.Telemetry, events []Event) error {
	// Both batches in one transaction: either all of this flush is stored or none of it.
	return pgx.BeginFunc(ctx, w.pool, func(tx pgx.Tx) error {
		if len(rows) > 0 {
			_, err := tx.CopyFrom(ctx, pgx.Identifier{"telemetry"}, telemetryColumns,
				pgx.CopyFromSlice(len(rows), func(i int) ([]any, error) {
					t := rows[i]
					return []any{time.UnixMilli(t.T), t.RobotID, t.Model, t.State,
						t.Pose.X, t.Pose.Y, t.Pose.Theta, t.Speed, t.Battery.SOC, t.Battery.Temp,
						t.MotorTempMax, t.WifiRSSI, t.LocConfidence, t.PayloadKg, t.TaskID,
						t.ErrorCodes}, nil
				}))
			if err != nil {
				return err
			}
		}
		if len(events) > 0 {
			_, err := tx.CopyFrom(ctx, pgx.Identifier{"events"},
				[]string{"time", "kind", "robot_id", "ref", "actor", "details"},
				pgx.CopyFromSlice(len(events), func(i int) ([]any, error) {
					e := events[i]
					details, err := json.Marshal(e.Details)
					if err != nil {
						return nil, err
					}
					return []any{e.Time, e.Kind, nullable(e.RobotID), nullable(e.Ref),
						nullable(e.Actor), details}, nil
				}))
			if err != nil {
				return err
			}
		}
		return nil
	})
}

func nullable(s string) *string {
	if s == "" {
		return nil
	}
	return &s
}
