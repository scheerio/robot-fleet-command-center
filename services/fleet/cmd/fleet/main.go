// Command fleet is the fleet server: it ingests robot telemetry from MQTT, keeps the live
// state of the fleet, and streams it to consoles over WebSockets.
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

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/api"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/hub"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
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

	// Ctrl-C / SIGTERM cancel ctx, which starts a graceful shutdown.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	store := fleet.NewStore()
	stats := ingest.NewStats()
	sub := ingest.Connect(broker, store, stats, log)
	defer sub.Close()
	go sub.LogSummaries(ctx, 10*time.Second)

	h := hub.New(store, telemetry.Site, origins, log)
	go h.Run(ctx, 100*time.Millisecond)

	mux := http.NewServeMux()
	mux.Handle("/", api.NewHandler(stats, sub.Connected))
	mux.Handle("GET /ws", h)
	srv := &http.Server{
		Addr:              addr,
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		log.Info("fleet server listening", "addr", addr, "broker", broker)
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
