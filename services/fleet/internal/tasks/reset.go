package tasks

import (
	"context"
	"errors"
	"slices"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
)

// DemoResetOperator is who the public demo's periodic reset acts as, in the audit log.
const DemoResetOperator = "Demo reset"

// ResetCommand is one command the reset sends.
type ResetCommand struct {
	RobotID string
	Kind    string
}

// ResetCommands decides what a public-demo reset sends: on a shared demo, whatever one
// visitor stopped stays stopped for everyone else. Everything a fault injection breaks
// heals by itself (motors cool, timers run out, crashed robots reboot), so only operator
// actions need undoing: a paused robot gets RESUME, an e-stopped one CLEAR_ESTOP (an operator
// e-stop latches until cleared). Offline robots can't be reached, so they're skipped. Sorted
// by robot id so the audit log reads in order.
func ResetCommands(robots []dispatch.Robot) []ResetCommand {
	var out []ResetCommand
	for _, r := range robots {
		if !r.Online {
			continue
		}
		switch r.State {
		case "PAUSED":
			out = append(out, ResetCommand{r.ID, "RESUME"})
		case "ESTOP":
			out = append(out, ResetCommand{r.ID, "CLEAR_ESTOP"})
		}
	}
	slices.SortFunc(out, func(a, b ResetCommand) int {
		switch {
		case a.RobotID < b.RobotID:
			return -1
		case a.RobotID > b.RobotID:
			return 1
		}
		return 0
	})
	return out
}

// DemoReset puts the shared demo back to normal: auto-dispatch on, the default workload,
// and every paused or e-stopped robot released. Each step is an ordinary operator action,
// so it shows up in the audit log like any other.
func (m *Manager) DemoReset(ctx context.Context) error {
	var auto bool
	var workload float64
	var robots []dispatch.Robot
	if err := m.call(ctx, func() error {
		auto, workload = m.auto, m.workload
		robots, _ = m.snapshot(m.cfg.Now())
		return nil
	}); err != nil {
		return err
	}
	var errs []error
	if !auto {
		errs = append(errs, m.SetAutoDispatch(ctx, true, DemoResetOperator))
	}
	if workload != 1 {
		errs = append(errs, m.SetWorkload(ctx, 1, DemoResetOperator))
	}
	for _, c := range ResetCommands(robots) {
		if _, err := m.Command(ctx, c.RobotID, c.Kind, DemoResetOperator); err != nil && !errors.Is(err, ErrRefused) {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// RunDemoResets calls DemoReset every interval until ctx ends; errors go to onError.
func (m *Manager) RunDemoResets(ctx context.Context, every time.Duration, onError func(error)) {
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
			if err := m.DemoReset(ctx); err != nil && ctx.Err() == nil {
				onError(err)
			}
		}
	}
}
