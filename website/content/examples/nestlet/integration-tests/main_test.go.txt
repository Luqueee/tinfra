package main

import (
	"context"
	"log"
	"os"
	"testing"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

var base *nestlet.LocalMachine

func sh(t *testing.T, machine *nestlet.LocalMachine, command string) string {
	t.Helper()
	result, err := machine.Exec(t.Context(), nestlet.Shell(command), nil)
	if err != nil {
		t.Fatal(err)
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		t.Fatalf("%s: %s", command, result.Stderr)
	}
	return string(result.Stdout)
}

// Every test gets its own copy of the prepared disk.
func fork(t *testing.T) *nestlet.LocalMachine {
	t.Helper()
	machine, err := base.Fork(t.Context(), nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		if err := machine.Destroy(context.Background()); err != nil {
			t.Error(err)
		}
	})
	return machine
}

func TestMain(m *testing.M) {
	ctx := context.Background()
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		log.Fatal(err)
	}
	base = machine

	// Prepare once. Do the slow setup here: packages, migrations, fixtures.
	result, err := base.Exec(ctx, nestlet.Shell(`mkdir /app && printf "alice\n" > /app/users.txt`), nil)
	code := 1
	switch {
	case err != nil:
		log.Print(err)
	case result.ExitCode == nil || *result.ExitCode != 0:
		log.Printf("prepare: %s", result.Stderr)
	default:
		code = m.Run()
	}
	if err := base.Destroy(ctx); err != nil {
		log.Print(err)
		code = 1
	}
	os.Exit(code)
}

func TestAddingAUser(t *testing.T) {
	machine := fork(t)
	sh(t, machine, "echo bob >> /app/users.txt")
	if got := sh(t, machine, "cat /app/users.txt"); got != "alice\nbob\n" {
		t.Errorf("users = %q", got)
	}
}

func TestDeletingEveryUser(t *testing.T) {
	machine := fork(t)
	sh(t, machine, ": > /app/users.txt")
	if got := sh(t, machine, "cat /app/users.txt"); got != "" {
		t.Errorf("users = %q", got)
	}
}

func TestThePreparedMachineIsUntouched(t *testing.T) {
	if got := sh(t, base, "cat /app/users.txt"); got != "alice\n" {
		t.Errorf("users = %q", got)
	}
}
