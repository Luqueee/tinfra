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

func sh(ctx context.Context, machine *nestlet.Machine, command string) (string, error) {
	result, err := machine.Exec(ctx, nestlet.Shell(command), nil)
	if err != nil {
		return "", err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return "", fmt.Errorf("%s: %s", command, result.Stderr)
	}
	return string(result.Stdout), nil
}

func write(ctx context.Context, client *nestlet.Client) (err error) {
	machine, err := client.Builder("").
		Image(nestlet.ImageName("alpine")).
		Mount(nestlet.VolumeName("docs-data"), "/data", nil).
		Start(ctx)
	if err != nil {
		return err
	}
	// The machine and its disk are destroyed when this function returns.
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	if _, err := sh(ctx, machine, `echo "in the volume" > /data/report.txt`); err != nil {
		return err
	}
	if _, err := sh(ctx, machine, `echo "on the machine disk" > /root/notes.txt`); err != nil {
		return err
	}
	// A disk snapshot holds the machine disk, not the mounted volumes.
	_, err = client.Snapshot(ctx, machine, "docs-storage", nil)
	return err
}

func read(ctx context.Context, client *nestlet.Client) (err error) {
	machine, err := client.Builder("").Snapshot(nestlet.SnapshotName("docs-storage")).Start(ctx)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	for _, command := range []string{"cat /root/notes.txt", `test -e /data/report.txt || echo "no volume data"`} {
		out, err := sh(ctx, machine, command)
		if err != nil {
			return err
		}
		fmt.Print("snapshot: ", out)
	}
	return nil
}

func run(ctx context.Context) (err error) {
	// A volume is a host directory that machines can mount.
	directory, err := os.MkdirTemp("", "nestlet-volume-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(directory)

	client, err := nestlet.Connect(ctx)
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, client.Close()) }()

	if _, err := client.CreateVolume(ctx, "docs-data", &nestlet.VolumeOptions{Path: directory}); err != nil {
		return err
	}
	// Removing a volume only forgets it. The directory is yours to delete.
	defer func() {
		_, removeErr := client.RemoveVolume(context.WithoutCancel(ctx), nestlet.VolumeName("docs-data"))
		err = errors.Join(err, removeErr)
	}()

	if err := write(ctx, client); err != nil {
		return err
	}
	// A disk snapshot stays until you remove it.
	defer func() {
		_, removeErr := client.RemoveSnapshot(context.WithoutCancel(ctx), nestlet.SnapshotName("docs-storage"))
		err = errors.Join(err, removeErr)
	}()

	report, err := os.ReadFile(filepath.Join(directory, "report.txt"))
	if err != nil {
		return err
	}
	fmt.Print("host: ", string(report))
	return read(ctx, client)
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
