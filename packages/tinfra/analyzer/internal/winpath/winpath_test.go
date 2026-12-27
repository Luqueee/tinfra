package winpath_test

import (
	"path"
	"testing"

	"tinfra.internal/discovery-go/internal/winpath"
)

func TestVirtual(t *testing.T) {
	for native, want := range map[string]string{
		`C:\Users\Zoë Smith\proj 目录`: "/C:/Users/Zoë Smith/proj 目录",
		`d:\go\pkg\mod\x@v1\x.go`:    "/d:/go/pkg/mod/x@v1/x.go",
		`C:/mixed\slashes`:           "/C:/mixed/slashes",
		`C:\`:                        "/C:/",
		`C:`:                         "/C:",
		`\\?\C:\long`:                "/C:/long",
		`..\lib\l.go`:                "../lib/l.go",
		`main.go`:                    "main.go",
		"":                           "",
	} {
		if got, err := winpath.Virtual(native); err != nil || got != want {
			t.Errorf("Virtual(%q) = %q, %v; want %q", native, got, err, want)
		}
	}
	for _, unc := range []string{`\\server\share\proj`, `\\?\UNC\server\share`, `//wsl$/Ubuntu/proj`} {
		if got, err := winpath.Virtual(unc); err == nil {
			t.Errorf("Virtual(%q) = %q, want an error", unc, got)
		}
	}
	// Unix path functions keep the drive when they join and clean virtual paths.
	if got := path.Join("/C:/a/b", "../c.go"); got != "/C:/a/c.go" {
		t.Error(got)
	}
}

func TestText(t *testing.T) {
	for message, want := range map[string]string{
		"/C:/a b/main.go:3:1: declared and not used: x": `C:\a b\main.go:3:1: declared and not used: x`,
		"open /D:/go/x.go: no such file or directory":   `open D:\go\x.go: no such file or directory`,
		"could not import x (reading /C:/c/x-d: bad)":   `could not import x (reading C:\c\x-d: bad)`,
		"source outside module root: /D:/mod/x.go":      `source outside module root: D:\mod\x.go`,
		"/C:/p/a.go:1: x\n\t/C:/p/b.go:2: y":            "C:\\p\\a.go:1: x\n\tC:\\p\\b.go:2: y",
		"package example.test/b: see https://go.dev/x":  "package example.test/b: see https://go.dev/x",
		`already native C:\p\a.go:1:2: z`:               `already native C:\p\a.go:1:2: z`,
	} {
		if got := winpath.Text(message); got != want {
			t.Errorf("Text(%q) = %q; want %q", message, got, want)
		}
	}
}
