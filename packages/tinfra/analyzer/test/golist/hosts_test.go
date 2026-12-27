package golist_test

import (
	"context"
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"golang.org/x/tools/go/packages"

	"tinfra.internal/discovery-go/internal/golist"
	"tinfra.internal/discovery-go/internal/gosource"
)

func stream(t *testing.T, entries ...map[string]any) []byte {
	t.Helper()
	var out []byte
	for _, entry := range entries {
		data, err := json.Marshal(entry)
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, data...)
	}
	return out
}

// Output of "go list" on Windows with the module, the module cache and the build cache on
// different drives. Metadata loads open no file, so this runs on any system.
func TestLoaderWindowsPaths(t *testing.T) {
	list := stream(t, map[string]any{
		"ImportPath": "example.test/dep", "Name": "dep", "DepOnly": true,
		"Dir": `D:\Go Mods\dep@v1.0.0`, "GoFiles": []string{"dep.go"},
		"Export": `E:\go-build\ab\ab12-d`,
		"Module": map[string]any{"Path": "example.test/dep", "Dir": `D:\Go Mods\dep@v1.0.0`, "GoMod": `D:\Go Mods\cache\dep.mod`},
	}, map[string]any{
		"ImportPath": "app", "Name": "main", "Dir": `C:\Users\Zoë\my app`, "GoFiles": []string{"main.go"},
		"Imports": []string{"example.test/dep"},
		"Module":  map[string]any{"Path": "app", "Dir": `C:\Users\Zoë\my app`, "GoMod": `C:\Users\Zoë\my app\go.mod`},
		"Error":   map[string]any{"Pos": `.\main.go:3:1`, "Err": "broken"},
	})
	load := golist.NewLoader(list, "amd64", "go1.27.4", true)
	config := &packages.Config{Mode: packages.NeedName | packages.NeedFiles | packages.NeedModule, Dir: "/C:/Users/Zoë/my app"}
	for path, want := range map[string][]string{
		".":                {"/C:/Users/Zoë/my app", "/C:/Users/Zoë/my app/main.go"},
		"example.test/dep": {"/D:/Go Mods/dep@v1.0.0", "/D:/Go Mods/dep@v1.0.0/dep.go"},
	} {
		pkgs, err := load(config, path)
		if err != nil || len(pkgs) != 1 {
			t.Fatal(path, pkgs, err)
		}
		if got := append([]string{pkgs[0].Module.Dir}, pkgs[0].GoFiles...); !slices.Equal(got, want) {
			t.Errorf("%s: %q, want %q", path, got, want)
		}
		// The go command's own positions are reported as it wrote them.
		if path == "." && pkgs[0].Errors[0].Pos != `.\main.go:3:1` {
			t.Error(pkgs[0].Errors)
		}
	}

	unc := stream(t, map[string]any{"ImportPath": "app", "Name": "main", "Dir": `\\server\share\app`})
	if _, err := golist.NewLoader(unc, "amd64", "go1.27.4", true)(config, "."); err == nil || !strings.Contains(err.Error(), `network path \\server\share\app`) {
		t.Fatal(err)
	}
}

// Export data that these libraries cannot read names the toolchain and the supported range.
func TestUnreadableExportData(t *testing.T) {
	dir := t.TempDir()
	for name, data := range map[string]string{
		"main.go": "package main\n\nimport \"dep\"\n\nfunc main() { dep.F() }\n",
		// Indexed export data of a format version from the future.
		"newer":   "i\x63\x00\x00\x00",
		"garbage": "!<arch>\nnot an archive",
	} {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(data), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	for _, export := range []string{"newer", "garbage"} {
		list := stream(t, map[string]any{"ImportPath": "dep", "Name": "dep", "DepOnly": true, "Export": filepath.Join(dir, export)},
			map[string]any{
				"ImportPath": "app", "Name": "main", "Dir": dir, "GoFiles": []string{"main.go"}, "Imports": []string{"dep"},
				"Module": map[string]any{"Path": "app", "Dir": dir, "GoVersion": "1.25"},
			})
		ctx := gosource.WithLoader(context.Background(), golist.NewLoader(list, "amd64", "go1.99.1", false), "go1.99.1")
		_, err := gosource.Load(ctx, dir, "gin")
		if err == nil || !strings.HasPrefix(err.Error(), "gin source analysis cannot read the type information written by the go command go1.99.1; supported: Go 1.25 to 1.28.") {
			t.Errorf("%s: %v", export, err)
		}
	}
}
