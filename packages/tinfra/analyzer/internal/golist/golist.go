// Package golist rebuilds the result of packages.Load from the output of "go list", for hosts
// that cannot run commands. It follows golist.go and packages.go of
// golang.org/x/tools/go/packages v0.54.0 for the two load modes of package gosource; compare
// both again, and run the differential tests, when that module is updated.
//
// The output must come from the command go/packages runs for a full load of pattern ".":
//
//	go list -e -json=<fields> -compiled=true -test=false -export=true -deps=true \
//	    -find=false -buildvcs=false -pgo=off -- .
//
// It describes every dependency, so a load of one of their import paths is answered from it too.
package golist

import (
	"bytes"
	"encoding/json"
	"fmt"
	"go/types"
	"os"
	"path/filepath"
	"reflect"
	"slices"
	"strings"
	"sync"

	"golang.org/x/tools/go/packages"

	"tinfra.internal/discovery-go/internal/gosource"
	"tinfra.internal/discovery-go/internal/winpath"
)

const (
	metadataMode = packages.NeedName | packages.NeedFiles | packages.NeedModule
	sourceMode   = metadataMode | packages.NeedCompiledGoFiles | packages.NeedSyntax | packages.NeedTypes | packages.NeedTypesInfo
)

// listed is one package object printed by "go list -json". DepsErrors is left out on purpose:
// go/packages does not request it in these modes, so it must not affect duplicate detection.
type listed struct {
	ImportPath        string
	Dir               string
	Name              string
	Export            string
	GoFiles           []string
	CompiledGoFiles   []string
	IgnoredGoFiles    []string
	IgnoredOtherFiles []string
	CFiles            []string
	CgoFiles          []string
	CXXFiles          []string
	MFiles            []string
	HFiles            []string
	FFiles            []string
	SFiles            []string
	SwigFiles         []string
	SwigCXXFiles      []string
	SysoFiles         []string
	Imports           []string
	ImportMap         map[string]string
	Module            *packages.Module
	DepOnly           bool
	Error             *listError
}

type listError struct {
	ImportStack []string
	Pos         string
	Err         string
}

// NewLoader returns a loader over list, the output of "go list", for the target goarch and the
// goVersion (such as "go1.27.4") of the go command that produced it. Like packages.Load, every
// call returns its own file set, packages and types. The loader reads the source and export
// data files that list names. With windows, list names native Windows paths, and the loader
// names and reads them in the virtual form of package winpath.
func NewLoader(list []byte, goarch, goVersion string, windows bool) gosource.Loader {
	decoded := sync.OnceValues(func() ([]*listed, error) { return decode(list, windows) })
	return func(cfg *packages.Config, patterns ...string) ([]*packages.Package, error) {
		if cfg.Mode != metadataMode && cfg.Mode != sourceMode || len(patterns) != 1 {
			return nil, fmt.Errorf("golist: unsupported load of %q in mode %v", patterns, cfg.Mode)
		}
		if cfg.Context != nil && cfg.Context.Err() != nil {
			return nil, cfg.Context.Err()
		}
		entries, err := decoded()
		if err != nil {
			return nil, err
		}
		release, err := minorVersion(goVersion)
		if err != nil {
			return nil, err
		}
		pkgs, roots, err := convert(entries, cfg.Dir, release, windows)
		if err != nil {
			return nil, err
		}
		if pattern := patterns[0]; pattern != "." {
			roots = []string{rootFor(pkgs, pattern)}
		}
		if cfg.Mode == metadataMode {
			return metadata(pkgs, roots), nil
		}
		sizes := types.SizesFor("gc", goarch)
		if sizes == nil {
			return nil, fmt.Errorf("can't determine type sizes for compiler %q on GOARCH %q", "gc", goarch)
		}
		return newBuild(cfg.Context, pkgs, sizes, release).load(roots)
	}
}

func decode(list []byte, windows bool) ([]*listed, error) {
	var entries []*listed
	for dec := json.NewDecoder(bytes.NewReader(list)); dec.More(); {
		p := new(listed)
		if err := dec.Decode(p); err != nil {
			return nil, fmt.Errorf("JSON decoding failed: %v", err)
		}
		if windows {
			if err := p.virtualize(); err != nil {
				return nil, err
			}
		}
		entries = append(entries, p)
	}
	return entries, nil
}

