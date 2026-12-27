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

func TestSharedStructGuardsArePerHandler(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type Map map[string]any
 const StatusBadRequest = 400
 type Ctx interface { Bind() *Bind; Status(int) Ctx; JSON(any) error }
 type Bind struct{}
 func (*Bind) JSON(any) error { return nil }
 type App struct{}
 type Group struct{}
 func New() *App { return nil }
 func (*App) Group(string) *Group { return nil }
 func (*Group) Post(string, any) {}
 `,
		"main.go": `package main
 import "github.com/gofiber/fiber/v3"
 func main() { app := fiber.New(); api := app.Group("/api"); api.Post("/strict", strict); api.Post("/relaxed", relaxed) }
 `,
		"handlers.go": `package main
 import "github.com/gofiber/fiber/v3"
 type input struct { Email string ` + "`json:\"email\"`" + ` }
 func strict(c fiber.Ctx) error { var body input; if err := c.Bind().JSON(&body); err != nil { return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error":"invalid_json"}) }; if body.Email == "" { return c.Status(422).JSON(fiber.Map{"error":"email_required"}) }; return c.Status(200).JSON(fiber.Map{"email":body.Email}) }
 func relaxed(c fiber.Ctx) error { var body input; if err := c.Bind().JSON(&body); err != nil { return c.Status(fiber.StatusBadRequest).JSON(fiber.Map{"error":"invalid_json"}) }; return c.Status(200).JSON(fiber.Map{"email":body.Email}) }
 `,
	}
	for name, data := range files {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0644); err != nil {
			t.Fatal(err)
		}
	}
	selections := []gosource.Selection{
		{ID: "strict", Path: "/api/strict"},
		{ID: "relaxed", Path: "/api/relaxed"},
	}
	report, err := difftest.Analyze(t, fiber.Analyze, root, selections)
	if err != nil {
		t.Fatal(err)
	}
	strict, relaxed := report.Operations[0], report.Operations[1]
	if strict.Responses[0].Status != 400 {
		t.Fatal("named status constant was not resolved")
	}
	obj := strict.Body.Schema.(map[string]any)
	if len(obj["required"].([]string)) != 1 {
		t.Fatal("strict field must be required")
	}
	alternatives, ok := relaxed.Body.Schema.(map[string]any)["anyOf"].([]any)
	if !ok || len(alternatives) != 2 {
		t.Fatal("relaxed body must accept null")
	}
	props := alternatives[0].(map[string]any)["properties"].(map[string]any)
	if _, ok := props["email"].(map[string]any)["minLength"]; ok {
		t.Fatal("strict guard leaked into relaxed handler")
	}
	assertReject := func(want string) {
		t.Helper()
		if _, err := difftest.Analyze(t, fiber.Analyze, root, selections); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("expected %q rejection, got %v", want, err)
		}
	}
	conditional := strings.Replace(files["main.go"], `api.Post("/strict", strict)`, `if true { api.Post("/strict", strict) }`, 1)
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(conditional), 0644); err != nil {
		t.Fatal(err)
	}
	assertReject("unsupported use of tracked router")
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(files["main.go"]), 0644); err != nil {
		t.Fatal(err)
	}
	indirect := `package main
import "github.com/gofiber/fiber/v3"
func main() { app := buildApp(); _ = app }
func buildApp() *fiber.App { return fiber.New() }
`
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(indirect), 0644); err != nil {
		t.Fatal(err)
	}
	assertReject("ROUTER: ambiguous returned app")
	directAndIndirect := strings.Replace(files["main.go"], "app := fiber.New()", "other := buildApp(); _ = other; app := fiber.New()", 1) +
		"\nfunc buildApp() *fiber.App { return fiber.New() }\n"
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(directAndIndirect), 0644); err != nil {
		t.Fatal(err)
	}
	if _, err := difftest.Analyze(t, fiber.Analyze, root, selections); err != nil {
		t.Fatalf("direct routes with unrelated factory: %v", err)
	}
	if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(files["main.go"]), 0644); err != nil {
		t.Fatal(err)
	}
	custom := files["handlers.go"] + "\nfunc (*input) UnmarshalJSON([]byte) error { return nil }\n"
	if err := os.WriteFile(filepath.Join(root, "handlers.go"), []byte(custom), 0644); err != nil {
		t.Fatal(err)
	}
	assertReject("custom JSON decoding")
}
