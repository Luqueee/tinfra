package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"path/filepath"
	"sort"
	"strings"

	"tinfra.internal/discovery-go/internal/frameworks/fiber"
	"tinfra.internal/discovery-go/internal/frameworks/gin"
	"tinfra.internal/discovery-go/internal/gosource"
)

var frameworks = map[string]gosource.Analyzer{"fiber": fiber.Analyze, "gin": gin.Analyze}

func usage() error {
	names := make([]string, 0, len(frameworks))
	for name := range frameworks {
		names = append(names, name)
	}
	sort.Strings(names)
	return errors.New("usage: tinfra-go-discovery {" + strings.Join(names, "|") + "} absolute-module-root operation-id METHOD path [operation-id METHOD path ...]")
}

func run(ctx context.Context, args []string, output io.Writer) error {
	if len(args) == 0 {
		return usage()
	}
	analyze, ok := frameworks[args[0]]
	if !ok {
		return fmt.Errorf("unknown framework %q", args[0])
	}
	if len(args) < 5 || (len(args)-2)%3 != 0 || !filepath.IsAbs(args[1]) {
		return usage()
	}
	selected := make([]gosource.Selection, 0, (len(args)-2)/3)
	for i := 2; i < len(args); i += 3 {
		switch args[i+1] {
		case "GET", "POST", "PUT", "PATCH", "DELETE":
		default:
			return fmt.Errorf("invalid method %q", args[i+1])
		}
		selected = append(selected, gosource.Selection{ID: args[i], Method: args[i+1], Path: args[i+2]})
	}
	report, err := analyze(ctx, args[1], selected)
	if err != nil {
		return err
	}
	return json.NewEncoder(output).Encode(report)
}
