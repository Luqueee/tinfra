package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"io"
	"strings"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func run(ctx context.Context) (err error) {
	client, err := nestlet.Connect(ctx)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, client.Close()) }()

	image, err := client.PullImage(ctx, "hello-world", nil)
	if err != nil {
		return err
	}
	fmt.Println("pulled", strings.Join(image.Tags, ", "))

	// Booting a machine does not run the image's ENTRYPOINT or CMD. Spawn with ImageDefault does.
	machine, err := client.Builder("").Image(nestlet.ImageName("hello-world")).Start(ctx)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	command, err := machine.Spawn(ctx, nil, &nestlet.ProcessOptions{ImageDefault: true})
	if err != nil {
		return err
	}
	defer command.Close()
	output, err := io.ReadAll(command.Stdout())
	if err != nil {
		return err
	}
	for line := range strings.Lines(string(output)) {
		if strings.HasPrefix(line, "Hello") {
			fmt.Print(line)
		}
	}
	exit, err := command.Wait()
	if err != nil {
		return err
	}
	if exit.Code != nil {
		fmt.Println("exit code:", *exit.Code)
	}
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
