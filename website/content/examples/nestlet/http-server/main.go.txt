package main

import (
	"context"
	"errors"
	"fmt"
	"log"
	"io"
	"net/http"
	"time"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

// waitForHTTP polls until the server answers: a forwarded port is open before the service is ready.
func waitForHTTP(ctx context.Context, url string) (string, error) {
	client := http.Client{Timeout: time.Second}
	for {
		response, err := client.Get(url)
		if err == nil {
			body, readErr := io.ReadAll(response.Body)
			response.Body.Close()
			if response.StatusCode == http.StatusOK {
				return string(body), readErr
			}
			err = fmt.Errorf("HTTP %d", response.StatusCode)
		}
		select {
		case <-ctx.Done():
			return "", errors.Join(ctx.Err(), err)
		case <-time.After(100 * time.Millisecond):
		}
	}
}

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "python:3.12-alpine", func(b *nestlet.MachineBuilder) {
		b.Network(nestlet.NAT()).Forward(8000)
	})
	if err != nil {
		return err
	}
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	if _, err := machine.Files().Write(ctx, "/srv/index.html", []byte("hello from the guest\n"), nil); err != nil {
		return err
	}
	server, err := machine.Spawn(ctx, []string{"python", "-m", "http.server", "8000", "--directory", "/srv"}, nil)
	if err != nil {
		return err
	}
	defer server.Close()

	wait, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()
	body, err := waitForHTTP(wait, fmt.Sprintf("http://127.0.0.1:%d/", machine.Forward().Port))
	if err != nil {
		return err
	}
	fmt.Print(body)
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
