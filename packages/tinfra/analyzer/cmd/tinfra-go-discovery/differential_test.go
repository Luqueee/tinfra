package main

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"golang.org/x/tools/txtar"

	"tinfra.internal/discovery-go/internal/difftest"
)

const goMod = "module example.test/app\n\ngo 1.25\n\nrequire github.com/gin-gonic/gin v0.0.0\n\nreplace github.com/gin-gonic/gin => ./gin\n"

// write puts the files next to the stand-in Gin module in root; "go.mod" defaults to goMod.
func write(t *testing.T, root string, files map[string]string) {
	t.Helper()
	all := map[string]string{"go.mod": goMod}
	for _, name := range []string{"go.mod", "gin.go"} {
		data, err := os.ReadFile(filepath.Join("..", "..", "test", "gin", "testdata", "gin", name))
		if err != nil {
			t.Fatal(err)
		}
		all["gin/"+name] = string(data)
	}
	for name, data := range files {
		all[name] = data
	}
	for name, data := range all {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

// same runs the analyzer on root with both loaders and checks that the native stdout or
// error, which the list loader must reproduce, contains want.
func same(t *testing.T, root string, selections []string, want ...string) {
	t.Helper()
	args := []string{"gin", root}
	for _, s := range selections {
		args = append(args, strings.Fields(s)...)
	}
	out, err := difftest.Same(t, root, func(ctx context.Context) (string, error) {
		var out strings.Builder
		err := run(ctx, args, &out)
		return out.String(), err
	})
	if err != nil {
		out = err.Error()
	}
	for _, w := range want {
		if !strings.Contains(out, w) {
			t.Errorf("result lacks %q: %s", w, out)
		}
	}
}

// TestLoaders runs each testdata/*.txtar project; its comment lists the selections and, after
// "want:", text the result must contain.
func TestLoaders(t *testing.T) {
	names, err := filepath.Glob("testdata/*.txtar")
	if err != nil || len(names) == 0 {
		t.Fatal("no fixtures", err)
	}
	for _, name := range names {
		t.Run(strings.TrimSuffix(filepath.Base(name), ".txtar"), func(t *testing.T) {
			t.Parallel()
			archive, err := txtar.ParseFile(name)
			if err != nil {
				t.Fatal(err)
			}
			var selections, want []string
			for _, line := range strings.Split(strings.TrimSpace(string(archive.Comment)), "\n") {
				if text, ok := strings.CutPrefix(line, "want: "); ok {
					want = append(want, text)
				} else {
					selections = append(selections, line)
				}
			}
			files := map[string]string{}
			for _, f := range archive.Files {
				files[f.Name] = string(f.Data)
			}
			root := t.TempDir()
			write(t, root, files)
			same(t, root, selections, want...)
		})
	}
}

// generated is a project of many local packages, each with several typed handlers.
func generated(packages, handlers int) (map[string]string, []string) {
	files := map[string]string{}
	var imports, routes strings.Builder
	var selections []string
	for p := range packages {
		pkg := fmt.Sprintf("p%02d", p)
		fmt.Fprintf(&imports, "\t\"example.test/app/%s\"\n", pkg)
		var code strings.Builder
		fmt.Fprintf(&code, "package %s\n\nimport (\n\t\"net/http\"\n\t\"time\"\n\n\t\"github.com/gin-gonic/gin\"\n)\n", pkg)
		for h := range handlers {
			fmt.Fprintf(&code, "\ntype T%d struct {\n\tName string `json:\"name\" binding:\"required\"`\n\tTags []string `json:\"tags,omitempty\"`\n\tAt time.Time `json:\"-\"`\n}\n", h)
			fmt.Fprintf(&code, "\nfunc H%d(c *gin.Context) {\n\tvar body T%d\n\tif c.ShouldBindJSON(&body) != nil {\n\t\tc.JSON(http.StatusBadRequest, gin.H{\"error\": \"%s\"})\n\t\treturn\n\t}\n\tc.JSON(http.StatusOK, gin.H{\"id\": c.Param(\"id\"), \"body\": body})\n}\n", h, h, pkg)
			fmt.Fprintf(&routes, "\tr.POST(\"/%s/h%d/:id\", %s.H%d)\n", pkg, h, pkg, h)
			selections = append(selections, fmt.Sprintf("%s-%d POST /%s/h%d/:id", pkg, h, pkg, h))
		}
		files[pkg+"/handlers.go"] = code.String()
	}
	files["main.go"] = "package main\n\nimport (\n\t\"github.com/gin-gonic/gin\"\n\n" + imports.String() + ")\n\nfunc main() {\n\tr := gin.New()\n" + routes.String() + "}\n"
	return files, selections
}

func TestLoadersLargeProject(t *testing.T) {
	files, selections := generated(25, 8)
	root := t.TempDir()
	write(t, root, files)
	same(t, root, selections, `"p24-7"`)
}

const pingMain = `package main

import "github.com/gin-gonic/gin"

func main() {
	r := gin.New()
	r.GET("/ping", func(c *gin.Context) { c.JSON(200, gin.H{"message": "pong"}) })
}
`

func TestLoadersPaths(t *testing.T) {
	broken := strings.Replace(pingMain, "r := gin.New()", "var unused int\n\tr := gin.New()", 1)
	syntax := strings.Replace(pingMain, "r := gin.New()", "r := gin.New(", 1)
	for name, source := range map[string]string{"ok": pingMain, "type error": broken, "syntax error": syntax} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			// From Go 1.28 "go list -export" does not run the compiler: assert only the position.
			want := map[string]string{"ok": `"pong"`, "type error": "declared and not used", "syntax error": "main.go:7:80: "}[name]
			root := filepath.Join(t.TempDir(), "dir with space", "ünïcode — 目录 \"quoted\"")
			write(t, root, map[string]string{"main.go": source, "ünï cødé.go": "package main\n"})
			same(t, root, []string{"ping GET /ping"}, want)

			link := filepath.Join(t.TempDir(), "lïnk to project")
			if err := os.Symlink(root, link); err != nil {
				t.Fatal(err)
			}
			same(t, link, []string{"ping GET /ping"}, want)
		})
	}
}

