// Package difftest compares, in tests, packages.Load with the loader over "go list" output
// that the WebAssembly analyzer uses.
//
// TINFRA_GO_CONSUMER_BIN names the directory of the go command the analyzed projects use, to
// test a toolchain other than the one that builds the tests.
package difftest

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"tinfra.internal/discovery-go/internal/golist"
	"tinfra.internal/discovery-go/internal/gosource"
)

func init() {
	if bin := os.Getenv("TINFRA_GO_CONSUMER_BIN"); bin != "" {
		// "go test" exports the GOROOT of the building toolchain.
		if err := errors.Join(os.Unsetenv("GOROOT"), os.Setenv("PATH", bin+string(os.PathListSeparator)+os.Getenv("PATH"))); err != nil {
			panic(err)
		}
	}
}

// Context does what the Node host of the WebAssembly analyzer does: it runs the two Go
// commands in the module root and returns a context that loads from their output. The error
// is the one the host reports without starting the analyzer.
func Context(ctx context.Context, root string) (context.Context, error) {
	// The analyzer resolves symlinks itself; when that fails, its own error is the result.
	if resolved, err := filepath.EvalSymlinks(root); err == nil {
		root = resolved
	} else {
		return gosource.WithLoader(ctx, golist.NewLoader(nil, "", "", false), ""), nil
	}
	env := append(gosource.Config(ctx, root, 0).Env, "PWD="+root)
	goCommand := func(args ...string) (stdout []byte, stderr string, err error) {
		var out, problems bytes.Buffer
		cmd := exec.CommandContext(ctx, "go", args...)
		cmd.Dir, cmd.Env, cmd.Stdout, cmd.Stderr = root, env, &out, &problems
		err = cmd.Run()
		return out.Bytes(), problems.String(), err
	}
	failure := func(err error, stderr string) error { return fmt.Errorf("err: %v: stderr: %s", err, stderr) }

	out, stderr, err := goCommand("env", "-json", "GOARCH", "GOVERSION")
	if err != nil {
		return nil, failure(err, stderr)
	}
	var target struct{ GOARCH, GOVERSION string }
	if err := json.Unmarshal(out, &target); err != nil {
		return nil, err
	}
	list, stderr, err := goCommand("list", "-e",
		"-json=Name,ImportPath,Error,Dir,GoFiles,IgnoredGoFiles,IgnoredOtherFiles,CFiles,CgoFiles,CXXFiles,MFiles,HFiles,FFiles,SFiles,SwigFiles,SwigCXXFiles,SysoFiles,CompiledGoFiles,DepOnly,Imports,ImportMap,Export,DepsErrors,Module",
		"-compiled=true", "-test=false", "-export=true", "-deps=true", "-find=false", "-buildvcs=false", "-pgo=off", "--", ".")
	// As go/packages with export data: the listing counts, whatever the exit status.
	var exit *exec.ExitError
	if err != nil && (!errors.As(err, &exit) || len(list) == 0 || strings.Contains(stderr, "flag provided but not defined") ||
		strings.Contains(stderr, "unexpected directory layout") || strings.Contains(stderr, "go: no such tool")) {
		return nil, failure(err, stderr)
	}
	return gosource.WithLoader(ctx, golist.NewLoader(list, target.GOARCH, target.GOVERSION, false), target.GOVERSION), nil
}

// Same runs call with packages.Load and with the list loader, fails t unless output and error
// text are identical, and returns the native result.
func Same(t testing.TB, root string, call func(context.Context) (string, error)) (string, error) {
	t.Helper()
	want, wantErr := call(context.Background())
	// go1.28rc1 overflows its stack in "go list -export" on an import cycle.
	if wantErr != nil && strings.Contains(wantErr.Error(), "fatal error: stack overflow") {
		t.Skipf("the go command crashes on this project: %.200s", wantErr)
	}
	var got string
	ctx, err := Context(context.Background(), root)
	if err == nil {
		got, err = call(ctx)
	}
	if got != want {
		t.Errorf("list loader output differs:\n got: %s\nwant: %s", got, want)
	}
	if text(err) != text(wantErr) {
		t.Errorf("list loader error differs:\n got: %s\nwant: %s", text(err), text(wantErr))
	}
	return want, wantErr
}

func text(err error) string {
	if err == nil {
		return "<nil>"
	}
	return err.Error()
}

// Analyze is analyze compared between both loaders.
func Analyze(t testing.TB, analyze gosource.Analyzer, root string, selected []gosource.Selection) (gosource.Report, error) {
	t.Helper()
	var reports []gosource.Report
	_, err := Same(t, root, func(ctx context.Context) (string, error) {
		report, err := analyze(ctx, root, selected)
		reports = append(reports, report)
		if err != nil {
			return "", err
		}
		data, err := json.Marshal(report)
		return string(data), err
	})
	return reports[0], err
}
