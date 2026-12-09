package tasks

import (
	"context"
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dbtest"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/dispatch"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/history"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/telemetry"
)

func pgRepo(t *testing.T) *PGRepo {
	pool := dbtest.New(t, func(ctx context.Context, p *pgxpool.Pool) error {
		_, err := history.Migrate(ctx, p)
		return err
	})
	return NewPGRepo(pool)
}

func queued(id string) *dispatch.Task {
	return &dispatch.Task{ID: id, Kind: dispatch.KindMoveTote, Priority: "P2", Status: dispatch.StatusQueued,
		Version: 1, Pickup: &telemetry.Location{Label: "A-R2 @ 14", X: 14.5, Y: 11.5},
		Dropoff: telemetry.Location{Label: "PK-1", X: 12.5, Y: 4.5}, WorkS: 8,
		CreatedAt: time.Now().UnixMilli(), CreatedBy: "test"}
}

func assigned(t dispatch.Task, robot string) dispatch.Task {
	t.Status, t.RobotID, t.Version = dispatch.StatusAssigned, &robot, t.Version+1
	now := time.Now().UnixMilli()
	t.AssignedAt = &now
	return t
}

// Acceptance (SPEC M4), at the database level: many writers update the same task from the
// same version at the same moment; exactly one update applies.
func TestPGConcurrentUpdatesExactlyOneWins(t *testing.T) {
	repo := pgRepo(t)
	ctx := context.Background()
	task := queued("T-0001")
	if err := repo.Insert(ctx, task); err != nil {
		t.Fatal(err)
	}
	const writers = 16
	var wg sync.WaitGroup
	start := make(chan struct{})
	errs := make([]error, writers)
	for i := range writers {
		wg.Go(func() {
			next := assigned(*task, "AMR-"+itoa(10+i))
			<-start
			errs[i] = repo.Update(ctx, &next, task.Version)
		})
	}
	close(start)
	wg.Wait()
	wins := 0
	for _, err := range errs {
		switch {
		case err == nil:
			wins++
		case !errors.Is(err, ErrConflict):
			t.Errorf("unexpected error: %v", err)
		}
	}
	if wins != 1 {
		t.Fatalf("%d writers won, want exactly 1", wins)
	}
	loaded, err := repo.Load(ctx, time.Now())
	if err != nil || len(loaded) != 1 || loaded[0].Version != 2 || loaded[0].Status != dispatch.StatusAssigned {
		t.Fatalf("stored: %+v, %v", loaded, err)
	}
}

func TestPGOneActiveTaskPerRobot(t *testing.T) {
	repo := pgRepo(t)
	ctx := context.Background()
	a, b := queued("T-0001"), queued("T-0002")
	for _, x := range []*dispatch.Task{a, b} {
		if err := repo.Insert(ctx, x); err != nil {
			t.Fatal(err)
		}
	}
	a2 := assigned(*a, "AMR-01")
	if err := repo.Update(ctx, &a2, 1); err != nil {
		t.Fatal(err)
	}
	b2 := assigned(*b, "AMR-01")
	if err := repo.Update(ctx, &b2, 1); !errors.Is(err, ErrRobotBusy) {
		t.Fatalf("second active task for AMR-01: err = %v, want ErrRobotBusy", err)
	}
	// Once the first is done, the robot is free again.
	a3 := a2
	a3.Status, a3.Version = dispatch.StatusDone, 3
	done := time.Now().UnixMilli()
	a3.FinishedAt = &done
	if err := repo.Update(ctx, &a3, 2); err != nil {
		t.Fatal(err)
	}
	if err := repo.Update(ctx, &b2, 1); err != nil {
		t.Fatalf("after the first finished: %v", err)
	}
}

func TestPGLoadAndIDs(t *testing.T) {
	repo := pgRepo(t)
	ctx := context.Background()
	open, old, recent := queued("T-0007"), queued("T-0003"), queued("T-0012")
	charge := &dispatch.Task{ID: "T-0013", Kind: dispatch.KindCharge, Priority: "P1", Status: dispatch.StatusQueued,
		Version: 1, Dropoff: telemetry.Location{Label: "CH-1", X: 1.5, Y: 10.5}, CreatedAt: 1, CreatedBy: "dispatcher"}
	for _, x := range []*dispatch.Task{open, old, recent, charge} {
		if err := repo.Insert(ctx, x); err != nil {
			t.Fatal(err)
		}
	}
	finish := func(x *dispatch.Task, at time.Time) {
		n := *x
		ms := at.UnixMilli()
		n.Status, n.Version, n.FinishedAt = dispatch.StatusDone, 2, &ms
		if err := repo.Update(ctx, &n, 1); err != nil {
			t.Fatal(err)
		}
	}
	finish(old, time.Now().Add(-time.Hour))
	finish(recent, time.Now())
	loaded, err := repo.Load(ctx, time.Now().Add(-10*time.Minute))
	if err != nil {
		t.Fatal(err)
	}
	var ids []string
	for _, x := range loaded {
		ids = append(ids, x.ID)
	}
	if len(ids) != 3 || ids[0] != "T-0007" || ids[1] != "T-0012" || ids[2] != "T-0013" {
		t.Errorf("loaded %v, want open, recently finished and the charge", ids)
	}
	if loaded[2].Pickup != nil || loaded[0].Pickup == nil || loaded[0].Pickup.Label != "A-R2 @ 14" {
		t.Errorf("pickup round trip: %+v / %+v", loaded[0].Pickup, loaded[2].Pickup)
	}
	task, cmd, err := repo.NextIDs(ctx)
	if err != nil || task != 13 || cmd != 0 {
		t.Errorf("NextIDs = %d, %d, %v", task, cmd, err)
	}
}
