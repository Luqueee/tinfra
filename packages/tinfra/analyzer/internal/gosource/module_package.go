package gosource

import (
	"context"
	"path/filepath"
	"strings"

	"golang.org/x/tools/go/packages"
)

// escapes reports whether rel leaves its base directory.
func escapes(rel string, err error) bool {
	return err != nil || rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator))
}

// withinModule reports whether a Go file belongs to the module tree: no escape through
// symlinks and no vendored code.
func withinModule(dir, file string) bool {
	resolvedDir, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return false
	}
	resolved, err := filepath.EvalSymlinks(file)
	if err != nil {
		return false
	}
	if rel, err := filepath.Rel(resolvedDir, resolved); escapes(rel, err) {
		return false
	}
	rel, err := filepath.Rel(dir, file)
	if escapes(rel, err) {
		return false
	}
	for _, part := range strings.Split(rel, string(filepath.Separator)) {
		if part == "vendor" {
			return false
		}
	}
	return true
}

// ModulePackage loads a package of the same module with syntax and types, or returns nil
// when the package is outside the module, vendored, escapes the module root or does not type-check.
func ModulePackage(ctx context.Context, root string, module *packages.Module, path string) *packages.Package {
	if module == nil || !strings.HasPrefix(path, module.Path+"/") {
		return nil
	}
	host, _ := loader(ctx)
	cfg := Config(ctx, root, packages.NeedName|packages.NeedFiles|packages.NeedModule)
	metadata, err := host.load(cfg, path)
	if err != nil || len(metadata) != 1 || len(metadata[0].Errors) != 0 || metadata[0].Module == nil {
		return nil
	}
	candidate := metadata[0]
	if candidate.PkgPath != path || candidate.Module.Path != module.Path || candidate.Module.Dir != module.Dir {
		return nil
	}
	for _, name := range candidate.GoFiles {
		if !withinModule(module.Dir, name) {
			return nil
		}
	}
	cfg.Mode |= packages.NeedCompiledGoFiles | packages.NeedSyntax | packages.NeedTypes | packages.NeedTypesInfo
	loaded, err := host.load(cfg, path)
	if err != nil || len(loaded) != 1 || len(loaded[0].Errors) != 0 || loaded[0].TypesInfo == nil {
		return nil
	}
	return loaded[0]
}
