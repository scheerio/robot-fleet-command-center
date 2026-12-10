package api

import (
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/alarms"
	"github.com/scheerio/robot-fleet-command-center/services/fleet/internal/ingest"
)

func TestLimiter(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	clock := func() time.Time { return now }
	type step struct {
		after time.Duration // wait before this request
		key   string
		ok    bool
	}
	cases := []struct {
		name  string
		steps []step
	}{
		{"burst of 2, then refused", []step{{0, "a", true}, {0, "a", true}, {0, "a", false}}},
		{"one token back after Per", []step{{0, "a", true}, {0, "a", true}, {20 * time.Second, "a", true}, {0, "a", false}}},
		{"half a refill is not enough", []step{{0, "a", true}, {0, "a", true}, {10 * time.Second, "a", false}}},
		{"refills only up to the burst", []step{{0, "a", true}, {time.Hour, "a", true}, {0, "a", true}, {0, "a", false}}},
		{"visitors are limited separately", []step{{0, "a", true}, {0, "a", true}, {0, "a", false}, {0, "b", true}}},
	}
	for _, c := range cases {
		l := newLimiter(Limit{Burst: 2, Per: 20 * time.Second}, clock)
		for i, s := range c.steps {
			now = now.Add(s.after)
			if ok, _ := l.allow(s.key); ok != s.ok {
				t.Errorf("%s: request %d allowed = %v, want %v", c.name, i, ok, s.ok)
			}
		}
	}
}

func TestLimiterSaysHowLongToWait(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	l := newLimiter(Limit{Burst: 1, Per: 20 * time.Second}, func() time.Time { return now })
	l.allow("a")
	now = now.Add(5 * time.Second)
	if ok, wait := l.allow("a"); ok || wait != 15*time.Second {
		t.Errorf("allow = %v, wait %v; want refused, 15s", ok, wait)
	}
}

func TestLimiterForgetsIdleVisitors(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)
	l := newLimiter(Limit{Burst: 1, Per: time.Second}, func() time.Time { return now })
	for i := range maxVisitors {
		l.allow(string(rune(i)))
	}
	now = now.Add(time.Minute)
	l.allow("newcomer")
	if len(l.buckets) != 1 {
		t.Errorf("buckets = %d, want 1 after pruning", len(l.buckets))
	}
}

func TestClientIP(t *testing.T) {
	cases := []struct {
		name  string
		xff   string
		trust bool
		want  string
	}{
		{"direct", "", false, "192.0.2.7"},
		{"forged header ignored when not behind our proxy", "203.0.113.9", false, "192.0.2.7"},
		{"behind the proxy: the visitor it saw", "203.0.113.9", true, "203.0.113.9"},
		{"a visitor's own forged entry comes first; the proxy's is last", "10.0.0.1, 203.0.113.9", true, "203.0.113.9"},
		{"proxy without the header", "", true, "192.0.2.7"},
	}
	for _, c := range cases {
		r := httptest.NewRequest("POST", "/api/dispatch", nil)
		r.RemoteAddr = "192.0.2.7:51234"
		if c.xff != "" {
			r.Header.Set("X-Forwarded-For", c.xff)
		}
		if got := clientIP(r, c.trust); got != c.want {
			t.Errorf("%s: %q, want %q", c.name, got, c.want)
		}
	}
}

func TestPublicAPIIsRateLimited(t *testing.T) {
	r := newRig(t, true)
	h := rateLimited(r.h, false, func() time.Time { return r.now })
	post := func(path, body string) int {
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, httptest.NewRequest("POST", path, strings.NewReader(body)))
		return rec.Code
	}
	codes := map[int]int{}
	for range int(ActionLimit.Burst) + 3 {
		codes[post("/api/dispatch", `{"operator":"Ben","auto_dispatch":true}`)]++
	}
	if codes[http.StatusTooManyRequests] != 3 {
		t.Errorf("status codes = %v, want 3 refused after a burst of %v", codes, ActionLimit.Burst)
	}
	// Fault injections have their own, smaller bucket.
	if got := post("/api/demo/faults", `{"fault":"MOTOR_OVERHEAT"}`); got == http.StatusTooManyRequests {
		t.Errorf("first fault injection refused")
	}
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest("GET", "/api/status", nil))
	if rec.Code != http.StatusOK {
		t.Errorf("GET was limited too: %d", rec.Code)
	}
}

func TestOnlyThePublicDemoIsRateLimited(t *testing.T) {
	for _, public := range []bool{false, true} {
		h := NewHandler(Deps{Stats: ingest.NewStats(), BrokerUp: func() bool { return true },
			Alarms: alarms.NewEngine(nil), Tasks: &fakeTasks{}, Public: public,
			Log: slog.New(slog.NewTextHandler(io.Discard, nil))})
		limited := 0
		for range int(ActionLimit.Burst) + 1 {
			rec := httptest.NewRecorder()
			h.ServeHTTP(rec, httptest.NewRequest("POST", "/api/alarms/AL-0001/ack", strings.NewReader(`{"operator":"Ben"}`)))
			if rec.Code == http.StatusTooManyRequests {
				limited++
			}
		}
		if (limited > 0) != public {
			t.Errorf("public = %v: %d requests limited", public, limited)
		}
	}
}
