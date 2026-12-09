// Package alarms turns robot telemetry into alarms and incidents (SPEC §5).
//
// Alarm lifecycle, the same model real control rooms use:
//
//  1. RAISED when a value crosses a limit (or a state rule fires), with a severity.
//  2. The PEAK severity latches: a red that drops back to yellow still shows it was red.
//  3. CLEARED when the value comes back inside its limit by the hysteresis margin.
//  4. It stays on the board until it is both cleared AND acknowledged by an operator, so
//     nothing that happened while nobody was looking can silently disappear.
//
// There is at most one alarm per (robot, rule) on the board. If the condition returns before
// the operator acknowledged the old alarm, that alarm re-opens instead of stacking a new one.
//
// Incidents: when the same rule fires for several robots in the same zone within a minute,
// the alarms are grouped into one incident with a suggested cause ("likely Wi-Fi access point
// failure in Zone A"), so the operator sees one problem instead of six.
package alarms

import (
	"errors"
	"fmt"
	"math"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/site"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

// Severity orders OK < Yellow < Red.
type Severity int

const (
	OK Severity = iota
	Yellow
	Red
)

func (s Severity) String() string {
	switch s {
	case Yellow:
		return "yellow"
	case Red:
		return "red"
	}
	return "ok"
}

func (s Severity) MarshalJSON() ([]byte, error) { return []byte(`"` + s.String() + `"`), nil }

// Alarm is one entry on the board (contracts/schemas/ws.schema.json#/$defs/alarm).
type Alarm struct {
	ID         string   `json:"id"`
	RobotID    string   `json:"robot_id"`
	Rule       string   `json:"rule"`
	Severity   Severity `json:"severity"`
	Peak       Severity `json:"peak"`
	Value      *float64 `json:"value"`
	Message    string   `json:"message"`
	Zone       *string  `json:"zone"`
	RaisedAt   int64    `json:"raised_at"`
	ClearedAt  *int64   `json:"cleared_at"`
	AckedAt    *int64   `json:"acked_at"`
	AckedBy    *string  `json:"acked_by"`
	IncidentID *string  `json:"incident_id"`
}

// Incident groups same-rule alarms in one zone (contracts/schemas/ws.schema.json#/$defs/incident).
type Incident struct {
	ID             string   `json:"id"`
	Rule           string   `json:"rule"`
	Zone           string   `json:"zone"`
	Severity       Severity `json:"severity"`
	AlarmIDs       []string `json:"alarm_ids"`
	RobotIDs       []string `json:"robot_ids"`
	SuggestedCause string   `json:"suggested_cause"`
	OpenedAt       int64    `json:"opened_at"`
	UpdatedAt      int64    `json:"updated_at"`
}

var ErrNotFound = errors.New("not found")

// Transition is one change in an alarm's or incident's life, for the event history.
type Transition struct {
	Kind     string // alarm.raised, alarm.severity, alarm.cleared, alarm.reopened, alarm.acked, incident.opened
	At       time.Time
	Alarm    *Alarm    // a copy, for alarm.* kinds
	Incident *Incident // a copy, for incident.opened
	Actor    string    // operator, for alarm.acked
}

type robotState struct {
	last         telemetry.Telemetry
	lastSeen     time.Time
	hasTelemetry bool
	limitSev     map[string]Severity // current severity per limit rule, for hysteresis
	// Stuck detection: where the robot was when it last made progress, and when.
	tracking    bool
	anchor      [2]float64
	anchorSince time.Time
}

type Engine struct {
	mu        sync.Mutex
	site      *site.Site
	robots    map[string]*robotState
	board     map[string]*Alarm // alarm id → alarm, for everything on the board
	open      map[string]*Alarm // "robot|rule" → its alarm on the board
	incidents map[string]*Incident
	nextAlarm int
	nextInc   int
	changed   bool
	// observe is called (under the engine's lock, so it must not block) for every transition.
	observe func(Transition)
}

// Observe registers a function to receive every transition. Set it before use.
func (e *Engine) Observe(fn func(Transition)) { e.observe = fn }

// ResumeIDs continues numbering after the given alarm and incident numbers, so ids stay
// unique across restarts.
func (e *Engine) ResumeIDs(alarm, incident int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.nextAlarm, e.nextInc = max(e.nextAlarm, alarm), max(e.nextInc, incident)
}

func (e *Engine) emit(kind string, a *Alarm, at time.Time, actor string) {
	if e.observe == nil {
		return
	}
	c := *a
	e.observe(Transition{Kind: kind, At: at, Alarm: &c, Actor: actor})
}

func NewEngine(s *site.Site) *Engine {
	return &Engine{
		site:      s,
		robots:    make(map[string]*robotState),
		board:     make(map[string]*Alarm),
		open:      make(map[string]*Alarm),
		incidents: make(map[string]*Incident),
	}
}

// ---- inputs ---------------------------------------------------------------------------

// OnTelemetry evaluates every rule against one sample.
func (e *Engine) OnTelemetry(t telemetry.Telemetry, now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	rs := e.robot(t.RobotID)
	rs.last, rs.lastSeen, rs.hasTelemetry = t, now, true

	// Telemetry means the robot is connected.
	e.set(t.RobotID, Offline, OK, nil, "", now)

	for _, l := range Limits {
		v := l.value(t)
		sev := evalLimit(l, v, rs.limitSev[l.Rule])
		rs.limitSev[l.Rule] = sev
		e.set(t.RobotID, l.Rule, sev, &v, limitMessage(l, v, sev), now)
	}

	e.set(t.RobotID, EStop, boolSev(t.State == "ESTOP", Red), nil, "Emergency stop engaged"+codes(t), now)
	e.set(t.RobotID, Fault, boolSev(t.State == "FAULT", Red), nil, "Robot reports a fault"+codes(t), now)

	stuckSev, stuckFor := e.stuck(rs, t, now)
	e.set(t.RobotID, Stuck, stuckSev, nil,
		fmt.Sprintf("No progress for %.0f s while navigating%s", stuckFor.Seconds(), codes(t)), now)
}

// SetCondition raises (sev Yellow or Red) or clears (OK) a rule evaluated outside the engine,
// such as TASK_LATE and NO_CHARGER, which only the dispatcher can judge. The alarm then has
// the same lifecycle as any other: latching peak, ack, re-open, incidents.
func (e *Engine) SetCondition(robotID, rule string, sev Severity, msg string, now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	e.set(robotID, rule, sev, nil, msg, now)
}

// OnStatus handles the retained online/offline message (offline = the robot's Last Will).
func (e *Engine) OnStatus(robotID string, online bool, now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	rs, ok := e.robots[robotID]
	if !ok || !rs.hasTelemetry || online {
		return // telemetry, not the status message, is what clears OFFLINE
	}
	e.set(robotID, Offline, Red, nil, "Connection lost (MQTT Last Will)", now)
}

// Tick raises OFFLINE for robots that have gone quiet without a Last Will (e.g. a network
// that silently drops packets). Call it about once a second.
func (e *Engine) Tick(now time.Time) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for id, rs := range e.robots {
		if rs.hasTelemetry && now.Sub(rs.lastSeen) >= OfflineAfterSec*time.Second {
			if a := e.open[id+"|"+Offline]; a == nil || a.ClearedAt != nil {
				e.set(id, Offline, Red, nil, fmt.Sprintf("No telemetry for %d s", OfflineAfterSec), now)
			}
		}
	}
}

