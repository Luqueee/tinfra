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

const helperFiber = `package fiber
 type Map map[string]any
 type Ctx interface { Query(string,...string) string; Get(string,...string) string; Set(string,string); Locals(any,...any) any; Body() []byte; Bind() *Bind; Status(int) Ctx; JSON(any) error }
 type Bind struct{}
 func (*Bind) JSON(any) error { return nil }
 type App struct{}
 func New() *App { return nil }
 func (*App) Get(string,...any) {}
 func (*App) Post(string,...any) {}
 `

// helperPrelude mirrors the helper kinds of a real service: effect-only (also across packages),
// body reader and constant-status response writer.
const helperPrelude = `package main
 import ("bytes"; "encoding/json"; "fmt"; "github.com/gofiber/fiber/v3"; "example.test/app/stash")
 type input struct { Name string ` + "`json:\"name\"`" + ` }
 func tag(c fiber.Ctx, v any) { stash.Put(c, fmt.Sprint(v)); c.Set("X-Tag", "1") }
 func parseBody(c fiber.Ctx, dst any) (bool, error) {
  raw := bytes.TrimSpace(c.Body())
  if len(raw) == 0 { return false, nil }
  return true, json.Unmarshal(raw, dst)
 }
 func parseOnly(c fiber.Ctx, dst any) error { return json.Unmarshal(c.Body(), dst) }
 func bad(c fiber.Ctx) error { tag(c, 1); return c.Status(400).JSON(fiber.Map{"error": "bad"}) }
 func unprocessable(c fiber.Ctx) error { return c.Status(422).JSON(fiber.Map{"error": "name"}) }
 func done(c fiber.Ctx) error { return c.Status(200).JSON(fiber.Map{"ok": "yes"}) }
 func main() { app := buildApp(); _ = app }
 func buildApp() *fiber.App { app := fiber.New(); app.Get("/x", h); app.Post("/x", h); return app }
 `

