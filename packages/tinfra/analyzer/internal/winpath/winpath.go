// Package winpath maps native Windows paths to the virtual "/C:/dir/file" form that the
// js/wasm analyzer works on, whose path/filepath has Unix semantics, and back in messages.
// The Node host maps the virtual form to native paths in its file system calls.
package winpath

import (
	"fmt"
	"regexp"
	"strings"
)

// Virtual returns native in the virtual form. Relative paths only get forward slashes.
// Network (UNC) paths have no virtual form: path cleaning would turn them into another path.
func Virtual(native string) (string, error) {
	path := strings.ReplaceAll(native, `\`, "/")
	path = strings.TrimPrefix(path, "//?/") // the long path prefix of "\\?\C:\dir"
	if strings.HasPrefix(path, "//") || strings.HasPrefix(path, "UNC/") {
		return "", fmt.Errorf("network path %s is not supported by Go discovery: map the share to a drive letter", native)
	}
	if len(path) > 1 && path[1] == ':' && isLetter(path[0]) && (len(path) == 2 || path[2] == '/') {
		return "/" + path, nil
	}
	return path, nil
}

func isLetter(c byte) bool { return 'a' <= c|0x20 && c|0x20 <= 'z' }

// A virtual path starts a message or follows a separator; it ends before ':', a quote or a new line.
var virtual = regexp.MustCompile(`(^|[\s("'\[=])/([A-Za-z]:/[^:\n"]*)`)

// Text returns message with its virtual paths spelled natively.
func Text(message string) string {
	return virtual.ReplaceAllStringFunc(message, func(match string) string {
		parts := virtual.FindStringSubmatch(match)
		return parts[1] + strings.ReplaceAll(parts[2], "/", `\`)
	})
}
