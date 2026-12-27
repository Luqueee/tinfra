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

func TestBoundBodyEcho(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type Ctx interface { Bind() *Bind; Status(int) Ctx; JSON(any) error }
 type Bind struct{}
 func (*Bind) Body(any) error {return nil}
 type Map map[string]any
 type App struct{}
 func New() *App {return nil}
 func (*App) Post(string,...any) {}`,
		"main.go": `package main
 import "github.com/gofiber/fiber/v3"
 type contact struct { Name string ` + "`json:\"name\"`" + `; Email string ` + "`json:\"email\"`" + `; Age int ` + "`json:\"age\"`" + ` }
 func bind(c fiber.Ctx) error {
  var form contact
  if err := c.Bind().Body(&form); err != nil {return c.Status(400).JSON(fiber.Map{"error": err.Error()})}
  return c.Status(200).JSON(form)
 }
 func main() {app:=fiber.New(); app.Post("/struct",bind)}`,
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
	selected := []gosource.Selection{{ID: "bind", Path: "/struct"}}
	report, err := difftest.Analyze(t, fiber.Analyze, root, selected)
	if err != nil {
		t.Fatal(err)
	}
	op := report.Operations[0]
	input := op.Body.Schema.(map[string]any)["anyOf"].([]any)[0].(map[string]any)["properties"].(map[string]any)
	age := input["age"].(map[string]any)["anyOf"].([]any)[0].(map[string]any)
	if age["type"] != "integer" {
		t.Fatalf("unexpected input: %#v", input)
	}
	output := op.Responses[1].Schema.(map[string]any)
	if op.Responses[0].Status != 400 || op.Responses[1].Status != 200 || output["properties"].(map[string]any)["name"].(map[string]any)["type"] != "string" {
		t.Fatalf("unexpected responses: %#v", op.Responses)
	}
	for _, source := range []string{
		strings.Replace(files["main.go"], "return c.Status(200).JSON(form)", "form.Name = \"changed\"; return c.Status(200).JSON(form)", 1),
		files["main.go"] + "\nfunc (*contact) UnmarshalJSON([]byte) error { return nil }\n",
		strings.Replace(files["main.go"], "Age int", "Age []int", 1),
		strings.Replace(files["main.go"], "err.Error()", "\"fixed\" + err.Error()", 1),
		strings.Replace(files["main.go"], "Status(200)", "Status(204)", 1),
		strings.Replace(files["main.go"], "Status(200)", "Status(205)", 1),
	} {
		if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(source), 0644); err != nil {
			t.Fatal(err)
		}
		if _, err := difftest.Analyze(t, fiber.Analyze, root, selected); err == nil {
			t.Fatal("unsupported handler was accepted")
		}
	}
}