func TestLoadersSymlinkedFiles(t *testing.T) {
	root, outside := t.TempDir(), t.TempDir()
	write(t, root, map[string]string{"main.go": "package main\n\nimport (\n\t\"example.test/app/handlers\"\n\t\"github.com/gin-gonic/gin\"\n)\n\nfunc main() {\n\tr := gin.New()\n\tr.GET(\"/ping\", handlers.Ping)\n}\n"})
	write(t, outside, map[string]string{"handlers.go": "package handlers\n\nimport \"github.com/gin-gonic/gin\"\n\nfunc Ping(c *gin.Context) { c.JSON(200, 1) }\n"})
	if err := os.Mkdir(filepath.Join(root, "handlers"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(filepath.Join(outside, "handlers.go"), filepath.Join(root, "handlers", "handlers.go")); err != nil {
		t.Fatal(err)
	}
	// A package that escapes the module through a symlink is not followed.
	same(t, root, []string{"ping GET /ping"}, "handler must be a function literal")
}

// Sizes follow the target of the go command: this checks only with 4-byte int.
func TestLoadersTargetArch(t *testing.T) {
	t.Setenv("GOARCH", "386")
	root := t.TempDir()
	write(t, root, map[string]string{"main.go": pingMain, "size.go": "package main\n\nimport \"unsafe\"\n\nvar _ [unsafe.Sizeof(int(0)) - 8]byte\n"})
	same(t, root, []string{"ping GET /ping"}, "package load:")
}

// Build constraints follow the environment of the go command.
func TestLoadersTargetOS(t *testing.T) {
	t.Setenv("GOOS", "windows")
	root := t.TempDir()
	write(t, root, map[string]string{
		"main.go":            strings.Replace(pingMain, `"pong"`, "message", 1),
		"message_windows.go": "package main\n\nconst message = 1\n",
		"message_other.go":   "//go:build !windows\n\npackage main\n\nconst message = \"other\"\n",
	})
	same(t, root, []string{"ping GET /ping"}, `"integer"`)
}

func TestLoadersMissingRoot(t *testing.T) {
	same(t, filepath.Join(t.TempDir(), "missing"), []string{"ping GET /ping"}, "no such file or directory")
}

func TestLoadersConcurrently(t *testing.T) {
	var wg sync.WaitGroup
	roots := make([]string, 8)
	for i := range roots {
		roots[i] = t.TempDir()
		write(t, roots[i], map[string]string{"main.go": strings.Replace(pingMain, "pong", fmt.Sprintf("pong-%d", i), 1)})
	}
	for i, root := range roots {
		wg.Go(func() { same(t, root, []string{"ping GET /ping"}, fmt.Sprintf("pong-%d", i)) })
	}
	wg.Wait()
}
