package gin_test

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"

	"golang.org/x/tools/txtar"

	"tinfra.internal/discovery-go/internal/difftest"
	"tinfra.internal/discovery-go/internal/frameworks/gin"
	"tinfra.internal/discovery-go/internal/gosource"
)

const goMod = "module example.test/app\n\ngo 1.25\n\nrequire github.com/gin-gonic/gin v0.0.0\n\nreplace github.com/gin-gonic/gin => ./gin\n"

// materialize writes the archive files next to the stand-in Gin module.
func materialize(t *testing.T, archive *txtar.Archive) string {
	t.Helper()
	root := t.TempDir()
	files := map[string][]byte{"go.mod": []byte(goMod)}
	for _, name := range []string{"go.mod", "gin.go"} {
		data, err := os.ReadFile(filepath.Join("testdata", "gin", name))
		if err != nil {
			t.Fatal(err)
		}
		files[filepath.Join("gin", name)] = data
	}
	for _, file := range archive.Files {
		if file.Name != "selections" && file.Name != "want.json" && file.Name != "error" {
			files[file.Name] = file.Data
		}
	}
	for name, data := range files {
		path := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0o600); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func section(archive *txtar.Archive, name string) (string, bool) {
	for _, file := range archive.Files {
		if file.Name == name {
			return strings.TrimSpace(string(file.Data)), true
		}
	}
	return "", false
}

func selections(t *testing.T, archive *txtar.Archive) []gosource.Selection {
	t.Helper()
	text, _ := section(archive, "selections")
	var out []gosource.Selection
	for _, line := range strings.Split(text, "\n") {
		fields := strings.Fields(line)
		if len(fields) != 3 {
			t.Fatalf("selection line %q", line)
		}
		out = append(out, gosource.Selection{ID: fields[0], Method: fields[1], Path: fields[2]})
	}
	return out
}

// dropLocations removes source positions, which are not the subject of the golden files.
func dropLocations(value any) any {
	switch v := value.(type) {
	case map[string]any:
		for key, child := range v {
			if key == "at" || key == "route" {
				delete(v, key)
			} else {
				v[key] = dropLocations(child)
			}
		}
	case []any:
		for i, child := range v {
			v[i] = dropLocations(child)
		}
	}
	return value
}

func normalized(t *testing.T, value any) any {
	t.Helper()
	data, err := json.Marshal(value)
	if err != nil {
		t.Fatal(err)
	}
	var out any
	if err := json.Unmarshal(data, &out); err != nil {
		t.Fatal(err)
	}
	return dropLocations(out)
}

func TestAnalyze(t *testing.T) {
	files, err := filepath.Glob("testdata/*.txtar")
	if err != nil || len(files) == 0 {
		t.Fatalf("no fixtures: %v", err)
	}
	for _, file := range files {
		t.Run(strings.TrimSuffix(filepath.Base(file), ".txtar"), func(t *testing.T) {
			archive, err := txtar.ParseFile(file)
			if err != nil {
				t.Fatal(err)
			}
			report, err := difftest.Analyze(t, gin.Analyze, materialize(t, archive), selections(t, archive))
			if os.Getenv("TINFRA_GO_CONSUMER_BIN") != "" && err != nil && strings.Contains(err.Error(), "go.mod requires go >= ") {
				t.Skip("the fixture needs a newer consumer toolchain: ", err)
			}
			if want, rejected := section(archive, "error"); rejected {
				if err == nil || !strings.Contains(err.Error(), want) {
					t.Fatalf("want error containing %q, got %v", want, err)
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			text, ok := section(archive, "want.json")
			if !ok {
				t.Fatal("fixture has neither error nor want.json")
			}
			var want any
			if err := json.Unmarshal([]byte(text), &want); err != nil {
				t.Fatal(err)
			}
			if got := normalized(t, report.Operations); !reflect.DeepEqual(got, want) {
				pretty, _ := json.MarshalIndent(got, "", "  ")
				t.Fatalf("operations differ; got:\n%s", pretty)
			}
		})
	}
}

func TestReportMetadata(t *testing.T) {
	archive, err := txtar.ParseFile("testdata/albums.txtar")
	if err != nil {
		t.Fatal(err)
	}
	report, err := difftest.Analyze(t, gin.Analyze, materialize(t, archive), selections(t, archive))
	if err != nil {
		t.Fatal(err)
	}
	if report.Version != 3 || len(report.Sources) != 1 || report.Sources[0].Path != "main.go" {
		t.Fatalf("report: version %d, sources %+v", report.Version, report.Sources)
	}
	create := report.Operations[1]
	if create.Route.File != "main.go" || create.Body.At.File != "main.go" || create.Route.Offset >= create.Body.At.Offset {
		t.Fatalf("locations: route %+v body %+v", create.Route, create.Body.At)
	}
}

func TestPackageHandlerMetadata(t *testing.T) {
	archive, err := txtar.ParseFile("testdata/package_handlers.txtar")
	if err != nil {
		t.Fatal(err)
	}
	report, err := difftest.Analyze(t, gin.Analyze, materialize(t, archive), selections(t, archive))
	if err != nil {
		t.Fatal(err)
	}
	found := false
	for _, source := range report.Sources {
		found = found || source.Path == "handlers/albums.go"
	}
	op := report.Operations[0]
	if !found || op.Route.File != "main.go" || op.Params[0].At.File != "main.go" ||
		op.Body.At.File != "handlers/albums.go" || op.Responses[0].At.File != "handlers/albums.go" ||
		op.Query[0].At.File != "handlers/albums.go" || op.Headers[0].At.File != "handlers/albums.go" {
		t.Fatalf("sources %+v operation %+v", report.Sources, op)
	}
}
