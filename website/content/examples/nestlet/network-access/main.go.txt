package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

const url = "https://github.com"

func probe(ctx context.Context, configure ...func(*nestlet.MachineBuilder)) (err error) {
	machine, err := nestlet.Start(ctx, "alpine", configure...)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	command := fmt.Sprintf(`wget -q -T 10 -O /dev/null %[1]s && echo "reached %[1]s" || echo "no network"`, url)
	result, err := machine.Exec(ctx, nestlet.Shell(command), nil)
	if err != nil {
		return err
	}
	fmt.Print(string(result.Stdout))
	return nil
}

func run(ctx context.Context) error {
	// A machine has no network unless you ask for one.
	if err := probe(ctx); err != nil {
		return err
	}
	return probe(ctx, func(b *nestlet.MachineBuilder) { b.Network(nestlet.NAT()) })
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
