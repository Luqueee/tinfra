package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	// Write bytes from memory and read them back. Paths are absolute.
	if _, err := machine.Files().Write(ctx, "/root/note.txt", []byte("written from memory\n"), nil); err != nil {
		return err
	}
	note, err := machine.Files().Read(ctx, "/root/note.txt", nil)
	if err != nil {
		return err
	}
	fmt.Print(string(note))

	// Upload a file from the host and make it executable.
	directory, err := os.MkdirTemp("", "nestlet-files-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)
	script := filepath.Join(directory, "hello.sh")
	if err := os.WriteFile(script, []byte("#!/bin/sh\necho \"uploaded script ran\"\n"), 0o600); err != nil {
		return err
	}
	if _, err := machine.Files().Upload(ctx, script, "/usr/local/bin/hello", &nestlet.FileWriteOptions{Mode: 0o755}); err != nil {
		return err
	}
	ran, err := machine.Exec(ctx, nestlet.Argv("hello"), nil)
	if err != nil {
		return err
	}
	fmt.Print(string(ran.Stdout))

	// There is no download-to-disk call: read the bytes and write them yourself.
	if _, err := machine.Exec(ctx, nestlet.Shell("tar -C /root -czf /tmp/result.tar.gz note.txt"), nil); err != nil {
		return err
	}
	archive, err := machine.Files().Read(ctx, "/tmp/result.tar.gz", nil)
	if err != nil {
		return err
	}
	fmt.Println("archive starts with gzip magic:", len(archive) > 1 && archive[0] == 0x1f && archive[1] == 0x8b)
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
