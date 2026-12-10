package main

import "testing"

func TestRedactURL(t *testing.T) {
	cases := []struct{ in, want string }{
		{"tcp://127.0.0.1:1883", "tcp://127.0.0.1:1883"},
		{"tcp://fleet:s3cret@mqtt:1883", "tcp://fleet:xxxxx@mqtt:1883"},
		{"tcp://fleet@mqtt:1883", "tcp://fleet@mqtt:1883"},
		{"::not a url", "(unparseable URL)"},
	}
	for _, c := range cases {
		if got := redactURL(c.in); got != c.want {
			t.Errorf("redactURL(%q) = %q, want %q", c.in, got, c.want)
		}
	}
}