// virtualize rewrites the paths the loader opens. Error positions and messages stay as the go
// command wrote them, since they are reported verbatim.
func (p *listed) virtualize() error {
	paths := []*string{&p.Dir, &p.Export}
	for _, files := range [][]string{
		p.GoFiles, p.CompiledGoFiles, p.IgnoredGoFiles, p.IgnoredOtherFiles, p.CFiles,
		p.CgoFiles, p.CXXFiles, p.MFiles, p.HFiles, p.FFiles, p.SFiles, p.SwigFiles, p.SwigCXXFiles, p.SysoFiles,
	} {
		for i := range files {
			paths = append(paths, &files[i])
		}
	}
	for m := p.Module; m != nil; m = m.Replace {
		paths = append(paths, &m.Dir, &m.GoMod)
	}
	for _, path := range paths {
		virtual, err := winpath.Virtual(*path)
		if err != nil {
			return err
		}
		*path = virtual
	}
	return nil
}

// minorVersion returns the X of the Go 1.X in goVersion.
func minorVersion(goVersion string) (int, error) {
	var minor int
	if _, err := fmt.Sscanf(goVersion[max(strings.Index(goVersion, "go1."), 0):], "go1.%d", &minor); err != nil {
		return 0, fmt.Errorf("golist: invalid Go version %q", goVersion)
	}
	return minor, nil
}

// convert is golistState.createDriverResponse: it returns the packages by ID and the IDs of
// those the pattern matched. go/packages also rewrites an absolute ImportPath of an erroneous
// package; no error that reaches the analyzer's user depends on that ID.
func convert(entries []*listed, dir string, release int, windows bool) (map[string]*packages.Package, []string, error) {
	var roots []string
	seen := map[string]*listed{}
	pkgs := map[string]*packages.Package{}
	additional := map[string][]packages.Error{}
	for _, p := range entries {
		if p.ImportPath == "" {
			if p.Error != nil {
				return nil, nil, packages.Error{Pos: p.Error.Pos, Msg: p.Error.Err}
			}
			return nil, nil, fmt.Errorf("package missing import path: %+v", p)
		}
		if old, found := seen[p.ImportPath]; found {
			// go list may report a second, erroneous variant of an invalidly imported package.
			if old.Error == nil && p.Error == nil {
				if !reflect.DeepEqual(p, old) {
					return nil, nil, fmt.Errorf("internal error: go list gives conflicting information for package %v", p.ImportPath)
				}
				continue
			}
			if old.Error != nil {
				if err := importerError(old, additional); err != nil {
					return nil, nil, err
				}
			}
			if old.Error == nil {
				continue
			}
		}
		seen[p.ImportPath] = p
		pkg := convertPackage(p, dir, release, windows)
		if !p.DepOnly && !slices.Contains(roots, pkg.ID) {
			roots = append(roots, pkg.ID)
		}
		pkgs[pkg.ID] = pkg
	}
	for id, errs := range additional {
		if p, ok := pkgs[id]; ok {
			p.Errors = append(p.Errors, errs...)
		}
	}
	return pkgs, roots, nil
}

// importerError moves an import error of a replaced variant to the importing package.
func importerError(old *listed, additional map[string][]packages.Error) error {
	var kind string
	if strings.Contains(old.Error.Err, "not an importable package") {
		kind = "not an importable package"
	} else if strings.Contains(old.Error.Err, "use of internal package") && strings.Contains(old.Error.Err, "not allowed") {
		kind = "use of internal package not allowed"
	}
	if kind == "" {
		return nil
	}
	stack := old.Error.ImportStack
	if len(stack) < 1 {
		return fmt.Errorf(`internal error: go list gave a %q error with empty import stack`, kind)
	}
	importer := stack[len(stack)-1]
	if importer == old.ImportPath {
		if len(stack) < 2 {
			return fmt.Errorf(`internal error: go list gave a %q error with an import stack without importing package`, kind)
		}
		importer = stack[len(stack)-2]
	}
	additional[importer] = append(additional[importer], packages.Error{Pos: old.Error.Pos, Msg: old.Error.Err, Kind: packages.ListError})
	return nil
}

