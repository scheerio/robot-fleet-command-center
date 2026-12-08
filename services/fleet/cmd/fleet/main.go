// Command fleet is the fleet server: it ingests robot telemetry from MQTT and serves the
// console's API. (M0: ingest + status only; state, alarms, dispatch and storage come later.)
package main

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/api"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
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

	// Ctrl-C / SIGTERM cancel ctx, which starts a graceful shutdown.
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()

	stats := ingest.NewStats()
	sub := ingest.Connect(broker, stats, log)
	defer sub.Close()
	go sub.LogSummaries(ctx, 10*time.Second)

	srv := &http.Server{
		Addr:              addr,
		Handler:           api.NewHandler(stats, sub.Connected),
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
