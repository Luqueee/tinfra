package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	// Destroy even when ctx is already cancelled.
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	result, err := machine.Exec(ctx, nestlet.Shell(`echo "hello from $(uname -s) $(uname -m)"`),
		&nestlet.ExecOptions{TimeoutMs: 30_000})
	if err != nil {
		return err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return fmt.Errorf("command failed: %s", result.Stderr)
	}
	fmt.Print(string(result.Stdout))
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
