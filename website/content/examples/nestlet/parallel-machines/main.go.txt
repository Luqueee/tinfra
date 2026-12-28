package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"strings"
	"sync"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func osName(ctx context.Context, image string) (name string, err error) {
	machine, err := nestlet.Start(ctx, image)
	if err != nil {
		return "", err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	result, err := machine.Exec(ctx, nestlet.Shell(`. /etc/os-release && echo "$ID"`), nil)
	if err != nil {
		return "", err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return "", fmt.Errorf("%s", result.Stderr)
	}
	return strings.TrimSpace(string(result.Stdout)), nil
}

func pull(ctx context.Context, images []string) (err error) {
	client, err := nestlet.Connect(ctx)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, client.Close()) }()

	for _, image := range images {
		if _, err := client.PullImage(ctx, image, nil); err != nil {
			return err
		}
	}
	return nil
}

func run(ctx context.Context) error {
	images := []string{"alpine:3.22", "debian:stable-slim", "ubuntu:24.04"}
	names := make([]string, len(images))
	failures := make([]error, len(images))

	// A host pulls 2 images at a time, so fetch them before starting machines in parallel.
	if err := pull(ctx, images); err != nil {
		return err
	}

	// An installed host runs 4 machines at once by default; limit the goroutines when you have more jobs.
	var wait sync.WaitGroup
	for i, image := range images {
		wait.Go(func() { names[i], failures[i] = osName(ctx, image) })
	}
	wait.Wait()

	for i, image := range images {
		fmt.Printf("%s: %s\n", image, names[i])
	}
	return errors.Join(failures...)
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
