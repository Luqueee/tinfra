package gosource

import (
	"context"

	"golang.org/x/tools/go/packages"
)

// Loader has the signature of packages.Load.
type Loader func(*packages.Config, ...string) ([]*packages.Package, error)

type loaderKey struct{}

type hostLoader struct {
	load      Loader
	goVersion string // of the go command behind load; empty: the one on PATH
}

// WithLoader makes Load and ModulePackage called with the returned context use load
// instead of packages.Load. goVersion is that of the go command whose output load reads.
func WithLoader(ctx context.Context, load Loader, goVersion string) context.Context {
	return context.WithValue(ctx, loaderKey{}, hostLoader{load, goVersion})
}

// loader returns the loader of ctx, and whether WithLoader set it.
func loader(ctx context.Context) (hostLoader, bool) {
	if host, ok := ctx.Value(loaderKey{}).(hostLoader); ok {
		return host, true
	}
	return hostLoader{load: packages.Load}, false
}
