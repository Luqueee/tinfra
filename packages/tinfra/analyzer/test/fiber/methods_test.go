package fiber_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tinfra.internal/discovery-go/internal/gosource"

	"tinfra.internal/discovery-go/internal/difftest"
	"tinfra.internal/discovery-go/internal/frameworks/fiber"
)

func TestMethodsAndParameters(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type Map map[string]any
 type Ctx interface { Query(string,...string) string; Queries() map[string]string; Params(string,...string) string; Body() []byte; Bind() *Bind; Status(int) Ctx; JSON(any) error }
 type Bind struct{}
 func (*Bind) JSON(any) error { return nil }
 type App struct{}
 func New() *App { return nil }
 func (*App) Get(string,any) {}
 func (*App) Post(string,any) {}
 func (*App) Put(string,any) {}
 func (*App) Patch(string,any) {}
 func (*App) Delete(string,any) {}
 func (*App) Group(string) *App { return nil }
 `,
		"main.go": `package main
 import "github.com/gofiber/fiber/v3"
 type input struct { Name string ` + "`json:\"name\"`" + ` }
 func read(c fiber.Ctx) error { id := c.Params("id"); q := c.Query("q", id); if q == "" { return c.Status(400).JSON(fiber.Map{"error":"missing"}) }; opt := c.Query("opt"); return c.Status(200).JSON(fiber.Map{"id":id,"optional":opt}) }
 func change(c fiber.Ctx) error { var body input; if err := c.Bind().JSON(&body); err != nil { return c.Status(400).JSON(fiber.Map{"error":"bad"}) }; return c.Status(200).JSON(fiber.Map{"name":body.Name}) }
 func remove(c fiber.Ctx) error { return c.Status(200).JSON(fiber.Map{"ok":"yes"}) }
 func main() { app := fiber.New(); app.Get("/health", func(c fiber.Ctx) error { return nil }); app.Get("/users/:id", read); app.Put("/users/:id", change); app.Patch("/users/:id", change); app.Delete("/users/:id", remove) }
 `,
	}
	for name, content := range files {
		p := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(p), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(content), 0644); err != nil {
			t.Fatal(err)
		}
	}
	main := files["main.go"]
	write := func(src string) {
		t.Helper()
		if err := os.WriteFile(filepath.Join(root, "main.go"), []byte(src), 0644); err != nil {
			t.Fatal(err)
		}
	}
	write(main)
	selections := []gosource.Selection{{ID: "read", Method: "GET", Path: "/users/:id"}, {ID: "put", Method: "PUT", Path: "/users/:id"}, {ID: "patch", Method: "PATCH", Path: "/users/:id"}, {ID: "delete", Method: "DELETE", Path: "/users/:id"}}
	report, err := difftest.Analyze(t, fiber.Analyze, root, selections)
	if err != nil {
		t.Fatal(err)
	}
	data, err := json.Marshal(report)
	if err != nil {
		t.Fatal(err)
	}
	var wire struct {
		Version    int `json:"version"`
		Operations []struct {
			Method string          `json:"method"`
			Body   json.RawMessage `json:"body"`
			Params []struct {
				Name string `json:"name"`
			} `json:"params"`
			Query []struct {
				Name     string `json:"name"`
				Required bool   `json:"required"`
			} `json:"query"`
		} `json:"operations"`
	}
	if err := json.Unmarshal(data, &wire); err != nil {
		t.Fatal(err)
	}
	if wire.Version != 3 || len(wire.Operations) != 4 || wire.Operations[0].Body != nil || len(wire.Operations[0].Params) != 1 || wire.Operations[0].Params[0].Name != "id" || len(wire.Operations[0].Query) != 2 || wire.Operations[0].Query[0].Required || wire.Operations[0].Query[1].Required || wire.Operations[1].Body == nil || wire.Operations[2].Body == nil || wire.Operations[3].Body != nil {
		t.Fatalf("unexpected report: %s", data)
	}
	cases := []struct{ name, from, to, path, want string }{
		{"dynamic query", `c.Query("q", id)`, `c.Query(id)`, "/users/:id", "literal"},
		{"queries", `q := c.Query("q", id)`, `q := c.Queries()[id]`, "/users/:id", "Queries"},
		{"unknown param", `c.Params("id")`, `c.Params("other")`, "/users/:id", "unknown path"},
		{"body", `id := c.Params("id")`, `id := string(c.Body())`, "/users/:id", "BODY"},
		{"regex", `"/users/:id", read`, `"/users/:id<int>", read`, "/users/:id<int>", "route path"},
		{"optional", `"/users/:id", read`, `"/users/:id?", read`, "/users/:id?", "route path"},
		{"wildcard", `"/users/:id", read`, `"/users/*", read`, "/users/*", "route path"},
		{"duplicate param", `"/users/:id", read`, `"/users/:id/:id", read`, "/users/:id/:id", "route path"},
		{"duplicate route", `app.Get("/users/:id", read)`, `app.Get("/users/:id", read); app.Get("/users/:id", read)`, "/users/:id", "found 2"},
		{"group param", `app := fiber.New()`, `app := fiber.New(); group := app.Group("/:group"); _ = group`, "/users/:id", "group path"},
		{"missing", `"/users/:id", read`, `"/other", read`, "/users/:id", "found 0"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			write(strings.Replace(main, tc.from, tc.to, 1))
			_, err := difftest.Analyze(t, fiber.Analyze, root, []gosource.Selection{{ID: "x", Method: "GET", Path: tc.path}})
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Fatalf("expected %q, got %v", tc.want, err)
			}
		})
	}
}