// Ack acknowledges one alarm. Acknowledging twice is harmless.
func (e *Engine) Ack(alarmID, operator string, now time.Time) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	a, ok := e.board[alarmID]
	if !ok {
		return ErrNotFound
	}
	e.ack(a, operator, now)
	return nil
}

// AckIncident acknowledges every alarm in an incident.
func (e *Engine) AckIncident(incidentID, operator string, now time.Time) error {
	e.mu.Lock()
	defer e.mu.Unlock()
	inc, ok := e.incidents[incidentID]
	if !ok {
		return ErrNotFound
	}
	for _, id := range slices.Clone(inc.AlarmIDs) {
		if a, ok := e.board[id]; ok {
			e.ack(a, operator, now)
		}
	}
	return nil
}

// ---- outputs --------------------------------------------------------------------------

// Board returns copies of every alarm and incident on the board: unacknowledged first, then
// worst peak, then newest.
func (e *Engine) Board() ([]Alarm, []Incident) {
	e.mu.Lock()
	defer e.mu.Unlock()
	alarms := make([]Alarm, 0, len(e.board))
	for _, a := range e.board {
		alarms = append(alarms, *a)
	}
	sort.Slice(alarms, func(i, j int) bool {
		a, b := alarms[i], alarms[j]
		if (a.AckedAt == nil) != (b.AckedAt == nil) {
			return a.AckedAt == nil
		}
		if a.Peak != b.Peak {
			return a.Peak > b.Peak
		}
		if a.RaisedAt != b.RaisedAt {
			return a.RaisedAt > b.RaisedAt
		}
		return a.ID < b.ID
	})
	incs := make([]Incident, 0, len(e.incidents))
	for _, inc := range e.incidents {
		c := *inc
		c.AlarmIDs, c.RobotIDs = slices.Clone(inc.AlarmIDs), slices.Clone(inc.RobotIDs)
		incs = append(incs, c)
	}
	sort.Slice(incs, func(i, j int) bool {
		if incs[i].UpdatedAt != incs[j].UpdatedAt {
			return incs[i].UpdatedAt > incs[j].UpdatedAt
		}
		return incs[i].ID < incs[j].ID
	})
	return alarms, incs
}

