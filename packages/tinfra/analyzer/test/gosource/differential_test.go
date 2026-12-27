package gosource_test

import (
	"context"
	"fmt"
	"go/types"
	"slices"
	"strings"
	"testing"

	"golang.org/x/tools/go/packages"

	"tinfra.internal/discovery-go/internal/difftest"
	"tinfra.internal/discovery-go/internal/gosource"
)

// describe lists everything the analyzer can read from a loaded package.
func describe(p *packages.Package) string {
	if p == nil {
		return "<nil>"
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s %s %s %s\nfiles %q %q %q %q\n", p.ID, p.PkgPath, p.Name, p.Dir, p.GoFiles, p.CompiledGoFiles, p.OtherFiles, p.IgnoredFiles)
	if m := p.Module; m != nil {
		fmt.Fprintf(&b, "module %s %s %s %v\n", m.Path, m.Dir, m.GoVersion, m.Main)
	}
	fmt.Fprintf(&b, "errors %v %d %v\nimports %d %q %v\n", p.Errors, len(p.TypeErrors), p.IllTyped, len(p.Imports), p.ExportFile, p.TypesSizes)
	if info := p.TypesInfo; info != nil {
		fmt.Fprintf(&b, "syntax %d types %d defs %d uses %d implicits %d selections %d instances %d scopes %d\n",
			len(p.Syntax), len(info.Types), len(info.Defs), len(info.Uses), len(info.Implicits), len(info.Selections), len(info.Instances), len(info.Scopes))
		for _, name := range p.Types.Scope().Names() {
			o := p.Types.Scope().Lookup(name)
			fmt.Fprintf(&b, "%s: %s = %s at %v\n", name, types.TypeString(o.Type(), nil), types.TypeString(o.Type().Underlying(), nil), p.Fset.Position(o.Pos()))
		}
	}
	return b.String()
}

// modules compares Load and ModulePackage of every path between both loaders.
func modules(t *testing.T, root string, paths ...string) {
	t.Helper()
	difftest.Same(t, root, func(ctx context.Context) (string, error) {
		p, err := gosource.Load(ctx, root, "Fiber")
		if err != nil {
			return "", err
		}
		out := describe(p.Package)
		for _, path := range paths {
			out += path + ": " + describe(gosource.ModulePackage(ctx, p.Root, p.Module, path)) + "\n"
		}
		return out, nil
	})
}

func TestLoadersFixtures(t *testing.T) {
	for _, name := range []string{"nomodule", "nonmain", "main"} {
		t.Run(name, func(t *testing.T) { modules(t, fixture(t, name)) })
	}
	t.Run("modules", func(t *testing.T) {
		modules(t, fixture(t, "modules"), "example.test/app/sub", "example.test/app", "fmt", "example.test/nested", "example.test/app/missing", "example.test/app/broken")
	})
}

// Dependencies that fail in every way the go command reports, loaded one by one.
func TestLoadersBrokenDependencies(t *testing.T) {
	root := fixture(t, "graph")
	names := []string{
		"good", "usescycle", "cyclea", "cycleb", "threea", "threeb", "threec", "program", "usesprogram",
		"private/internal/secret", "usesprivate", "syntax", "typeerror", "usesbroken", "ignoresbroken",
		"missingimport", "mismatch", "excluded", "empty", "clause", "newer",
	}
	paths := make([]string, len(names))
	for i, name := range names {
		paths[i] = "example.test/app/" + name
	}
	modules(t, root, paths...)

	// Guard against comparing nothing with nothing.
	p, err := gosource.Load(context.Background(), root, "Fiber")
	if err != nil {
		t.Fatal(err)
	}
	var loaded []string
	for _, name := range names {
		if gosource.ModulePackage(context.Background(), p.Root, p.Module, "example.test/app/"+name) != nil {
			loaded = append(loaded, name)
		}
	}
	for _, name := range []string{"good", "usescycle", "private/internal/secret"} {
		if !slices.Contains(loaded, name) {
			t.Errorf("%s did not load: %v", name, loaded)
		}
	}
}
