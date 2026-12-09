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

// Handlers receive robot messages beyond telemetry and status. None may block for long:
// paho delivers messages one at a time on its own goroutine.
type Handlers struct {
	Record      func(telemetry.Telemetry) // to the history writer
	OnAck       func(telemetry.CommandAck)
	OnTaskEvent func(telemetry.TaskEvent)
}

// Subscriber connects to the broker and feeds robot messages into the fleet store, the alarm
// engine, the history writer and the task manager.
type Subscriber struct {
	client mqtt.Client
	store  *fleet.Store
	engine *alarms.Engine
	stats  *Stats
	h      Handlers
	log    *slog.Logger
}

// Connect starts connecting in the background and keeps retrying, so the server can start
// before the broker is up. Subscriptions are (re)made in the on-connect handler, because a
// reconnect starts a fresh session with no subscriptions.
func Connect(brokerURL string, store *fleet.Store, engine *alarms.Engine, stats *Stats,
	h Handlers, log *slog.Logger) *Subscriber {
	s := &Subscriber{store: store, engine: engine, stats: stats, h: h, log: log}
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
	s.log.Info("mqtt connected; subscribing", "topics", []string{telemetry.TelemetryTopics, telemetry.StatusTopics,
		telemetry.AckTopics, telemetry.TaskEventTopics})
	c.Subscribe(telemetry.TelemetryTopics, 0, s.onTelemetry)
	c.Subscribe(telemetry.StatusTopics, 1, s.onStatus)
	// Answers from robots are QoS 1: losing one would leave a command hanging until timeout.
	c.Subscribe(telemetry.AckTopics, 1, s.onAck)
	c.Subscribe(telemetry.TaskEventTopics, 1, s.onTaskEvent)
}

// fromRobot checks that a message's robot_id matches the topic it came on, so one robot
// can't answer for another.
func (s *Subscriber) fromRobot(m mqtt.Message, robotID, what string) bool {
	if id, ok := telemetry.RobotIDFromTopic(m.Topic()); !ok || id != robotID {
		s.log.Warn("dropping "+what+": robot_id doesn't match topic", "topic", m.Topic(), "robot_id", robotID)
		return false
	}
	return true
}

func (s *Subscriber) onAck(_ mqtt.Client, m mqtt.Message) {
	a, err := telemetry.ParseCommandAck(m.Payload())
	if err != nil {
		s.log.Warn("dropping bad command ack", "topic", m.Topic(), "err", err)
		return
	}
	if s.fromRobot(m, a.RobotID, "command ack") && s.h.OnAck != nil {
		s.h.OnAck(a)
	}
}

func (s *Subscriber) onTaskEvent(_ mqtt.Client, m mqtt.Message) {
	e, err := telemetry.ParseTaskEvent(m.Payload())
	if err != nil {
		s.log.Warn("dropping bad task event", "topic", m.Topic(), "err", err)
		return
	}
	if s.fromRobot(m, e.RobotID, "task event") && s.h.OnTaskEvent != nil {
		s.h.OnTaskEvent(e)
	}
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
	if s.h.Record != nil {
		s.h.Record(t)
	}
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

// PublishCommand sends a command to one robot at QoS 1 and returns once the broker has
// acknowledged it (PUBACK), which is what "delivered" means in the command lifecycle. Not
// retained: a robot that reconnects later must not act on a stale command.
func (s *Subscriber) PublishCommand(robotID string, payload []byte) error {
	tok := s.client.Publish(telemetry.CommandTopic(robotID), 1, false, payload)
	if !tok.WaitTimeout(5 * time.Second) {
		return fmt.Errorf("publish command: timed out")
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
