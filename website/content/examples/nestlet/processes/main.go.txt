package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"io"
	"os"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	// Exec waits for the command and returns its output. A nonzero exit is a result, not an error.
	failed, err := machine.Exec(ctx, nestlet.Argv("ls", "/missing"), nil)
	if err != nil {
		return err
	}
	if failed.ExitCode != nil {
		fmt.Println("exit code:", *failed.ExitCode)
	}
	fmt.Print(string(failed.Stderr))

	// Spawn streams output while the process runs.
	counter, err := machine.Spawn(ctx, []string{"sh", "-c", `for i in 1 2 3; do echo "line $i"; sleep 0.2; done`}, nil)
	if err != nil {
		return err
	}
	defer counter.Close()
	if _, err := io.Copy(os.Stdout, counter.Stdout()); err != nil {
		return err
	}
	exit, err := counter.Wait()
	if err != nil {
		return err
	}
	if exit.Code != nil {
		fmt.Println("counter:", *exit.Code)
	}

	// Standard input.
	upper, err := machine.Spawn(ctx, []string{"tr", "a-z", "A-Z"}, &nestlet.ProcessOptions{Stdin: true})
	if err != nil {
		return err
	}
	defer upper.Close()
	if _, err := io.WriteString(upper.Stdin(), "typed on the host\n"); err != nil {
		return err
	}
	if err := upper.Stdin().Close(); err != nil {
		return err
	}
	if _, err := io.Copy(os.Stdout, upper.Stdout()); err != nil {
		return err
	}

	// A pseudo-terminal, with its size.
	terminal, err := machine.Spawn(ctx, []string{"stty", "size"},
		&nestlet.ProcessOptions{Terminal: &nestlet.TerminalSize{Rows: 30, Cols: 100}})
	if err != nil {
		return err
	}
	defer terminal.Close()
	_, err = io.Copy(os.Stdout, terminal.Stdout())
	return err
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
