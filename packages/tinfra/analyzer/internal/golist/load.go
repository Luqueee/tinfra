package golist

import (
	"context"
	"fmt"
	"go/ast"
	"go/parser"
	"go/scanner"
	"go/token"
	"go/types"
	"maps"
	"os"
	"runtime"
	"slices"
	"strings"

	"golang.org/x/tools/go/gcexportdata"
	"golang.org/x/tools/go/packages"
)

// node is a package and the state of loading it.
type node struct {
	*packages.Package
	importErrors map[string]error // by import path
	exportError  error
	color        uint8
	initial      bool
	needsrc      bool // load from source
	needtypes    bool // types are requested or depended on
}

const (
	white = iota
	grey
	black
)

// build is one load of sourceMode: go/packages' loader without NeedDeps. It loads one package
// at a time, dependencies first, which is one of the orders go/packages can take.
type build struct {
	ctx     context.Context
	fset    *token.FileSet
	sizes   types.Sizes
	release int
	nodes   map[string]*node
	stack   []*node
	order   []*node // dependencies before dependents
}

func newBuild(ctx context.Context, pkgs map[string]*packages.Package, sizes types.Sizes, release int) *build {
	if ctx == nil {
		ctx = context.Background()
	}
	b := &build{ctx: ctx, fset: token.NewFileSet(), sizes: sizes, release: release, nodes: make(map[string]*node, len(pkgs))}
	for id, p := range pkgs {
		b.nodes[id] = &node{Package: p}
	}
	return b
}

func (b *build) load(roots []string) ([]*packages.Package, error) {
	initial := make([]*node, len(roots))
	for i, id := range roots {
		initial[i] = b.nodes[id]
		initial[i].initial = true
	}
	for id, n := range b.nodes {
		// A package without export data failed to compile: check it from source.
		n.needtypes = n.initial
		n.needsrc = (n.initial || n.ExportFile == "") && id != "unsafe"
	}
	for _, n := range initial {
		b.visit(n)
	}
	for _, n := range b.order {
		b.loadPackage(n)
	}
	if err := b.ctx.Err(); err != nil {
		return nil, err
	}
	for _, n := range b.order {
		n.Imports, n.ExportFile, n.TypesSizes = nil, "", nil
	}
	result := make([]*packages.Package, len(initial))
	for i, n := range initial {
		result[i] = n.Package
	}
	return result, nil
}

// visit materializes the import graph below n and reports whether n needs source.
func (b *build) visit(n *node) bool {
	if n.color != white {
		return n.needsrc
	}
	n.color = grey
	b.stack = append(b.stack, n)
	stubs := n.Imports
	n.Imports = make(map[string]*packages.Package, len(stubs))
	for _, path := range slices.Sorted(maps.Keys(stubs)) {
		id := stubs[path].ID
		imp := b.nodes[id]
		var err error
		if imp == nil {
			err = fmt.Errorf("missing package: %q", id)
		} else if imp.color == grey {
			err = fmt.Errorf("import cycle: %s", b.stack)
		}
		if err != nil {
			if n.importErrors == nil {
				n.importErrors = map[string]error{}
			}
			n.importErrors[path] = err
			continue
		}
		if b.visit(imp) {
			n.needsrc = true
		}
		n.Imports[path] = imp.Package
	}
	if n.needsrc {
		for _, imp := range n.Imports {
			b.nodes[imp.ID].needtypes = true
		}
	}
	b.stack = b.stack[:len(b.stack)-1]
	n.color = black
	b.order = append(b.order, n)
	return n.needsrc
}

func newTypesInfo() *types.Info {
	return &types.Info{
		Types:        map[ast.Expr]types.TypeAndValue{},
		Defs:         map[*ast.Ident]types.Object{},
		Uses:         map[*ast.Ident]types.Object{},
		Implicits:    map[ast.Node]types.Object{},
		Instances:    map[*ast.Ident]types.Instance{},
		Scopes:       map[ast.Node]*types.Scope{},
		Selections:   map[*ast.SelectorExpr]*types.Selection{},
		FileVersions: map[*ast.File]string{},
	}
}

func (b *build) loadPackage(n *node) {
	n.Fset = b.fset
	if n.PkgPath == "unsafe" {
		n.Types, n.Syntax, n.TypesInfo, n.TypesSizes = types.Unsafe, []*ast.File{}, newTypesInfo(), b.sizes
		return
	}
	// Every package gets types before any export data is read, so that reading it never
	// creates a package of its own.
	n.Types = types.NewPackage(n.PkgPath, n.Name)
	if b.ctx.Err() != nil || !n.needtypes && !n.needsrc {
		return
	}
	if !n.needsrc {
		if err := b.readExportData(n); err != nil {
			n.exportError = err
			n.Errors = append(n.Errors, packages.Error{Pos: "-", Msg: err.Error(), Kind: packages.UnknownError})
		}
		return
	}

	// The go command is newer than the libraries of this build: say so next to other errors.
	var built int
	if _, err := fmt.Sscanf(runtime.Version(), "go1.%d", &built); err == nil && built < b.release {
		defer func() {
			if len(n.Errors) > 0 {
				appendError(n, packages.Error{Pos: "-", Msg: fmt.Sprintf("This application uses version go1.%d of the source-processing packages but runs version go1.%d of 'go list'. It may fail to process source files that rely on newer language features. If so, rebuild the application using a newer version of Go.", built, b.release), Kind: packages.UnknownError})
			}
		}()
	}
	if len(n.CompiledGoFiles) == 0 && n.ExportFile != "" {
		appendError(n, packages.Error{Pos: "-", Msg: fmt.Sprintf("sources missing for package %s", n.ID), Kind: packages.ParseError})
		_ = b.readExportData(n) // the error above stands
		return
	}
	b.parse(n)
	if b.ctx.Err() != nil {
		return
	}
	b.check(n)
}

