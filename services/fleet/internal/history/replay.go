package history

import (
	"context"
	"fmt"
	"math"
	"time"
)

// MaxReplay is the longest window one replay request returns: enough for incident review,
// and small enough to send in one response (30 robots × 1,800 s = 54,000 samples).
const MaxReplay = 30 * time.Minute

// Replay is everything the console needs to replay the floor over a window
// (contracts/schemas/replay.schema.json).
type Replay struct {
	From    int64          `json:"from"`
	To      int64          `json:"to"`
	Robots  []ReplayTrack  `json:"robots"`
	Markers []ReplayMarker `json:"markers"`
}

// ReplayTrack is one robot's 1 Hz samples as parallel arrays (column-oriented: about a third
// the size of one JSON object per sample), plus its state and task only when they changed.
type ReplayTrack struct {
	RobotID string         `json:"robot_id"`
	Model   string         `json:"model"`
	T       []int64        `json:"t"`
	X       []float64      `json:"x"`
	Y       []float64      `json:"y"`
	Theta   []float64      `json:"theta"`
	SOC     []float64      `json:"soc"`
	Changes []ReplayChange `json:"changes"`
}

type ReplayChange struct {
	T      int64   `json:"t"`
	State  string  `json:"state"`
	TaskID *string `json:"task_id"`
}

// ReplayMarker is an event on the replay timeline.
type ReplayMarker struct {
	Time     int64   `json:"time"`
	Kind     string  `json:"kind"` // alarm | fault | operator
	Severity *string `json:"severity"`
	Rule     *string `json:"rule"`
	RobotID  *string `json:"robot_id"`
	Ref      *string `json:"ref"`
	Label    string  `json:"label"`
}

// roundTo keeps replay payloads small: centimetres are plenty for a floor map.
func roundTo(v float32, places int) float64 {
	p := math.Pow(10, float64(places))
	return math.Round(float64(v)*p) / p
}

// Replay returns every robot's samples and the timeline markers in [from, to).
func (q *Queries) Replay(ctx context.Context, from, to time.Time) (*Replay, error) {
	out := &Replay{From: from.UnixMilli(), To: to.UnixMilli(), Robots: []ReplayTrack{}, Markers: []ReplayMarker{}}
	rows, err := q.pool.Query(ctx, `
		SELECT robot_id, model, time, state, x, y, theta, soc, task_id
		FROM telemetry
		WHERE time >= $1 AND time < $2
		ORDER BY robot_id, time`, from, to)
	if err != nil {
		return nil, err
	}
	var tr *ReplayTrack
	var last *ReplayChange
	for rows.Next() {
		var id, model, state string
		var at time.Time
		var x, y, theta, soc float32
		var task *string
		if err := rows.Scan(&id, &model, &at, &state, &x, &y, &theta, &soc, &task); err != nil {
			rows.Close()
			return nil, err
		}
		if tr == nil || tr.RobotID != id {
			out.Robots = append(out.Robots, ReplayTrack{RobotID: id, Model: model, Changes: []ReplayChange{}})
			tr, last = &out.Robots[len(out.Robots)-1], nil
		}
		ms := at.UnixMilli()
		if n := len(tr.T); n > 0 && tr.T[n-1] == ms {
			continue // a duplicate delivery of the same sample
		}
		tr.T = append(tr.T, ms)
		tr.X, tr.Y = append(tr.X, roundTo(x, 2)), append(tr.Y, roundTo(y, 2))
		tr.Theta, tr.SOC = append(tr.Theta, roundTo(theta, 3)), append(tr.SOC, roundTo(soc, 1))
		if last == nil || last.State != state || !sameTask(last.TaskID, task) {
			tr.Changes = append(tr.Changes, ReplayChange{T: ms, State: state, TaskID: task})
			last = &tr.Changes[len(tr.Changes)-1]
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if out.Markers, err = q.markers(ctx, from, to); err != nil {
		return nil, err
	}
	return out, nil
}

func sameTask(a, b *string) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

// operatorMarkerKinds are what a person did, without the side effects one action records
// (an operator assign is task.assigned plus command.issued ASSIGN_TASK; "return to dock" also
// creates and requeues tasks). One click, one marker.
const operatorMarkerKinds = `(kind IN ('alarm.acked', 'incident.acked', 'task.assigned', 'task.cancelled')
	OR kind LIKE 'dispatch.%'
	OR (kind = 'command.issued' AND coalesce(details->>'command', '') <> 'ASSIGN_TASK'))`

// markers returns the timeline's events: alarms raised (or escalated to red), injected faults
// and operator actions, oldest first.
func (q *Queries) markers(ctx context.Context, from, to time.Time) ([]ReplayMarker, error) {
	rows, err := q.pool.Query(ctx, `
		SELECT time, kind, coalesce(actor, ''), robot_id, ref,
		       details->>'severity', details->>'rule', coalesce(details->>'message', ''),
		       coalesce(details->>'summary', ''), coalesce(details->>'fault', '')
		FROM events
		WHERE time >= $1 AND time < $2
		  AND (kind = 'alarm.raised'
		       OR (kind = 'alarm.severity' AND details->>'severity' = 'red')
		       OR kind = 'fault.injected'
		       OR (`+operatorMarkerKinds+`
		           AND coalesce(actor, '') NOT IN ('', 'dispatcher', 'generator', 'server')
		           AND actor !~ '^(AMR|HUM)-[0-9]{2,3}$'))
		ORDER BY time`, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []ReplayMarker{}
	for rows.Next() {
		var at time.Time
		var kind, actor, message, summary, fault string
		m := ReplayMarker{}
		if err := rows.Scan(&at, &kind, &actor, &m.RobotID, &m.Ref, &m.Severity, &m.Rule,
			&message, &summary, &fault); err != nil {
			return nil, err
		}
		m.Time = at.UnixMilli()
		robot := ""
		if m.RobotID != nil {
			robot = *m.RobotID
		}
		switch kind {
		case "alarm.raised", "alarm.severity":
			m.Kind, m.Label = "alarm", fmt.Sprintf("%s: %s", robot, message)
			if kind == "alarm.severity" {
				m.Label += " (now red)"
			}
		case "fault.injected":
			m.Kind, m.Severity, m.Rule = "fault", nil, nil
			m.Label = summarize(AuditEntry{Kind: kind, Actor: actor, RobotID: m.RobotID}, fault)
		default:
			m.Kind, m.Severity, m.Rule = "operator", nil, nil
			m.Label = summary
			if m.Label == "" {
				m.Label = summarize(AuditEntry{Kind: kind, Actor: actor, RobotID: m.RobotID, Ref: m.Ref}, message)
			}
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
