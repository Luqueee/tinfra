package golist_test

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"golang.org/x/tools/go/packages"

	"tinfra.internal/discovery-go/internal/golist"
)

const mode = packages.NeedName | packages.NeedFiles | packages.NeedCompiledGoFiles | packages.NeedSyntax | packages.NeedTypes | packages.NeedTypesInfo | packages.NeedModule

// list writes a main package and returns the "go list" output describing it.
func list(t *testing.T, source string) []byte {
	t.Helper()
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "main.go"), []byte(source), 0o600); err != nil {
		t.Fatal(err)
	}
	out, err := json.Marshal(map[string]any{
		"ImportPath": "example", "Name": "main", "Dir": dir,
		"GoFiles": []string{"main.go"}, "CompiledGoFiles": []string{"main.go"},
		"Module": map[string]any{"Path": "example", "Dir": dir, "GoVersion": "1.25"},
	})
	if err != nil {
		t.Fatal(err)
	}
	return out
}

// Behaviour that a differential test cannot reach with the installed toolchain.
func TestLoader(t *testing.T) {
	source := "package main\n\nimport \"unsafe\"\n\nvar _ [unsafe.Sizeof(int(0)) - 8]byte\n\nfunc main() {}\n"
	data := list(t, "package main\n\nfunc main() {}\n")
	sized := []byte(strings.Replace(string(list(t, source)), `"GoFiles"`, `"Imports":["unsafe"],"GoFiles"`, 1) + `{"ImportPath":"unsafe","Name":"unsafe","DepOnly":true}`)
	load := func(t *testing.T, ctx context.Context, list []byte, goarch, goVersion string) *packages.Package {
		t.Helper()
		pkgs, err := golist.NewLoader(list, goarch, goVersion, false)(&packages.Config{Context: ctx, Mode: mode}, ".")
		if err != nil || len(pkgs) != 1 {
			t.Fatal(pkgs, err)
		}
		return pkgs[0]
	}

	t.Run("sizes follow goarch", func(t *testing.T) {
		if p := load(t, context.Background(), sized, "amd64", "go1.27.4"); len(p.Errors) != 0 {
			t.Fatal(p.Errors)
		}
		if p := load(t, context.Background(), sized, "386", "go1.27.4"); len(p.Errors) == 0 {
			t.Fatal("int has 4 bytes on 386")
		}
	})
	t.Run("newer go command", func(t *testing.T) {
		p := load(t, context.Background(), sized, "386", "go1.999.0")
		if len(p.Errors) < 2 || !strings.Contains(p.Errors[len(p.Errors)-1].Msg, "runs version go1.999 of 'go list'") {
			t.Fatal(p.Errors)
		}
		if p := load(t, context.Background(), data, "amd64", "devel go1.999-abc"); len(p.Errors) != 0 {
			t.Fatal("warning without another error", p.Errors)
		}
	})
	t.Run("each load is its own universe", func(t *testing.T) {
		loader := golist.NewLoader(data, "amd64", "go1.27.4", false)
		config := &packages.Config{Mode: mode}
		first, err := loader(config, ".")
		if err != nil {
			t.Fatal(err)
		}
		second, err := loader(config, ".")
		if err != nil {
			t.Fatal(err)
		}
		if first[0] == second[0] || first[0].Fset == second[0].Fset || first[0].Types == second[0].Types {
			t.Fatal("loads share state")
		}
	})
	t.Run("failures", func(t *testing.T) {
		cancelled, cancel := context.WithCancel(context.Background())
		cancel()
		for _, tc := range []struct {
			name, goarch, goVersion, list, want string
			ctx                                 context.Context
			mode                                packages.LoadMode
		}{
			{"cancelled", "amd64", "go1.27", "", context.Canceled.Error(), cancelled, mode},
			{"mode", "amd64", "go1.27", "", "unsupported load", context.Background(), mode | packages.NeedDeps},
			{"output", "amd64", "go1.27", "{", "JSON decoding failed", context.Background(), mode},
			{"version", "amd64", "", "", "invalid Go version", context.Background(), mode},
			{"arch", "none", "go1.27", "", "can't determine type sizes", context.Background(), mode},
		} {
			_, err := golist.NewLoader([]byte(tc.list), tc.goarch, tc.goVersion, false)(&packages.Config{Context: tc.ctx, Mode: tc.mode}, ".")
			if err == nil || !strings.Contains(err.Error(), tc.want) {
				t.Errorf("%s: %v", tc.name, err)
			}
			if tc.name == "cancelled" && !errors.Is(err, context.Canceled) {
				t.Errorf("%s: not wrapped: %v", tc.name, err)
			}
		}
	})
}
