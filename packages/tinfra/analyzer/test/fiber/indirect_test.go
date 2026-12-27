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

func TestIndirectRouteDiscoveryFailsClosed(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type App struct{}
 func New(...any) *App { return nil }
 func (*App) Post(string, ...any) {}
 func (*App) Use(...any) {}
`,
		"cmd/server/main.go": `package main
import (
 "sync"
 "github.com/gofiber/fiber/v3"
 "example.test/app/internal/routers"
)
func main() { app := buildApp(); _ = app }
func buildApp() *fiber.App {
 app := fiber.New(1)
 var cache sync.Map
 cache.Load(app)
 cache.LoadOrStore(app, 1)
 app.Use(1)
 routers.Other(app)
 routers.Register(app)
 return app
}
`,
		"internal/routers/router.go": `package routers
import "github.com/gofiber/fiber/v3"
func Other(app *fiber.App) { app.Post("/other", 1, 2) }
func Register(app *fiber.App) { app.Post("/target", 1, 2) }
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
	entry := filepath.Join(root, "cmd/server")
	selection := []gosource.Selection{{ID: "target", Path: "/target"}}
	check := func(want string) {
		t.Helper()
		if _, err := difftest.Analyze(t, fiber.Analyze, entry, selection); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("expected %q, got %v", want, err)
		}
	}
	check(filepath.Join(root, "internal/routers/router.go") + ":4:")
	check("cannot resolve declared route handler")
	mainFile := filepath.Join(entry, "main.go")
	if err := os.WriteFile(mainFile, []byte(strings.Replace(files["cmd/server/main.go"], "cache.LoadOrStore(app, 1)", "cache.LoadOrStore(1, app)", 1)), 0644); err != nil {
		t.Fatal(err)
	}
	check("cannot resolve function receiving the tracked app")
	if err := os.WriteFile(mainFile, []byte(strings.Replace(files["cmd/server/main.go"], "routers.Register(app)", "routers.Register(app); routers.Register(app)", 1)), 0644); err != nil {
		t.Fatal(err)
	}
	check("multiple static POST registrations")
	if err := os.WriteFile(mainFile, []byte(files["cmd/server/main.go"]), 0644); err != nil {
		t.Fatal(err)
	}
	router := filepath.Join(root, "internal/routers/router.go")
	if err := os.WriteFile(router, []byte(strings.Replace(files["internal/routers/router.go"], `app.Post("/target", 1, 2)`, `app.Post("/target", 1, 2); app.Post("/TARGET/", 1, 2)`, 1)), 0644); err != nil {
		t.Fatal(err)
	}
	check("multiple static POST registrations")
	if err := os.WriteFile(router, []byte(strings.Replace(files["internal/routers/router.go"], `app.Post("/target", 1, 2)`, `if true { app.Post("/target", 1, 2) }`, 1)), 0644); err != nil {
		t.Fatal(err)
	}
	check("conditional registration is ambiguous")
	if err := os.WriteFile(router, []byte(strings.Replace(files["internal/routers/router.go"], `app.Post("/target", 1, 2)`, `app.Post("/target", 1)`, 1)), 0644); err != nil {
		t.Fatal(err)
	}
	check("cannot resolve declared route handler")
	if err := os.WriteFile(router, []byte(strings.Replace(files["internal/routers/router.go"], `app.Post("/target", 1, 2)`, `app.Post(path(), 1, 2)`, 1)+"\nfunc path() string { return \"/target\" }\n"), 0644); err != nil {
		t.Fatal(err)
	}
	check("route path must be literal")
}