// TakeChanged reports whether the board changed since the last call.
func (e *Engine) TakeChanged() bool {
	e.mu.Lock()
	defer e.mu.Unlock()
	c := e.changed
	e.changed = false
	return c
}

// ---- rule evaluation ------------------------------------------------------------------

// level is the severity of v against a limit, with every threshold moved h toward the safe
// side (h = 0: the plain limits; h = hysteresis: the "sticky" limits used when recovering).
func level(l Limit, v, h float64) Severity {
	switch {
	case l.RedLow != nil && v < *l.RedLow+h, l.RedHigh != nil && v > *l.RedHigh-h:
		return Red
	case l.YellowLow != nil && v < *l.YellowLow+h, l.YellowHigh != nil && v > *l.YellowHigh-h:
		return Yellow
	}
	return OK
}

// evalLimit applies hysteresis: severity rises as soon as a threshold is crossed, but only
// falls once the value is back past the threshold by the hysteresis margin. Example (battery,
// yellow < 25 %, hysteresis 2): 24.9 → yellow; 25.5 → still yellow; 27.1 → OK.
func evalLimit(l Limit, v float64, prev Severity) Severity {
	raw := level(l, v, 0)
	if raw >= prev {
		return raw
	}
	// Recovering: don't drop below what the sticky limits say, and never rise above prev.
	return max(raw, min(prev, level(l, v, l.Hysteresis)))
}

// stuck is navigating with no real progress: the robot hasn't moved StuckProgressM from where
// it last made progress. Waiting in a queue for a few seconds is normal; 30 s is not.
func (e *Engine) stuck(rs *robotState, t telemetry.Telemetry, now time.Time) (Severity, time.Duration) {
	if t.State != "NAVIGATING" {
		rs.tracking = false
		return OK, 0
	}
	pos := [2]float64{t.Pose.X, t.Pose.Y}
	if !rs.tracking || math.Hypot(pos[0]-rs.anchor[0], pos[1]-rs.anchor[1]) > StuckProgressM {
		rs.tracking, rs.anchor, rs.anchorSince = true, pos, now
	}
	d := now.Sub(rs.anchorSince)
	switch {
	case d >= StuckRedSec*time.Second:
		return Red, d
	case d >= StuckYellowSec*time.Second:
		return Yellow, d
	}
	return OK, d
}

