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

func TestTypedJSONHandler(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type Ctx interface { Body() []byte; Status(int) Ctx; JSON(any) error }
 type App struct{}
 func New() *App { return nil }
 func (*App) Post(string,...any) {}
 func (*App) Put(string,...any) {}
 `,
		"main.go": `package main
 import ("bytes"; "encoding/json"; "regexp"; "github.com/gofiber/fiber/v3")
 type request struct { ID string ` + "`json:\"id\"`" + `; Count json.RawMessage ` + "`json:\"count,omitempty\"`" + ` }
 type result struct { Items []string ` + "`json:\"items\"`" + ` }
 type failure struct { Error string ` + "`json:\"error\"`" + ` }
 type handler struct{}
 var pattern = regexp.MustCompile("^[a-z]+$")
 func (*handler) run(c fiber.Ctx) error {
  var input request
  decoder:=json.NewDecoder(bytes.NewReader(c.Body())); decoder.DisallowUnknownFields()
  if err:=decoder.Decode(&input); err!=nil {return c.Status(400).JSON(failure{})}
  if !pattern.MatchString(input.ID) {return c.Status(400).JSON(failure{})}
  var count int
  if len(input.Count)>0 {if bytes.Equal(bytes.TrimSpace(input.Count),[]byte("null")) || json.Unmarshal(input.Count,&count)!=nil {return c.Status(400).JSON(failure{})}}
  return c.JSON(result{})
 }
 func main() {app:=buildApp(); _=app}
 func buildApp() *fiber.App {app:=fiber.New(); h:=&handler{}; app.Post("/run",h.run); return app}
 `,
	}
	for name, data := range files {
		p := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	selected := []gosource.Selection{{ID: "run", Path: "/run"}}
	report, err := difftest.Analyze(t, fiber.Analyze, root, selected)
	if err != nil {
		t.Fatal(err)
	}
	schema := report.Operations[0].Body.Schema.(map[string]any)
	props := schema["properties"].(map[string]any)
	if props["count"].(map[string]any)["type"] != "integer" || props["id"].(map[string]any)["minLength"] != 1 {
		t.Fatalf("unexpected body: %#v", schema)
	}
	if len(report.Operations[0].Responses) != 2 {
		t.Fatalf("unexpected responses: %#v", report.Operations[0].Responses)
	}
	alias := strings.Replace(files["main.go"], "type request struct", "type raw = json.RawMessage\ntype request struct", 1)
	alias = strings.Replace(alias, "Count json.RawMessage", "Count raw", 1)
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(alias), 0o644); err != nil {
		t.Fatal(err)
	}
	aliasReport, err := difftest.Analyze(t, fiber.Analyze, root, selected)
	if err != nil {
		t.Fatalf("raw JSON alias: %v", err)
	}
	aliasProps := aliasReport.Operations[0].Body.Schema.(map[string]any)["properties"].(map[string]any)
	if aliasProps["count"].(map[string]any)["type"] != "integer" {
		t.Fatalf("raw JSON alias schema: %#v", aliasProps["count"])
	}
	if _, err := difftest.Analyze(t, fiber.Analyze, root, []gosource.Selection{{ID: "run", Method: "PUT", Path: "/run"}}); err == nil || !strings.Contains(err.Error(), "expected one static route, found 0") {
		t.Fatalf("expected unregistered indirect PUT rejection, got %v", err)
	}
	direct := strings.Replace(files["main.go"], `func main() {app:=buildApp(); _=app}`, `func main() {app:=fiber.New(); h:=&handler{}; app.Put("/run/:id",h.run)}`, 1)
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(direct), 0o644); err != nil {
		t.Fatal(err)
	}
	typed, err := difftest.Analyze(t, fiber.Analyze, root, []gosource.Selection{{ID: "typed", Method: "PUT", Path: "/run/:id"}})
	if err != nil || typed.Operations[0].Body == nil {
		t.Fatalf("typed PUT: %v", err)
	}
	bad := strings.Replace(files["main.go"], `bytes.Equal(bytes.TrimSpace(input.Count),[]byte("null")) || `, "", 1)
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(bad), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := difftest.Analyze(t, fiber.Analyze, root, selected); err == nil || !strings.Contains(err.Error(), "guarded non-null") {
		t.Fatalf("expected rejection, got %v", err)
	}
	for _, tc := range []struct{ source, want string }{
		{strings.Replace(files["main.go"], "decoder.DisallowUnknownFields()", "if false { decoder.DisallowUnknownFields() }", 1), "top level"},
		{strings.Replace(files["main.go"], "var count int", "func() { _ = c.Body() }(); var count int", 1), "context captured"},
		{strings.Replace(files["main.go"], "if len(input.Count)>0", "len := func([]byte) int { return 1 }; if len(input.Count)>0", 1), "guarded non-null"},
		{strings.Replace(files["main.go"], "Count json.RawMessage", "Count []byte", 1), "byte slices use base64"},
		{strings.Replace(strings.Replace(files["main.go"], "type request struct", "type raw json.RawMessage\ntype request struct", 1), "Count json.RawMessage", "Count raw", 1), "byte slices use base64"},
	} {
		if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(tc.source), 0o644); err != nil {
			t.Fatal(err)
		}
		if _, err := difftest.Analyze(t, fiber.Analyze, root, selected); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("expected %q, got %v", tc.want, err)
		}
	}
}
