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

func step(ctx context.Context, machine *nestlet.LocalMachine, label, command string) error {
	result, err := machine.Exec(ctx, nestlet.Shell("cd /work && "+command),
		&nestlet.ExecOptions{TimeoutMs: 300_000, MaxOutputBytes: 256 * 1024})
	if err != nil {
		return err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return fmt.Errorf("%s failed\n%s%s", label, result.Stdout, result.Stderr)
	}
	fmt.Println(label + ": ok")
	return nil
}

// Run from the directory that holds this file and sample/.
func run(ctx context.Context) (err error) {
	// NAT lets npm download packages. It also lets the guest reach your local network.
	machine, err := nestlet.Start(ctx, "node:22-alpine", func(b *nestlet.MachineBuilder) {
		b.Network(nestlet.NAT())
	})
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	// Upload the files one by one: a parent directory must exist first.
	if _, err := machine.Exec(ctx, nestlet.Shell("mkdir -p /work/src /work/test"), nil); err != nil {
		return err
	}
	for _, file := range []string{"package.json", "build.js", "src/durations.js", "test/durations.test.js"} {
		if _, err := machine.Files().Upload(ctx, filepath.Join("sample", file), "/work/"+file, nil); err != nil {
			return err
		}
	}

	for _, s := range [][2]string{
		{"install", "npm install --no-audit --no-fund"},
		{"build", "npm run build"},
		{"test", "npm test"},
	} {
		if err := step(ctx, machine, s[0], s[1]); err != nil {
			return err
		}
	}

	artifact, err := machine.Files().Read(ctx, "/work/dist/durations.json", nil)
	if err != nil {
		return err
	}
	fmt.Print(string(artifact))
	return os.WriteFile("durations.json", artifact, 0o644)
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
