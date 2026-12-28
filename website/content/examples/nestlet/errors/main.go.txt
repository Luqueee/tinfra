package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"time"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func show(label string, err error) error {
	var failure *nestlet.Error
	switch {
	case err == nil:
		fmt.Println(label + ": ok")
	case errors.As(err, &failure):
		fmt.Printf("%s: %s\n", label, failure.Kind)
	default:
		return err
	}
	return nil
}

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	_, execErr := machine.Exec(ctx, nestlet.Shell("sleep 5"), &nestlet.ExecOptions{TimeoutMs: 1_000})
	if err := show("exec past its timeout", execErr); err != nil {
		return err
	}
	_, readErr := machine.Files().Read(ctx, "/missing", nil)
	if err := show("read a missing file", readErr); err != nil {
		return err
	}
	_, writeErr := machine.Files().Write(ctx, "/no/such/file", []byte("x"), nil)
	if err := show("write without a parent directory", writeErr); err != nil {
		return err
	}

	long, err := machine.Exec(ctx, nestlet.Shell("echo 0123456789"), &nestlet.ExecOptions{MaxOutputBytes: 4})
	if err != nil {
		return err
	}
	fmt.Println("truncated:", long.StdoutTruncated, string(long.Stdout))

	// Cancellation: ending the context cancels the call on the host.
	short, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	_, err = machine.Exec(short, nestlet.Shell("sleep 60"), nil)
	if short.Err() == nil {
		return fmt.Errorf("expected the context to end the call: %v", err)
	}
	fmt.Println("cancelled exec:", short.Err())

	// The machine is still usable.
	after, err := machine.Exec(ctx, nestlet.Argv("true"), nil)
	if err != nil {
		return err
	}
	if after.ExitCode != nil {
		fmt.Println("after:", *after.ExitCode)
	}
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