// ---- lifecycle ------------------------------------------------------------------------

// set drives one (robot, rule) pair to severity sev, creating, updating, re-opening or
// clearing its alarm. Only lifecycle changes mark the board as changed; a value moving
// within the same severity doesn't (the live value is in the robot's telemetry anyway).
func (e *Engine) set(robotID, rule string, sev Severity, value *float64, msg string, now time.Time) {
	key := robotID + "|" + rule
	a := e.open[key]
	ms := now.UnixMilli()

	if sev == OK {
		if a != nil && a.ClearedAt == nil {
			a.ClearedAt = &ms
			e.changed = true
			e.emit("alarm.cleared", a, now, "")
			e.removeIfDone(a)
		}
		return
	}

	if a == nil {
		e.nextAlarm++
		a = &Alarm{ID: fmt.Sprintf("AL-%04d", e.nextAlarm), RobotID: robotID, Rule: rule,
			Severity: sev, Peak: sev, Value: value, Message: msg, RaisedAt: ms}
		if rs := e.robots[robotID]; rs != nil && rs.hasTelemetry {
			if z := e.site.ZoneAt(rs.last.Pose.X, rs.last.Pose.Y); z != "" {
				a.Zone = &z
			}
		}
		e.board[a.ID], e.open[key] = a, a
		e.changed = true
		e.emit("alarm.raised", a, now, "")
		e.group(a, ms)
		return
	}

	if a.ClearedAt != nil { // condition is back before anyone acknowledged: re-open
		a.ClearedAt = nil
		e.changed = true
		e.emit("alarm.reopened", a, now, "")
	}
	if sev != a.Severity {
		a.Severity, a.Value, a.Message = sev, value, msg
		e.changed = true
		e.emit("alarm.severity", a, now, "")
	}
	if sev > a.Peak {
		a.Peak = sev
		e.changed = true
		if a.IncidentID != nil {
			e.refreshIncident(e.incidents[*a.IncidentID])
		}
	}
}

func (e *Engine) ack(a *Alarm, operator string, now time.Time) {
	if a.AckedAt != nil {
		return
	}
	ms := now.UnixMilli()
	a.AckedAt, a.AckedBy = &ms, &operator
	e.changed = true
	e.emit("alarm.acked", a, now, operator)
	e.removeIfDone(a)
}

// removeIfDone takes an alarm off the board once it is cleared and acknowledged, and closes
// its incident when the incident has no alarms left.
func (e *Engine) removeIfDone(a *Alarm) {
	if a.ClearedAt == nil || a.AckedAt == nil {
		return
	}
	delete(e.board, a.ID)
	delete(e.open, a.RobotID+"|"+a.Rule)
	if a.IncidentID == nil {
		return
	}
	inc := e.incidents[*a.IncidentID]
	if inc == nil {
		return
	}
	for _, id := range inc.AlarmIDs {
		if _, onBoard := e.board[id]; onBoard {
			return
		}
	}
	delete(e.incidents, inc.ID)
}

// ---- incidents ------------------------------------------------------------------------

// group attaches a new alarm to a recent incident with the same rule and zone, or starts an
// incident with another recent standalone alarm like it. A single alarm stays standalone.
func (e *Engine) group(a *Alarm, ms int64) {
	if a.Zone == nil {
		return
	}
	for _, inc := range e.incidents {
		if inc.Rule == a.Rule && inc.Zone == *a.Zone && ms-inc.UpdatedAt <= IncidentWindowMs {
			e.attach(inc, a, ms)
			return
		}
	}
	for _, other := range e.board {
		if other == a || other.IncidentID != nil || other.Rule != a.Rule || other.Zone == nil ||
			*other.Zone != *a.Zone || other.RobotID == a.RobotID || ms-other.RaisedAt > IncidentWindowMs {
			continue
		}
		e.nextInc++
		inc := &Incident{ID: fmt.Sprintf("IN-%04d", e.nextInc), Rule: a.Rule, Zone: *a.Zone,
			SuggestedCause: e.cause(a.Rule, *a.Zone), OpenedAt: ms}
		e.incidents[inc.ID] = inc
		e.attach(inc, other, ms)
		e.attach(inc, a, ms)
		if e.observe != nil {
			c := *inc
			c.AlarmIDs, c.RobotIDs = slices.Clone(inc.AlarmIDs), slices.Clone(inc.RobotIDs)
			e.observe(Transition{Kind: "incident.opened", At: time.UnixMilli(ms), Incident: &c})
		}
		return
	}
}

