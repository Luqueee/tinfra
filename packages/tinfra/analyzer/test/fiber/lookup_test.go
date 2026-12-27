package fiber_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tinfra.internal/discovery-go/internal/gosource"

	"tinfra.internal/discovery-go/internal/difftest"
	"tinfra.internal/discovery-go/internal/frameworks/fiber"
)

func TestLockedLookupInference(t *testing.T) {
	root := t.TempDir()
	fixture := "../../../../../tests/projects/checkout/services/billing"
	var source string
	for _, name := range []string{"go.mod", "go.sum", "main.go"} {
		data, err := os.ReadFile(filepath.Join(fixture, name))
		if err != nil {
			t.Fatal(err)
		}
		if name == "main.go" {
			source = string(data)
		}
		if err := os.WriteFile(filepath.Join(root, name), data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	selected := []gosource.Selection{{ID: "by-order", Path: "/invoices/by-order"}}
	report, err := difftest.Analyze(t, fiber.Analyze, root, selected)
	if err != nil {
		t.Fatal(err)
	}
	responses := report.Operations[0].Responses
	if len(responses) != 4 || responses[2].Status != 404 || responses[3].Status != 200 {
		t.Fatalf("unexpected responses: %#v", responses)
	}
	props := responses[3].Schema.(map[string]any)["properties"].(map[string]any)
	for _, key := range []string{"orderId", "invoiceId"} {
		if props[key].(map[string]any)["type"] != "string" {
			t.Fatalf("missing string property %s", key)
		}
	}
	altered := strings.Replace(source, "if !found {\n\t\treturn c.Status(fiber.StatusNotFound)", "if found {\n\t\treturn c.Status(fiber.StatusNotFound)", 1)
	if altered == source {
		t.Fatal("fixture lookup guard not found")
	}
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(altered), 0o600); err != nil {
		t.Fatal(err)
	}
	if _, err := difftest.Analyze(t, fiber.Analyze, root, selected); err == nil || !strings.Contains(err.Error(), "expected missing-result guard") {
		t.Fatalf("expected lookup guard rejection, got %v", err)
	}
}
