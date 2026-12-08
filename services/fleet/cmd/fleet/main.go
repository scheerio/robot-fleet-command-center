// Command fleet is the fleet server: it ingests robot telemetry from MQTT, keeps the live
// state of the fleet, raises alarms, and streams it all to consoles over WebSockets.
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/api"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/hub"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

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
	sitePath := env("FLEET_SITE", "../../contracts/site-atx1.json")

	floor, err := site.Load(sitePath)
	if err != nil {
		log.Error("can't start without the site map", "err", err, "path", sitePath)
		os.Exit(1)
	}

	// Ctrl-C / SIGTERM cancel ctx, which starts a graceful shutdown.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	store := fleet.NewStore()
	engine := alarms.NewEngine(floor)
	stats := ingest.NewStats()
	sub := ingest.Connect(broker, store, engine, stats, log)
	defer sub.Close()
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

	h := hub.New(store, engine, hub.Config{SiteID: telemetry.Site, Demo: demo, Origins: origins}, log)
	go h.Run(ctx, 100*time.Millisecond)

	mux := http.NewServeMux()
	mux.Handle("/", api.NewHandler(api.Deps{Stats: stats, BrokerUp: sub.Connected, Alarms: engine,
		Demo: demo, PublishFault: sub.PublishFault, Log: log}))
	mux.Handle("GET /ws", h)
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		log.Info("fleet server listening", "addr", addr, "broker", broker, "demo", demo)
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
}