func convertPackage(p *listed, dir string, release int, windows bool) *packages.Package {
	pkg := &packages.Package{
		Name:            p.Name,
		ID:              p.ImportPath,
		Dir:             p.Dir,
		GoFiles:         absJoin(p.Dir, p.GoFiles, p.CgoFiles),
		CompiledGoFiles: absJoin(p.Dir, p.CompiledGoFiles),
		OtherFiles:      absJoin(p.Dir, p.CFiles, p.CXXFiles, p.MFiles, p.HFiles, p.FFiles, p.SFiles, p.SwigFiles, p.SwigCXXFiles, p.SysoFiles),
		IgnoredFiles:    absJoin(p.Dir, p.IgnoredGoFiles, p.IgnoredOtherFiles),
		ExportFile:      p.Export,
		Module:          p.Module,
	}
	if p.Export != "" && !filepath.IsAbs(p.Export) {
		pkg.ExportFile = filepath.Join(p.Dir, p.Export)
	}
	// go list may put non-Go files in CompiledGoFiles; files without extension come from the cache.
	pkg.CompiledGoFiles = slices.DeleteFunc(pkg.CompiledGoFiles, func(f string) bool {
		ext := filepath.Ext(f)
		return ext != ".go" && ext != ""
	})
	pkg.PkgPath, _, _ = strings.Cut(pkg.ID, " ")
	if pkg.PkgPath == "unsafe" {
		pkg.CompiledGoFiles = nil
	} else if len(pkg.CompiledGoFiles) == 0 {
		pkg.CompiledGoFiles = pkg.GoFiles
	}

	// Imports holds ID stubs until the graph is built.
	ids := map[string]bool{}
	for _, id := range p.Imports {
		ids[id] = true
	}
	pkg.Imports = map[string]*packages.Package{}
	for path, id := range p.ImportMap {
		pkg.Imports[path] = &packages.Package{ID: id}
		delete(ids, id)
	}
	for id := range ids {
		if id != "C" {
			pkg.Imports[id] = &packages.Package{ID: id}
		}
	}

	if p.Error == nil {
		return pkg
	}
	// Unrecoverable syntax errors leave the file lists empty: take the file from the error.
	if stack := p.Error.ImportStack; len(p.GoFiles) == 0 && len(p.CompiledGoFiles) == 0 &&
		release >= 15 && (len(stack) == 0 || stack[len(stack)-1] == p.ImportPath) {
		if !addFileFromPosition(pkg, dir, p.Error.Pos, windows) {
			addFileFromPosition(pkg, dir, p.Error.Err, windows)
		}
	}
	msg := strings.TrimSpace(p.Error.Err)
	if (msg == "import cycle not allowed" || msg == "import cycle not allowed in test") && len(p.Error.ImportStack) != 0 {
		stack := make([]string, len(p.Error.ImportStack))
		for i, s := range p.Error.ImportStack {
			stack[i] = strings.TrimSuffix(s, " (test)")
		}
		msg += fmt.Sprintf(": import stack: %v", stack)
	}
	pkg.Errors = append(pkg.Errors, packages.Error{Pos: p.Error.Pos, Msg: msg, Kind: packages.ListError})
	return pkg
}

func addFileFromPosition(pkg *packages.Package, dir, position string, windows bool) bool {
	// An absolute Windows position is cut at its drive and not found, as in go/packages.
	filename, _, _ := strings.Cut(position, ":")
	filename = strings.TrimSpace(filename)
	if windows {
		filename = strings.ReplaceAll(filename, `\`, "/")
	}
	if filename == "" {
		return false
	}
	if !filepath.IsAbs(filename) {
		filename = filepath.Join(dir, filename)
	}
	if info, _ := os.Stat(filename); info == nil {
		return false
	}
	pkg.CompiledGoFiles = append(pkg.CompiledGoFiles, filename)
	pkg.GoFiles = append(pkg.GoFiles, filename)
	return true
}

func absJoin(dir string, lists ...[]string) []string {
	var out []string
	for _, files := range lists {
		for _, file := range files {
			if !filepath.IsAbs(file) {
				file = filepath.Join(dir, file)
			}
			out = append(out, file)
		}
	}
	return out
}

// rootFor returns the ID to load for an import path, adding what "go list" on that path alone
// would report differently from the listing of the main package.
func rootFor(pkgs map[string]*packages.Package, path string) string {
	p := pkgs[path]
	if p == nil {
		pkgs[path] = &packages.Package{ID: path, PkgPath: path, Errors: []packages.Error{{
			Msg: "package is not a dependency of the main package", Kind: packages.ListError,
		}}}
		return path
	}
	// go list reports an import cycle on the package it starts from, if that is part of it.
	visited := map[string]bool{}
	var cyclic func(*packages.Package) bool
	cyclic = func(from *packages.Package) bool {
		for _, stub := range from.Imports {
			if stub.ID == path {
				return true
			}
			if next := pkgs[stub.ID]; next != nil && !visited[stub.ID] {
				visited[stub.ID] = true
				if cyclic(next) {
					return true
				}
			}
		}
		return false
	}
	if len(p.Errors) == 0 && cyclic(p) {
		p.Errors = []packages.Error{{Msg: "import cycle not allowed", Kind: packages.ListError}}
	}
	return path
}

// metadata returns the roots with only the fields of metadataMode.
func metadata(pkgs map[string]*packages.Package, roots []string) []*packages.Package {
	result := make([]*packages.Package, len(roots))
	for i, id := range roots {
		p := pkgs[id]
		p.Imports, p.CompiledGoFiles, p.ExportFile = nil, nil, ""
		result[i] = p
	}
	return result
}
