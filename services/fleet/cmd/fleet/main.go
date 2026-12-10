// Command fleet is the fleet server: it ingests robot telemetry from MQTT, keeps the live
// state of the fleet, raises alarms, dispatches tasks and operator commands to robots,
// streams it all to consoles over WebSockets, and stores history and tasks in TimescaleDB.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/api"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/hub"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/tasks"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// redactURL hides any password in a URL before it's logged (MQTT_URL can carry credentials).
func redactURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "(unparseable URL)"
	}
	return u.Redacted()
}

func env(key, fallback string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return fallback
}

func main() {
	log := slog.New(slog.NewTextHandler(os.Stdout, nil))
	addr := env("FLEET_ADDR", "127.0.0.1:8090")
	broker := env("MQTT_URL", "tcp://127.0.0.1:1883")
	// Browser origins allowed to open the WebSocket (host[:port]); the Vite dev server by default.
	origins := strings.Split(env("FLEET_ALLOWED_ORIGINS", "localhost:5273,127.0.0.1:5273"), ",")
	// Demo mode enables fault injection from the console. Off unless asked for.
	demo := env("FLEET_DEMO", "") == "1"
	// The shared public demo: rate limits per visitor and a reset every 30 minutes. Behind
	// Caddy, FLEET_TRUST_PROXY=1 lets the limiter see each visitor's address.
	public := env("FLEET_PUBLIC", "") == "1"
	trustProxy := env("FLEET_TRUST_PROXY", "") == "1"
	sitePath := env("FLEET_SITE", "../../contracts/site-atx1.json")
	modelsPath := env("FLEET_ROBOT_MODELS", "../../contracts/robot-models.json")
	// The background order generator; FLEET_GENERATE=0 leaves the queue to operators.
	generate := env("FLEET_GENERATE", "1") == "1"
	// The local default matches deploy/compose.dev.yaml. Production sets FLEET_DATABASE_URL.
	dbURL := env("FLEET_DATABASE_URL", "postgres://fleet:"+url.QueryEscape(env("POSTGRES_PASSWORD", "fleet-dev"))+
		"@127.0.0.1:5434/fleet")

	floor, err := site.Load(sitePath)
	if err != nil {
		log.Error("can't start without the site map", "err", err, "path", sitePath)
		os.Exit(1)
	}
	models, err := dispatch.LoadModels(modelsPath)
	if err != nil {
		log.Error("can't start without the robot models", "err", err, "path", modelsPath)
		os.Exit(1)
	}

	// Ctrl-C / SIGTERM cancel ctx, which starts a graceful shutdown.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	// pgxpool connects lazily, so the server starts (and the live view works) even if the
	// database isn't up yet; history is written once it is.
	pool, err := pgxpool.New(ctx, dbURL)
	if err != nil {
		log.Error("bad database URL", "err", err) // never log the URL itself: it has the password
		os.Exit(1)
	}
	defer pool.Close()
	writer := history.NewWriter(pool, log)
	queries := history.NewQueries(pool)

	store := fleet.NewStore()
	engine := alarms.NewEngine(floor)
	engine.Observe(func(tr alarms.Transition) { writer.AddEvent(history.FromTransition(tr)) })

	// The task manager needs the database (tasks are stored with a version check), so it
	// starts once the database is ready; until then task and command requests get 503.
	var sub *ingest.Subscriber
	manager := tasks.NewManager(tasks.Config{
		Planner: dispatch.NewPlanner(floor, models), Repo: tasks.NewPGRepo(pool), Fleet: store,
		Publish: tasks.PublisherFunc(func(id string, p []byte) error { return sub.PublishCommand(id, p) }),
		Alarms:  engine, Record: writer.AddEvent, Log: log, Seed: uint64(time.Now().UnixNano()), Generate: generate,
	})

	var historyReady atomic.Bool
	// prepare's own context only bounds the startup queries; the task manager runs for the
	// life of the server (ctx).
	prepare := func(pctx context.Context) error {
		applied, err := history.Migrate(pctx, pool)
		if err != nil {
			return err
		}
		a, i, err := queries.NextIDs(pctx)
		if err != nil {
			return err
		}
		engine.ResumeIDs(a, i)
		historyReady.Store(true)
		log.Info("history database ready", "migrations_applied", applied, "next_alarm", a+1)
		go func() {
			if err := manager.Run(ctx); err != nil {
				log.Error("task manager stopped", "err", err)
			}
		}()
		return nil
	}
	// Try for a few seconds before taking traffic, so alarm ids continue from the history.
	// If the database is still down, keep trying in the background.
	first, cancel := context.WithTimeout(ctx, 10*time.Second)
	if err := prepare(first); err != nil {
		log.Warn("history database not ready yet; retrying in the background", "err", err)
		go func() {
			for wait := 2 * time.Second; ctx.Err() == nil; wait = min(wait*2, 30*time.Second) {
				select {
				case <-ctx.Done():
					return
				case <-time.After(wait):
				}
				if err := prepare(ctx); err == nil {
					return
				}
			}
		}()
	}
	cancel()

	var writerDone sync.WaitGroup
	writerDone.Go(func() { writer.Run(ctx) }) // flushes once more on shutdown
	go func() {
		tick := time.NewTicker(30 * time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				s := writer.Stats()
				log.Info("history", "rows_written", s.Written, "rows_thinned", s.Thinned, "rows_dropped", s.Dropped, "buffered", s.Buffered,
					"events", s.Events, "last_flush_ms", s.LastFlush.Milliseconds(), "failed_flushes", s.FailedFlushs)
			}
		}
	}()

	stats := ingest.NewStats()
	sub = ingest.Connect(broker, store, engine, stats, ingest.Handlers{
		Record: writer.Add, OnAck: manager.OnAck, OnTaskEvent: manager.OnTaskEvent}, log)
	go sub.LogSummaries(ctx, 10*time.Second)

	go func() { // OFFLINE for robots that went silent without a Last Will
		tick := time.NewTicker(time.Second)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case now := <-tick.C:
				engine.Tick(now)
			}
		}
	}()

	var publicCfg *hub.Public
	if public {
		const resetEvery = 30 * time.Minute
		publicCfg = &hub.Public{ResetEveryS: int(resetEvery.Seconds())}
		go manager.RunDemoResets(ctx, resetEvery, func(err error) { log.Warn("demo reset", "err", err) })
	}
	h := hub.New(store, engine, hub.Config{SiteID: telemetry.Site, Demo: demo, Public: publicCfg,
		Origins: origins, Dispatch: manager}, log)
	go h.Run(ctx, 100*time.Millisecond)
	go func() { // fan-out stats for the log (and the load test)
		const every = 30 * time.Second
		tick := time.NewTicker(every)
		defer tick.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-tick.C:
				s := h.TakeStats()
				var avg time.Duration
				if s.Flushes > 0 {
					avg = s.TotalTime / time.Duration(s.Flushes)
				}
				log.Info("websocket", "consoles", s.Clients, "msgs_per_s", s.Messages/int64(every.Seconds()),
					"kb_per_s", s.Bytes/1024/int64(every.Seconds()), "dropped", s.Dropped,
					"flush_avg_us", avg.Microseconds(), "flush_max_us", s.MaxFlush.Microseconds())
			}
		}
	}()

	mux := http.NewServeMux()
	mux.Handle("/", api.NewHandler(api.Deps{Stats: stats, BrokerUp: sub.Connected, Alarms: engine,
		Demo: demo, Public: public, TrustProxy: trustProxy, PublishFault: sub.PublishFault, Log: log,
		History: queries, HistoryReady: historyReady.Load, RecordEvent: writer.AddEvent, Tasks: manager}))
	mux.Handle("GET /ws", h)
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		log.Info("fleet server listening", "addr", addr, "broker", redactURL(broker), "demo", demo,
			"public", public)
		if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Error("http server failed", "err", err)
			stop()
		}
	}()

	<-ctx.Done()
	log.Info("shutting down")
	shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = srv.Shutdown(shutdownCtx)
	sub.Close()
	writerDone.Wait() // last batch is written before the pool closes
}
