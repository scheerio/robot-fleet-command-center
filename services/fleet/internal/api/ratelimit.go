package api

import (
	"fmt"
	"math"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

// Public demo rate limits. Visitors share one fleet, so one visitor mashing buttons
// shouldn't ruin it for everyone else. Each visitor (client IP) gets two token buckets:
// fault injections (scarce: each one breaks a robot) and every other action. A bucket holds
// up to Burst tokens and refills at Per; each request spends one or is refused with 429.
type Limit struct {
	Burst float64
	Per   time.Duration // one token back every Per
}

var (
	FaultLimit  = Limit{Burst: 2, Per: 20 * time.Second} // 2 at once, then 3 a minute
	ActionLimit = Limit{Burst: 10, Per: 2 * time.Second} // 10 at once, then 30 a minute
)

// maxVisitors bounds memory: past this, full (idle) buckets are forgotten.
const maxVisitors = 10_000

type bucket struct {
	tokens float64
	at     time.Time
}

type limiter struct {
	limit   Limit
	now     func() time.Time
	mu      sync.Mutex
	buckets map[string]*bucket
}

func newLimiter(l Limit, now func() time.Time) *limiter {
	return &limiter{limit: l, now: now, buckets: map[string]*bucket{}}
}

// allow spends a token for key, or says how long until one is available.
func (l *limiter) allow(key string) (bool, time.Duration) {
	l.mu.Lock()
	defer l.mu.Unlock()
	now := l.now()
	b := l.buckets[key]
	if b == nil {
		if len(l.buckets) >= maxVisitors {
			l.prune(now)
		}
		b = &bucket{tokens: l.limit.Burst, at: now}
		l.buckets[key] = b
	}
	// Refill for the time since the last request, up to the burst size.
	b.tokens = math.Min(l.limit.Burst, b.tokens+float64(now.Sub(b.at))/float64(l.limit.Per))
	b.at = now
	if b.tokens >= 1 {
		b.tokens--
		return true, 0
	}
	return false, time.Duration((1 - b.tokens) * float64(l.limit.Per))
}

// prune forgets visitors whose bucket has refilled: they'd start full anyway.
func (l *limiter) prune(now time.Time) {
	full := time.Duration(l.limit.Burst * float64(l.limit.Per))
	for k, b := range l.buckets {
		if now.Sub(b.at) >= full {
			delete(l.buckets, k)
		}
	}
}

// clientIP identifies a visitor. Behind our own reverse proxy (Caddy), the connection comes
// from the proxy, so the visitor is the last address it appended to X-Forwarded-For. That
// header is only trusted when trustProxy is set: otherwise anyone could send a different
// made-up address with every request and never be limited.
func clientIP(r *http.Request, trustProxy bool) string {
	if trustProxy {
		if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
			parts := strings.Split(xff, ",")
			return strings.TrimSpace(parts[len(parts)-1])
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

// rateLimited wraps the API: every POST spends a token from the visitor's bucket.
func rateLimited(next http.Handler, trustProxy bool, now func() time.Time) http.Handler {
	faults, actions := newLimiter(FaultLimit, now), newLimiter(ActionLimit, now)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			next.ServeHTTP(w, r)
			return
		}
		l, what := actions, "actions"
		if r.URL.Path == "/api/demo/faults" {
			l, what = faults, "fault injections"
		}
		if ok, wait := l.allow(clientIP(r, trustProxy)); !ok {
			secs := int(math.Ceil(wait.Seconds()))
			w.Header().Set("Retry-After", fmt.Sprint(secs))
			writeError(w, http.StatusTooManyRequests,
				fmt.Sprintf("Too many %s from you on this shared demo: try again in %d s", what, secs))
			return
		}
		next.ServeHTTP(w, r)
	})
}