func (b *build) parse(n *node) {
	files := make([]*ast.File, 0, len(n.CompiledGoFiles))
	for _, filename := range n.CompiledGoFiles {
		src, err := os.ReadFile(filename)
		if err == nil {
			var f *ast.File
			f, err = parser.ParseFile(b.fset, filename, src, parser.AllErrors|parser.ParseComments)
			if f != nil {
				files = append(files, f)
			}
		}
		if err != nil {
			appendError(n, err)
		}
	}
	n.Syntax = files
}

type importerFunc func(string) (*types.Package, error)

func (f importerFunc) Import(path string) (*types.Package, error) { return f(path) }

func (b *build) check(n *node) {
	n.TypesInfo, n.TypesSizes = newTypesInfo(), b.sizes
	config := &types.Config{
		Importer: importerFunc(func(path string) (*types.Package, error) {
			if path == "unsafe" {
				return types.Unsafe, nil
			}
			imp := n.Imports[path]
			if imp == nil {
				if err := n.importErrors[path]; err != nil {
					return nil, err
				}
				return nil, fmt.Errorf("no metadata for %s", path)
			}
			if imp.Types != nil && imp.Types.Complete() {
				return imp.Types, nil
			}
			if err := b.nodes[imp.ID].exportError; err != nil {
				return nil, err
			}
			panic(fmt.Sprintf("internal error: expected complete types for package %q", path))
		}),
		IgnoreFuncBodies: !n.initial,
		Error:            func(err error) { appendError(n, err) },
		Sizes:            b.sizes,
	}
	if n.Module != nil && n.Module.GoVersion != "" {
		config.GoVersion = "go" + n.Module.GoVersion
	} else {
		config.GoVersion = fmt.Sprintf("go1.%d", b.release)
	}
	err := types.NewChecker(config, b.fset, n.Types, n.TypesInfo).Files(n.Syntax)
	if err != nil && len(n.Errors) == 0 && len(n.Syntax) > 0 {
		if msg := err.Error(); strings.HasPrefix(msg, "package requires newer Go version") {
			appendError(n, types.Error{Fset: b.fset, Pos: n.Syntax[0].Package, Msg: msg})
		}
	}
	if err != nil && len(n.Errors) == 0 {
		appendError(n, err)
	}
	n.IllTyped = len(n.Errors) > 0
	for _, imp := range n.Imports {
		n.IllTyped = n.IllTyped || imp.IllTyped
	}
}

// appendError converts the errors of the parser and type checker to packages.Error.
func appendError(n *node, err error) {
	switch err := err.(type) {
	case packages.Error:
		n.Errors = append(n.Errors, err)
	case *os.PathError:
		n.Errors = append(n.Errors, packages.Error{Pos: err.Path + ":1", Msg: err.Err.Error(), Kind: packages.ParseError})
	case scanner.ErrorList:
		for _, e := range err {
			n.Errors = append(n.Errors, packages.Error{Pos: e.Pos.String(), Msg: e.Msg, Kind: packages.ParseError})
		}
	case types.Error:
		n.TypeErrors = append(n.TypeErrors, err)
		n.Errors = append(n.Errors, packages.Error{Pos: err.Fset.Position(err.Pos).String(), Msg: err.Msg, Kind: packages.TypeError})
	default:
		n.Errors = append(n.Errors, packages.Error{Pos: "-", Msg: err.Error(), Kind: packages.UnknownError})
	}
}

// readExportData completes the types of n from the compiler's export data.
func (b *build) readExportData(n *node) error {
	if n.Types.Complete() {
		return nil
	}
	n.IllTyped = true
	if n.ExportFile == "" {
		return fmt.Errorf("no export data file")
	}
	f, err := os.Open(n.ExportFile)
	if err != nil {
		return err
	}
	defer f.Close()
	// Up to Go 1.27 "go list -export" names compiler archives, from Go 1.28 plain indexed files.
	//lint:ignore SA1019 only NewReader unpacks the archives; go/packages does the same.
	r, err := gcexportdata.NewReader(f)
	if err != nil {
		return fmt.Errorf("reading %s: %v", n.ExportFile, err)
	}

	// The export data may mention any package of the transitive imports.
	view := map[string]*types.Package{}
	seen := map[*packages.Package]bool{}
	var collect func(map[string]*packages.Package)
	collect = func(imports map[string]*packages.Package) {
		for _, p := range imports {
			if !seen[p] {
				seen[p] = true
				view[p.PkgPath] = p.Types
				collect(p.Imports)
			}
		}
	}
	collect(n.Imports)

	size := len(view) + 1 // the package itself
	tpkg, err := gcexportdata.Read(r, b.fset, view, n.PkgPath)
	if err != nil {
		return fmt.Errorf("reading %s: %v", n.ExportFile, err)
	}
	if _, ok := view["go.shape"]; ok {
		size++ // the pseudo-package of generic code
	}
	if size != len(view) {
		// go/packages panics here: the export data does not belong to this listing.
		return fmt.Errorf("reading %s: unexpected new packages during load of %s", n.ExportFile, n.PkgPath)
	}
	n.Types, n.IllTyped = tpkg, false
	return nil
}
