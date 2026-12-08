// Package contracttest validates JSON against the shared schemas in contracts/schemas.
// It's only imported by tests.
package contracttest

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/santhosh-tekuri/jsonschema/v6"
)

// Dir is the repo's contracts/ directory, found relative to this source file so tests work
// from any package directory.
func Dir() string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..", "..", "..", "contracts")
}

// Schema compiles one schema (e.g. "ws.schema.json"). Every schema file is registered under
// its $id first, so cross-file $refs resolve locally instead of over the network.
func Schema(t *testing.T, name string) *jsonschema.Schema {
	t.Helper()
	c := jsonschema.NewCompiler()
	files, err := filepath.Glob(filepath.Join(Dir(), "schemas", "*.json"))
	if err != nil || len(files) == 0 {
		t.Fatalf("no schemas found: %v", err)
	}
	var target string
	for _, f := range files {
		doc := load(t, f)
		id, _ := doc.(map[string]any)["$id"].(string)
		if err := c.AddResource(id, doc); err != nil {
			t.Fatalf("add %s: %v", f, err)
		}
		if filepath.Base(f) == name {
			target = id
		}
	}
	if target == "" {
		t.Fatalf("schema %s not found", name)
	}
	s, err := c.Compile(target)
	if err != nil {
		t.Fatalf("compile %s: %v", name, err)
	}
	return s
}

// Validate checks a JSON document (raw bytes) against a schema.
func Validate(t *testing.T, s *jsonschema.Schema, data []byte) {
	t.Helper()
	inst, err := jsonschema.UnmarshalJSON(bytes.NewReader(data))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if err := s.Validate(inst); err != nil {
		t.Errorf("does not match schema: %v", err)
	}
}

// ValidateValue marshals v to JSON and validates it.
func ValidateValue(t *testing.T, s *jsonschema.Schema, v any) {
	t.Helper()
	data, err := json.Marshal(v)
	if err != nil {
		t.Fatal(err)
	}
	Validate(t, s, data)
}

// Fixture reads contracts/fixtures/<name>.
func Fixture(t *testing.T, name string) []byte {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(Dir(), "fixtures", name))
	if err != nil {
		t.Fatal(err)
	}
	return data
}

func load(t *testing.T, path string) any {
	t.Helper()
	f, err := os.Open(path)
	if err != nil {
		t.Fatal(err)
	}
	defer f.Close()
	doc, err := jsonschema.UnmarshalJSON(f)
	if err != nil {
		t.Fatalf("parse %s: %v", path, err)
	}
	return doc
}