func analyzeHelpers(t *testing.T, method, handler string) (gosource.Report, error) {
	t.Helper()
	root := t.TempDir()
	files := map[string]string{
		"go.mod":         "module example.test/app\n\ngo 1.25\n\nrequire github.com/gofiber/fiber/v3 v3.0.0\nreplace github.com/gofiber/fiber/v3 => ./fiber\n",
		"fiber/go.mod":   "module github.com/gofiber/fiber/v3\n\ngo 1.25\n",
		"fiber/fiber.go": helperFiber,
		"stash/stash.go": "package stash\n import \"github.com/gofiber/fiber/v3\"\n func Put(c fiber.Ctx, v string) { c.Locals(\"k\", v) }\n",
		"main.go":        helperPrelude + handler,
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
	return difftest.Analyze(t, fiber.Analyze, root, []gosource.Selection{{ID: "x", Method: method, Path: "/x"}})
}

func TestContextHelpersAreFollowedWhenProven(t *testing.T) {
	get, err := analyzeHelpers(t, "GET", `
 func h(c fiber.Ctx) error {
  q := c.Query("q")
  tag(c, q)
  if q == "" { return bad(c) }
  return done(c)
 }`)
	if err != nil {
		t.Fatal(err)
	}
	op := get.Operations[0]
	if len(op.Responses) != 2 || op.Responses[0].Status != 400 || op.Responses[1].Status != 200 || len(op.Query) != 1 {
		t.Fatalf("unexpected GET report: %#v", op)
	}
	for _, handler := range []string{"if _, err := parseBody(c, &body)", "if err := parseOnly(c, &body)"} {
		post, err := analyzeHelpers(t, "POST", `
 func h(c fiber.Ctx) error {
  var body input
  `+handler+`; err != nil { return bad(c) }
  if body.Name == "" { return unprocessable(c) }
  return c.Status(200).JSON(fiber.Map{"name": body.Name})
 }`)
		if err != nil {
			t.Fatal(err)
		}
		op := post.Operations[0]
		if op.Body == nil || len(op.Responses) != 3 {
			t.Fatalf("%s: unexpected POST report: %#v", handler, op)
		}
	}
}

func TestContextHelpersFailClosed(t *testing.T) {
	cases := []struct{ name, method, source, want string }{
		{"dynamic status", "GET", `func code() int { return 200 }
 func dyn(c fiber.Ctx) error { return c.Status(code()).JSON(fiber.Map{"a": "b"}) }
 func h(c fiber.Ctx) error { return dyn(c) }`, "status must be a constant integer"},
		{"generic helper", "GET", `func gen[T any](c fiber.Ctx, v T) error { return c.Status(200).JSON(fiber.Map{"a": "b"}) }
 func h(c fiber.Ctx) error { return gen(c, 1) }`, "is generic"},
		{"stored context", "GET", `var saved fiber.Ctx
 func keep(c fiber.Ctx) { saved = c }
 func h(c fiber.Ctx) error { keep(c); return done(c) }`, "context cannot escape"},
		{"context read", "GET", `func peek(c fiber.Ctx) { _ = c.Get("x") }
 func h(c fiber.Ctx) error { peek(c); return done(c) }`, "unsupported context method Get"},
		{"goroutine", "GET", `func spawn(c fiber.Ctx) { go func() { c.Set("a", "b") }() }
 func h(c fiber.Ctx) error { spawn(c); return done(c) }`, "captured by a closure"},
		{"method helper", "GET", `type sink struct{}
 func (sink) put(c fiber.Ctx) {}
 func h(c fiber.Ctx) error { sink{}.put(c); return done(c) }`, "not a plain same-module function"},
		{"closure helper", "GET", `func h(c fiber.Ctx) error { f := func(c fiber.Ctx) {}; f(c); return done(c) }`, "not a plain same-module function"},
		{"other module", "GET", `func h(c fiber.Ctx) error { fmt.Sprint(c); return done(c) }`, "not a plain same-module function"},
		{"recursion", "GET", `func loop(c fiber.Ctx) { loop(c) }
 func h(c fiber.Ctx) error { loop(c); return done(c) }`, "nested too deeply or recursive"},
		{"effect returns value", "GET", `func ret(c fiber.Ctx) error { c.Set("a", "b"); return nil }
 func h(c fiber.Ctx) error { _ = ret(c); return done(c) }`, "must not return values"},
		{"forward to writer", "GET", `func fwd(c fiber.Ctx) { _ = done(c) }
 func h(c fiber.Ctx) error { fwd(c); return done(c) }`, "not effect-only"},
		{"read and write", "GET", `func both(c fiber.Ctx) error { _ = c.Body(); return c.Status(200).JSON(fiber.Map{"a": "b"}) }
 func h(c fiber.Ctx) error { return both(c) }`, "both reads the request body and writes"},
		{"writer after logic", "GET", `func late(c fiber.Ctx) error { n := 1; _ = n; return c.Status(200).JSON(fiber.Map{"a": "b"}) }
 func h(c fiber.Ctx) error { return late(c) }`, "only effect-only helper calls may precede"},
		{"writer with parameter body", "GET", `func echo(c fiber.Ctx, v string) error { return c.Status(200).JSON(fiber.Map{"a": v}) }
 func h(c fiber.Ctx) error { return echo(c, "x") }`, "expected literal or bound string field"},
		{"destination leaks", "POST", `var kept any
 func leak(c fiber.Ctx, dst any) error { kept = dst; return json.Unmarshal(c.Body(), dst) }
 func h(c fiber.Ctx) error { var body input; if err := leak(c, &body); err != nil { return bad(c) }; return done(c) }`, "used outside json.Unmarshal"},
		{"too deep", "GET", `func d3(c fiber.Ctx) { c.Set("a", "b") }
 func d2(c fiber.Ctx) { d3(c) }
 func d1(c fiber.Ctx) { d2(c) }
 func d0(c fiber.Ctx) { d1(c) }
 func h(c fiber.Ctx) error { d0(c); return done(c) }`, "nested too deeply or recursive"},
		{"empty body flag", "POST", `func flag(c fiber.Ctx, ok bool) error { return c.Status(400).JSON(fiber.Map{"error": "flag"}) }
 func h(c fiber.Ctx) error { var body input; if ok, err := parseBody(c, &body); err != nil { return flag(c, ok) }; return done(c) }`, "empty-body flag"},
		{"writer is not a reader", "POST", `func notRead(c fiber.Ctx, dst any) error { return c.Status(200).JSON(fiber.Map{"a": "b"}) }
 func h(c fiber.Ctx) error { var body input; if err := notRead(c, &body); err != nil { return bad(c) }; return done(c) }`, "does not read the request body"},
	}
	for _, tc := range cases {
		_, err := analyzeHelpers(t, tc.method, "\n "+tc.source)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: expected %q, got %v", tc.name, tc.want, err)
		}
	}
}