func (e *Engine) attach(inc *Incident, a *Alarm, ms int64) {
	a.IncidentID = &inc.ID
	inc.AlarmIDs = append(inc.AlarmIDs, a.ID)
	if !slices.Contains(inc.RobotIDs, a.RobotID) {
		inc.RobotIDs = append(inc.RobotIDs, a.RobotID)
	}
	inc.UpdatedAt = ms
	e.refreshIncident(inc)
}

func (e *Engine) refreshIncident(inc *Incident) {
	if inc == nil {
		return
	}
	inc.Severity = OK
	for _, id := range inc.AlarmIDs {
		if a, ok := e.board[id]; ok {
			inc.Severity = max(inc.Severity, a.Peak)
		}
	}
}

// cause is the operator-facing guess at a shared root cause. Several robots showing the same
// symptom in one place usually point at the place, not the robots.
func (e *Engine) cause(rule, zone string) string {
	where := e.zoneName(zone)
	switch rule {
	case WifiWeak:
		return "Likely Wi-Fi access point failure in " + where
	case Stuck:
		return "Likely an obstruction blocking an aisle in " + where
	case Offline:
		return "Likely a network or power outage in " + where
	case Localization:
		return "Possible map change or reflective surface in " + where
	case MotorTemp, BatteryTemp:
		return "Possible high ambient temperature in " + where
	}
	return "Several robots with the same alarm in " + where
}

func (e *Engine) zoneName(id string) string {
	for _, z := range e.site.Zones {
		if z.ID == id {
			return z.Name
		}
	}
	return "zone " + id
}

// ---- helpers --------------------------------------------------------------------------

func (e *Engine) robot(id string) *robotState {
	rs, ok := e.robots[id]
	if !ok {
		rs = &robotState{limitSev: make(map[string]Severity)}
		e.robots[id] = rs
	}
	return rs
}

func boolSev(cond bool, s Severity) Severity {
	if cond {
		return s
	}
	return OK
}

func codes(t telemetry.Telemetry) string {
	if len(t.ErrorCodes) == 0 {
		return ""
	}
	return " (" + strings.Join(t.ErrorCodes, ", ") + ")"
}

func limitMessage(l Limit, v float64, sev Severity) string {
	if sev == OK {
		return ""
	}
	var th *float64
	dir := "below"
	switch {
	case sev == Red && l.RedLow != nil && v < *l.RedLow+l.Hysteresis:
		th = l.RedLow
	case sev == Red && l.RedHigh != nil:
		th, dir = l.RedHigh, "above"
	case l.YellowLow != nil && v < *l.YellowLow+l.Hysteresis:
		th = l.YellowLow
	case l.YellowHigh != nil:
		th, dir = l.YellowHigh, "above"
	}
	if th == nil {
		return fmt.Sprintf("%s %s", l.Label, format(v, l.Unit))
	}
	return fmt.Sprintf("%s %s, %s the %s limit of %s", l.Label, format(v, l.Unit), dir, sev, format(*th, l.Unit))
}

func format(v float64, unit string) string {
	switch unit {
	case "":
		return fmt.Sprintf("%.2f", v)
	case "%":
		return fmt.Sprintf("%.1f %%", v)
	default:
		return fmt.Sprintf("%.1f %s", v, unit)
	}
}
