package alarms

import "github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"

// Rule names (contracts/schemas/ws.schema.json#/$defs/alarm/properties/rule).
const (
	BatteryLow   = "BATTERY_LOW"
	BatteryTemp  = "BATTERY_TEMP"
	MotorTemp    = "MOTOR_TEMP"
	WifiWeak     = "WIFI_WEAK"
	Localization = "LOCALIZATION"
	Offline      = "OFFLINE"
	Stuck        = "STUCK"
	EStop        = "ESTOP"
	Fault        = "FAULT"
	// Raised by the dispatcher (tasks package) through SetCondition.
	TaskLate  = "TASK_LATE"  // task running more than 2x its estimate
	NoCharger = "NO_CHARGER" // needs charge, no dock free for 5 min
)

// Limit is one row of the "limits database": the thresholds for one telemetry channel.
// A nil threshold means that side isn't checked. Hysteresis is how far a value must come back
// past a threshold before the severity drops, so a value hovering at the limit doesn't flap.
type Limit struct {
	Rule       string   `json:"rule"`
	Channel    string   `json:"channel"`
	Label      string   `json:"label"`
	Unit       string   `json:"unit"`
	YellowLow  *float64 `json:"yellow_low"`
	RedLow     *float64 `json:"red_low"`
	YellowHigh *float64 `json:"yellow_high"`
	RedHigh    *float64 `json:"red_high"`
	Hysteresis float64  `json:"hysteresis"`

	value func(telemetry.Telemetry) float64
}

func f(v float64) *float64 { return &v }

// Limits is the single place every telemetry threshold lives (SPEC §5). The console receives
// this list in the WebSocket snapshot, so it never keeps its own copy.
var Limits = []Limit{
	{Rule: BatteryLow, Channel: "battery.soc", Label: "Battery", Unit: "%",
		YellowLow: f(25), RedLow: f(12), Hysteresis: 2,
		value: func(t telemetry.Telemetry) float64 { return t.Battery.SOC }},
	{Rule: BatteryTemp, Channel: "battery.temp", Label: "Battery temp", Unit: "°C",
		YellowHigh: f(45), RedHigh: f(55), Hysteresis: 1.5,
		value: func(t telemetry.Telemetry) float64 { return t.Battery.Temp }},
	{Rule: MotorTemp, Channel: "motor_temp_max", Label: "Motor / joint temp", Unit: "°C",
		YellowHigh: f(70), RedHigh: f(85), Hysteresis: 2,
		value: func(t telemetry.Telemetry) float64 { return t.MotorTempMax }},
	{Rule: WifiWeak, Channel: "wifi_rssi", Label: "Wi-Fi", Unit: "dBm",
		YellowLow: f(-72), RedLow: f(-80), Hysteresis: 3,
		value: func(t telemetry.Telemetry) float64 { return t.WifiRSSI }},
	{Rule: Localization, Channel: "loc_confidence", Label: "Localization", Unit: "",
		YellowLow: f(0.80), RedLow: f(0.60), Hysteresis: 0.05,
		value: func(t telemetry.Telemetry) float64 { return t.LocConfidence }},
}

// State-rule timings (SPEC §5).
const (
	OfflineAfterSec  = 5    // no telemetry for this long → OFFLINE
	StuckYellowSec   = 30   // navigating with no progress this long → yellow
	StuckRedSec      = 90   // ... this long → red
	StuckProgressM   = 0.2  // moving this far counts as progress
	IncidentWindowMs = 60e3 // same rule + same zone within this window → one incident
)
