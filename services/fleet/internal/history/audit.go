package history

import (
	"context"
	"fmt"
	"time"
)

// AuditEntry is one line of the audit log (contracts/schemas/audit.schema.json).
type AuditEntry struct {
	Time    int64   `json:"time"`
	Kind    string  `json:"kind"`
	Actor   string  `json:"actor"`
	RobotID *string `json:"robot_id"`
	Ref     *string `json:"ref"`
	Summary string  `json:"summary"`
}

type AuditLog struct {
	Entries []AuditEntry `json:"entries"`
}

// auditKinds are the events that make up the audit trail: what people and the dispatcher
// did, not the alarm engine's own raise/clear transitions (those are alarm history).
const auditKinds = `(kind LIKE 'task.%' OR kind LIKE 'command.%' OR kind LIKE 'dispatch.%'
	OR kind IN ('alarm.acked', 'incident.acked', 'fault.injected'))`

// Audit returns the newest audit entries. With operatorOnly, only what people did: actors
// other than the system ('dispatcher', 'generator', 'server') and robots answering.
func (q *Queries) Audit(ctx context.Context, limit int, robotID string, operatorOnly bool) (*AuditLog, error) {
	rows, err := q.pool.Query(ctx, `
		SELECT time, kind, coalesce(actor, ''), robot_id, ref, coalesce(details->>'summary', ''),
		       coalesce(details->>'message', details->>'fault', '')
		FROM events
		WHERE `+auditKinds+`
		  AND ($2 = '' OR robot_id = $2)
		  AND (NOT $3 OR (coalesce(actor, '') NOT IN ('', 'dispatcher', 'generator', 'server')
		                  AND actor !~ '^(AMR|HUM)-[0-9]{2,3}$'))
		ORDER BY time DESC
		LIMIT $1`, limit, robotID, operatorOnly)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	log := &AuditLog{Entries: []AuditEntry{}}
	for rows.Next() {
		var e AuditEntry
		var extra string
		var at time.Time
		if err := rows.Scan(&at, &e.Kind, &e.Actor, &e.RobotID, &e.Ref, &e.Summary, &extra); err != nil {
			return nil, err
		}
		e.Time = at.UnixMilli()
		if e.Summary == "" {
			e.Summary = summarize(e, extra)
		}
		log.Entries = append(log.Entries, e)
	}
	return log, rows.Err()
}

// summarize writes a line for events recorded before summaries were stored (alarm acks and
// injected faults from the alarm engine and the demo API).
func summarize(e AuditEntry, extra string) string {
	ref, robot := "", ""
	if e.Ref != nil {
		ref = *e.Ref
	}
	if e.RobotID != nil {
		robot = *e.RobotID
	}
	switch e.Kind {
	case "alarm.acked":
		return fmt.Sprintf("%s acknowledged %s on %s: %s", e.Actor, ref, robot, extra)
	case "incident.acked":
		return fmt.Sprintf("%s acknowledged incident %s", e.Actor, ref)
	case "fault.injected":
		who, where := e.Actor, robot
		if who == "" {
			who = "Demo controls"
		}
		if where == "" {
			where = "a random target"
		}
		return fmt.Sprintf("%s injected %s on %s", who, extra, where)
	}
	return e.Kind + " " + ref
}
