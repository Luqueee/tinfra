package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func sh(ctx context.Context, machine *nestlet.LocalMachine, command string) (string, error) {
	result, err := machine.Exec(ctx, nestlet.Shell(command), nil)
	if err != nil {
		return "", err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return "", fmt.Errorf("%s: %s", command, result.Stderr)
	}
	return string(result.Stdout), nil
}

func run(ctx context.Context) (err error) {
	base, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, base.Destroy(context.WithoutCancel(ctx))) }()

	if _, err := sh(ctx, base, `mkdir /work && echo "prepared once" > /work/base.txt`); err != nil {
		return err
	}

	// An installed host runs 4 machines at once by default: the base and 3 forks.
	for _, name := range []string{"worker-1", "worker-2", "worker-3"} {
		worker, err := base.Fork(ctx, &nestlet.ForkOptions{Name: name})
		if err != nil {
			return err
		}
		defer func() { err = errors.Join(err, worker.Destroy(context.WithoutCancel(ctx))) }()

		command := fmt.Sprintf(`echo "written by %s" > /work/own.txt && cat /work/base.txt /work/own.txt`, name)
		report, err := sh(ctx, worker, command)
		if err != nil {
			return err
		}
		fmt.Print(report)
	}

	files, err := sh(ctx, base, "ls /work")
	if err != nil {
		return err
	}
	fmt.Print("\nbase: ", files)
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
