package ingest

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	mqtt "github.com/eclipse/paho.mqtt.golang"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/fleet"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// FaultTopic carries demo fault injections from the server to the simulator.
const FaultTopic = "fleet/" + telemetry.Site + "/sim/faults"

// Subscriber connects to the broker and feeds robot messages into the fleet store and the
// alarm engine.
type Subscriber struct {
	client mqtt.Client
	store  *fleet.Store
	engine *alarms.Engine
	stats  *Stats
	record func(telemetry.Telemetry) // to the history writer; must not block
	log    *slog.Logger
}

// Connect starts connecting in the background and keeps retrying, so the server can start
// before the broker is up. Subscriptions are (re)made in the on-connect handler, because a
// reconnect starts a fresh session with no subscriptions.
func Connect(brokerURL string, store *fleet.Store, engine *alarms.Engine, stats *Stats,
	record func(telemetry.Telemetry), log *slog.Logger) *Subscriber {
	s := &Subscriber{store: store, engine: engine, stats: stats, record: record, log: log}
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
	if !s.store.ApplyTelemetry(t, now) {
		return // older than what we have (MQTT QoS 0 can reorder after a reconnect)
	}
	s.engine.OnTelemetry(t, now)
	s.record(t)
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
	s.engine.OnStatus(st.RobotID, st.Status == "online", time.Now())
	if st.Status == "offline" {
		s.log.Warn("robot offline", "robot", st.RobotID, "retained", m.Retained())
	}
}

// PublishFault sends a (validated) fault request to the simulator. QoS 1 so it isn't lost,
// not retained so a restarted simulator doesn't replay an old fault.
func (s *Subscriber) PublishFault(payload []byte) error {
	tok := s.client.Publish(FaultTopic, 1, false, payload)
	if !tok.WaitTimeout(2 * time.Second) {
		return fmt.Errorf("publish fault: timed out")
	}
	return tok.Error()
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
