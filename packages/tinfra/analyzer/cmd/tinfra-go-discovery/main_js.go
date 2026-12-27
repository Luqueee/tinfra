//go:build js && wasm

// Under js/wasm the analyzer runs no command: the host sets globalThis.tinfraRequest to
// { args, list, goarch, goVersion, windows } and reads globalThis.tinfraResponse, which holds
// either stdout, the bytes the native analyzer writes, or error, its message on stderr.
// With windows, args[1] and the paths in list are native Windows paths (see package winpath).
package main

import (
	"context"
	"errors"
	"fmt"
	"runtime/debug"
	"strings"
	"syscall"
	"syscall/js"

	"tinfra.internal/discovery-go/internal/golist"
	"tinfra.internal/discovery-go/internal/gosource"
	"tinfra.internal/discovery-go/internal/winpath"
)

func main() {
	js.Global().Set("tinfraResponse", respond(js.Global().Get("tinfraRequest")))
}

func respond(request js.Value) (response map[string]any) {
	// Without this a panic ends the program with no response, only the runtime's printing.
	defer func() {
		if cause := recover(); cause != nil {
			response = map[string]any{"error": fmt.Sprintf("tinfra Go analyzer crashed: %v\n%s", cause, debug.Stack())}
		}
	}()
	argv := request.Get("args")
	args := make([]string, argv.Length())
	for i := range args {
		args[i] = argv.Index(i).String()
	}
	windows := request.Get("windows").Truthy()
	if windows && len(args) > 1 {
		root, err := winpath.Virtual(args[1])
		if err != nil {
			return map[string]any{"error": err.Error()}
		}
		args[1] = root
	}
	goVersion := request.Get("goVersion").String()
	load := golist.NewLoader([]byte(request.Get("list").String()), request.Get("goarch").String(), goVersion, windows)
	var stdout strings.Builder
	if err := run(gosource.WithLoader(context.Background(), load, goVersion), args, &stdout); err != nil {
		text := message(err)
		if windows {
			text = winpath.Text(text)
		}
		return map[string]any{"error": text}
	}
	return map[string]any{"stdout": stdout.String()}
}

// message is err.Error() with system errors spelled as natively: js capitalizes them.
func message(err error) string {
	text := err.Error()
	var errno syscall.Errno
	if errors.As(err, &errno) {
		if s := errno.Error(); s != "" {
			text = strings.Replace(text, s, strings.ToLower(s[:1])+s[1:], 1)
		}
	}
	return text
}
