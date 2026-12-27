package fiber_test

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"tinfra.internal/discovery-go/internal/difftest"
	"tinfra.internal/discovery-go/internal/frameworks/fiber"
	"tinfra.internal/discovery-go/internal/gosource"
)

// The fixture mirrors a service whose routes live in another package and whose handlers are factories.
func TestIndirectRegistrationWithHandlerFactories(t *testing.T) {
	root := t.TempDir()
	files := map[string]string{
		"go.mod":       "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod": "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": `package fiber
 type Map map[string]any
 type Ctx interface { Query(string,...string) string; Get(string,...string) string; Next() error; Body() []byte; Bind() *Bind; Status(int) Ctx; JSON(any) error }
 type Bind struct{}
 func (*Bind) JSON(any) error { return nil }
 type Handler = func(Ctx) error
 type App struct{}
 func New() *App { return nil }
 func (*App) Get(string,...any) {}
 func (*App) Post(string,...any) {}
 func (*App) Delete(string,...any) {}
 func (*App) Use(...any) {}
 `,
		"internal/system/system.go": "package system\ntype Deps struct{}\n",
		"internal/middlewares/auth.go": `package middlewares
 import "github.com/gofiber/fiber/v3"
 func Auth(secret string) fiber.Handler {
  return func(c fiber.Ctx) error {
   if c.Get("Authorization") == "" { return c.Status(401).JSON(fiber.Map{"error": "unauthorized"}) }
   return c.Next()
  }
 }
 `,
		"internal/handlers/handlers.go": `package handlers
 import (
  "github.com/gofiber/fiber/v3"
  "example.test/app/internal/system"
 )
 func NewHealth(d *system.Deps) fiber.Handler {
  return func(c fiber.Ctx) error { return c.Status(200).JSON(fiber.Map{"ok": "yes"}) }
 }
 func NewList(d *system.Deps) fiber.Handler {
  return func(c fiber.Ctx) error {
   q := c.Query("q")
   if q == "" { return c.Status(400).JSON(fiber.Map{"error": "missing"}) }
   return c.Status(200).JSON(fiber.Map{"q": q})
  }
 }
 func NewCreate(d *system.Deps) fiber.Handler {
  type input struct { Name string ` + "`json:\"name\"`" + ` }
  return func(c fiber.Ctx) error {
   var body input
   if err := c.Bind().JSON(&body); err != nil { return c.Status(400).JSON(fiber.Map{"error": "bad"}) }
   return c.Status(200).JSON(fiber.Map{"name": body.Name})
  }
 }
 func NewRemove(d *system.Deps) fiber.Handler {
  return func(c fiber.Ctx) error { return c.Status(200).JSON(fiber.Map{"ok": "yes"}) }
 }
 func NotAFactory(d *system.Deps) func(fiber.Ctx) {
  return func(c fiber.Ctx) {}
 }
 `,
		"internal/routers/routers.go": `package routers
 import (
  "github.com/gofiber/fiber/v3"
  "example.test/app/internal/handlers"
  "example.test/app/internal/system"
 )
 func Register(app *fiber.App, auth fiber.Handler, d *system.Deps) {
  app.Get("/health", handlers.NewHealth(d))
  app.Get("/items", auth, handlers.NewList(d))
  app.Post("/items/multi", auth, handlers.NewCreate(d))
  app.Delete("/items/remove", auth, handlers.NewRemove(d))
 }
 `,
		"cmd/server/main.go": `package main
 import (
  "github.com/gofiber/fiber/v3"
  "example.test/app/internal/middlewares"
  "example.test/app/internal/routers"
  "example.test/app/internal/system"
 )
 func main() { app := buildApp(&system.Deps{}); _ = app }
 func buildApp(d *system.Deps) *fiber.App {
  app := fiber.New()
  auth := middlewares.Auth("secret")
  app.Use(auth)
  if d != nil {
   routers.Register(app, auth, d)
  }
  return app
 }
 `,
	}
	write := func(name, data string) {
		t.Helper()
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	for name, data := range files {
		write(name, data)
	}
	entry := filepath.Join(root, "cmd/server")
	all := []gosource.Selection{
		{ID: "health", Method: "GET", Path: "/health"},
		{ID: "list", Method: "GET", Path: "/items"},
		{ID: "create", Path: "/items/multi"},
		{ID: "remove", Method: "DELETE", Path: "/items/remove"},
	}
	report, err := difftest.Analyze(t, fiber.Analyze, entry, all)
	if err != nil {
		t.Fatal(err)
	}
	ops := report.Operations
	if len(ops) != 4 || len(ops[0].Headers) != 0 || len(ops[1].Headers) != 1 || ops[1].Headers[0].Name != "Authorization" || len(ops[1].Query) != 1 || ops[2].Body == nil || ops[1].Body != nil || ops[3].Body != nil {
		t.Fatalf("unexpected report: %#v", ops)
	}

	check := func(source, name, data, want string, selected ...gosource.Selection) {
		t.Helper()
		write(name, strings.Replace(files[name], source, data, 1))
		defer write(name, files[name])
		if len(selected) == 0 {
			selected = all
		}
		if _, err := difftest.Analyze(t, fiber.Analyze, entry, selected); err == nil || !strings.Contains(err.Error(), want) {
			t.Fatalf("%s: expected %q, got %v", data, want, err)
		}
	}
	const main, router, handlers = "cmd/server/main.go", "internal/routers/routers.go", "internal/handlers/handlers.go"
	check("if d != nil {", main, "if d != nil && true {", "conditional registration is ambiguous")
	check("if d != nil {", main, "for range 2 {", "conditional registration is ambiguous")
	check("if d != nil {\n   routers.Register(app, auth, d)\n  }", main, "if d != nil { _ = d } else {\n   routers.Register(app, auth, d)\n  }", "conditional registration is ambiguous")
	check(`app.Get("/items", auth,`, router, `if d != nil && true { app.Get("/items", auth, handlers.NewList(d)) }; app.Get("/other", auth,`, "conditional registration is ambiguous")
	check(`app.Get("/items", auth,`, router, `p := "/items"; app.Get(p, auth,`, "route path must be literal")
	check(`app.Get("/items", auth,`, router, `app.Get("/items", func(c fiber.Ctx) error { return c.Next() },`, "expected a declared middleware factory")
	check(`app.Get("/items", auth,`, router, `app.Get("/items", handlers.NewHealth(d), `, "unsupported route middleware")
	check("handlers.NewHealth(d))", router, "handlers.NotAFactory(d))", "route handler factory must return fiber.Handler")
	check("func NewRemove(d *system.Deps) fiber.Handler {\n", handlers, "func NewRemove(d *system.Deps) fiber.Handler {\n  _ = d\n", "may only declare types")
	check(`app.Post("/items/multi"`, router, `app.Post("/items/multi", auth, handlers.NewCreate(d)); app.Post("/items/multi"`, "multiple static POST registrations", gosource.Selection{ID: "create", Path: "/items/multi"})
}
