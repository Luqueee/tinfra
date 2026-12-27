package gosource

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"go/ast"
	"go/types"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"

	"golang.org/x/tools/go/packages"
)

// Package represents a loaded package and its module root.
type Package struct {
	Root string
	*packages.Package
}

// Diagnostic describes a source error or wraps an analysis error.
type Diagnostic struct {
	File          string
	Line, Column  int
	Code, Message string
	Err           error
}

// Error returns the diagnostic text.
func (d *Diagnostic) Error() string {
	if d.File == "" {
		if d.Err == nil {
			return d.Message
		}
		return d.Err.Error()
	}
	return fmt.Sprintf("%s:%d:%d: %s: %s", d.File, d.Line, d.Column, d.Code, d.Message)
}

// Unwrap returns the underlying error, if any.
func (d *Diagnostic) Unwrap() error { return d.Err }

// Frame tracks the current route for diagnostic recovery.
type Frame struct{ Current string }

// Recover converts analysis diagnostics at the boundary, re-panicking other values.
func (f *Frame) Recover(err *error) {
	if cause := recover(); cause != nil {
		problem, ok := cause.(*Diagnostic)
		if !ok {
			panic(cause)
		}
		if f.Current != "" {
			*err = fmt.Errorf("%s: %w", f.Current, problem)
		} else {
			*err = problem
		}
	}
}

// Fail raises a diagnostic that is converted to an error at the analysis boundary.
func (p *Package) Fail(n ast.Node, code, message string) {
	pos := p.Fset.PositionFor(n.Pos(), false)
	panic(&Diagnostic{File: pos.Filename, Line: pos.Line, Column: pos.Column, Code: code, Message: message})
}

// Loc returns the module-relative location of a node.
func (p *Package) Loc(n ast.Node) Location {
	pos := p.Fset.PositionFor(n.Pos(), false)
	rel, err := filepath.Rel(p.Root, pos.Filename)
	if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
		p.Fail(n, "SOURCE", "source outside module root")
	}
	return Location{filepath.ToSlash(rel), pos.Offset}
}

// Object resolves an identifier to its type-checked object.
func (p *Package) Object(id *ast.Ident) types.Object {
	if obj := p.TypesInfo.Uses[id]; obj != nil {
		return obj
	}
	return p.TypesInfo.Defs[id]
}

func env() []string {
	out := []string{}
	for _, e := range os.Environ() {
		if !strings.HasPrefix(e, "GOPACKAGESDRIVER=") && !strings.HasPrefix(e, "GOFLAGS=") && !strings.HasPrefix(e, "GOTOOLCHAIN=") && !strings.HasPrefix(e, "GOWORK=") && !strings.HasPrefix(e, "CGO_ENABLED=") {
			out = append(out, e)
		}
	}
	return append(out, "GOPACKAGESDRIVER=off", "GOFLAGS=-mod=readonly", "GOTOOLCHAIN=local", "GOWORK=off", "CGO_ENABLED=0")
}

// Config returns a package loading configuration with the analyzer environment.
func Config(ctx context.Context, root string, mode packages.LoadMode) *packages.Config {
	return &packages.Config{Context: ctx, Dir: root, Env: env(), Mode: mode}
}

// supportedGo is the range of toolchains whose export data is tested with the libraries of
// this build.
const supportedGo = "Go 1.25 to 1.28"

// unreadableExportData reports whether e is a failed import because go/packages could not
// read the export data of the imported package.
func unreadableExportData(e packages.Error) bool {
	return e.Kind == packages.TypeError && strings.HasPrefix(e.Msg, "could not import ") && strings.Contains(e.Msg, " (reading ")
}

func toolchainVersion(cfg *packages.Config) string {
	cmd := exec.CommandContext(cfg.Context, "go", "env", "GOVERSION")
	cmd.Dir, cmd.Env = cfg.Dir, cfg.Env
	out, err := cmd.Output()
	if err != nil {
		return "of unknown version"
	}
	return strings.TrimSpace(string(out))
}

// Load loads and checks the module's single main package.
func Load(ctx context.Context, root, framework string) (*Package, error) {
	host, custom := loader(ctx)
	if !custom {
		if _, err := exec.LookPath("go"); err != nil {
			return nil, fmt.Errorf("%s source analysis requires Go 1.25 on PATH: %w", framework, err)
		}
	}
	cfg := Config(ctx, root, packages.NeedName|packages.NeedFiles|packages.NeedCompiledGoFiles|packages.NeedSyntax|packages.NeedTypes|packages.NeedTypesInfo|packages.NeedModule)
	pkgs, err := host.load(cfg, ".")
	if err != nil {
		return nil, err
	}
	if len(pkgs) != 1 {
		return nil, fmt.Errorf("expected one main package")
	}
	p := pkgs[0]
	for _, e := range p.Errors {
		if unreadableExportData(e) {
			version := host.goVersion
			if version == "" {
				version = toolchainVersion(cfg)
			}
			return nil, fmt.Errorf("%s source analysis cannot read the type information written by the go command %s; supported: %s. Use a supported Go toolchain or update tinfra: %v", framework, version, supportedGo, e)
		}
	}
	if len(p.Errors) > 0 {
		return nil, fmt.Errorf("package load: %v", p.Errors[0])
	}
	if p.Name != "main" {
		return nil, fmt.Errorf("module root must be a main package")
	}
	if p.Module == nil {
		return nil, fmt.Errorf("main package must belong to a Go module")
	}
	return &Package{Root: p.Module.Dir, Package: p}, nil
}

// Sources hashes the Go files of the consulted local packages.
func Sources(root string, all []*packages.Package) ([]Source, error) {
	out := []Source{}
	seen := map[string]bool{}
	for _, owner := range all {
		for _, name := range owner.GoFiles {
			if seen[name] {
				continue
			}
			seen[name] = true
			rel, err := filepath.Rel(root, name)
			if err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator)) {
				return nil, fmt.Errorf("source outside module root: %s", name)
			}
			data, err := os.ReadFile(name)
			if err != nil {
				return nil, err
			}
			hash := sha256.Sum256(data)
			out = append(out, Source{filepath.ToSlash(rel), hex.EncodeToString(hash[:])})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Path < out[j].Path })
	return out, nil
}
