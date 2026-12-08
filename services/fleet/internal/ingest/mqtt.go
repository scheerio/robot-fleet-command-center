package ingest

import (
	"context"
	"log/slog"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// Subscriber connects to the broker and feeds robot messages into the fleet store.
type Subscriber struct {
	client mqtt.Client
	store  *fleet.Store
	stats  *Stats
	log    *slog.Logger
}

// Connect starts connecting in the background and keeps retrying, so the server can start
// before the broker is up. Subscriptions are (re)made in the on-connect handler, because a
// reconnect starts a fresh session with no subscriptions.
func Connect(brokerURL string, store *fleet.Store, stats *Stats, log *slog.Logger) *Subscriber {
	s := &Subscriber{store: store, stats: stats, log: log}
	opts := mqtt.NewClientOptions().
		AddBroker(brokerURL).
		SetClientID("fleet-server").
		SetCleanSession(true).
		SetAutoReconnect(true).
		SetConnectRetry(true).
		SetConnectRetryInterval(2 * time.Second).
		SetOnConnectHandler(s.onConnect).
		SetConnectionLostHandler(func(_ mqtt.Client, err error) {
			log.Warn("mqtt connection lost", "err", err)
		})
	s.client = mqtt.NewClient(opts)
	s.client.Connect() // returns immediately with SetConnectRetry; we don't wait on the token
	return s
}

func (s *Subscriber) onConnect(c mqtt.Client) {
	s.log.Info("mqtt connected; subscribing", "topics", []string{telemetry.TelemetryTopics, telemetry.StatusTopics})
	c.Subscribe(telemetry.TelemetryTopics, 0, s.onTelemetry)
	c.Subscribe(telemetry.StatusTopics, 1, s.onStatus)
}

func (s *Subscriber) onTelemetry(_ mqtt.Client, m mqtt.Message) {
	t, err := telemetry.ParseTelemetry(m.Payload())
	if err != nil {
		s.log.Warn("dropping bad telemetry", "topic", m.Topic(), "err", err)
		return
	}
	if id, ok := telemetry.RobotIDFromTopic(m.Topic()); !ok || id != t.RobotID {
		s.log.Warn("dropping telemetry: robot_id doesn't match topic", "topic", m.Topic(), "robot_id", t.RobotID)
		return
	}
	now := time.Now()
	s.store.ApplyTelemetry(t, now)
	if s.stats.Record(t.RobotID, now, time.UnixMilli(t.T)) {
		s.log.Info("first telemetry from robot", "robot", t.RobotID, "model", t.Model, "state", t.State,
			"x", t.Pose.X, "y", t.Pose.Y, "soc", t.Battery.SOC)
	}
}

// onStatus handles "online" (published by the robot) and "offline" (its Last Will, published
// by the broker when the robot's connection dies, or sent by the robot on a clean shutdown).
func (s *Subscriber) onStatus(_ mqtt.Client, m mqtt.Message) {
	st, err := telemetry.ParseStatus(m.Payload())
	if err != nil {
		s.log.Warn("dropping bad status", "topic", m.Topic(), "err", err)
		return
	}
	s.store.SetOnline(st.RobotID, st.Status == "online")
	if st.Status == "offline" {
		s.log.Warn("robot offline", "robot", st.RobotID, "retained", m.Retained())
	}
}

// Connected reports whether the broker connection is currently up.
func (s *Subscriber) Connected() bool { return s.client.IsConnectionOpen() }

// LogSummaries writes one line every interval so the log shows telemetry flowing without
// printing every message.
func (s *Subscriber) LogSummaries(ctx context.Context, every time.Duration) {
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			snap := s.stats.Snapshot()
			w := s.stats.TakeWindow()
			s.log.Info("telemetry", "window", every.String(), "messages", w.Messages,
				"robots", snap.RobotsSeen, "latency_p50_ms", w.P50, "latency_p95_ms", w.P95)
		}
	}
}

// Close disconnects, giving in-flight work 250 ms to finish.
func (s *Subscriber) Close() { s.client.Disconnect(250) }
