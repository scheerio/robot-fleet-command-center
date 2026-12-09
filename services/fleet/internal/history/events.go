package history

import "github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"

// FromTransition turns an alarm-engine transition into an events row.
func FromTransition(tr alarms.Transition) Event {
	e := Event{Time: tr.At, Kind: tr.Kind, Actor: tr.Actor}
	if a := tr.Alarm; a != nil {
		e.RobotID, e.Ref = a.RobotID, a.ID
		e.Details = map[string]any{"rule": a.Rule, "severity": a.Severity, "peak": a.Peak,
			"value": a.Value, "message": a.Message, "zone": a.Zone, "incident_id": a.IncidentID}
	}
	if inc := tr.Incident; inc != nil {
		e.Ref = inc.ID
		e.Details = map[string]any{"rule": inc.Rule, "zone": inc.Zone, "robot_ids": inc.RobotIDs,
			"alarm_ids": inc.AlarmIDs, "suggested_cause": inc.SuggestedCause}
	}
	return e
}
