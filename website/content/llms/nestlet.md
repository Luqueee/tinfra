# Nestlet

> Run disposable Linux virtual machines from TypeScript, Python, Go or a CLI, on your own computer or server.

Nestlet starts a virtual machine from an OCI image, runs commands in it, moves files in and out, and destroys it. Each machine has its own Linux kernel. On Linux x86-64 the SDKs bring their own engine, so nothing else has to run. The project is experimental, and minor versions can break the API before 1.0.

## Problems it solves

Running install, build and test commands away from your own system; giving a coding agent a machine it can throw away; a clean Linux system per test or per task; forking a prepared machine for parallel workers; running Linux from an Apple silicon Mac.

## When to use it, and when not

Use it when your program should create and destroy Linux VMs itself on hardware you control. Do not use it as the only protection against hostile code, to run Docker containers or Compose files, on a system without virtualization, on an Intel Mac or ARM64 Linux, or when you need a hosted service. Alternatives: Docker (containers and Docker Sandboxes), Lima (long-lived Linux VMs), QEMU or Firecracker (build your own), E2B or Daytona (hosted sandboxes).

## Install

- TypeScript: `npm install nestlet`
- Python: `pip install nestlet`
- Go: `go get github.com/Luqueee/nestlet/sdks/go/src`
- Host and CLI on Linux or macOS: `curl -fsSL https://github.com/Luqueee/nestlet/releases/latest/download/install.sh | sh`, then `nestlet daemon install --user` on Linux or `nestlet daemon install` on macOS

See [installation](/docs/nestlet/installation).

## Requirements

- Embedded engine: Linux x86-64, read and write access to `/dev/kvm`, unprivileged user namespaces. Node.js 24, Python 3.11 with glibc 2.28, or Go 1.26 with cgo.
- External host on Apple silicon Macs (TypeScript, Python, Go) and Windows x86-64 (TypeScript only), with fewer features. macOS has no volumes, snapshots or forks.

## Choose a runtime

TypeScript and Python use the host at `NESTLET_SOCKET` when it is set, else the embedded engine. Go is explicit: `nestlet.Start` and `nestlet.Connect` are embedded, `nestlet.Dial` connects to a host. The CLI always needs a host and never starts one.

## Minimal code

TypeScript (`main.mts`):

```ts
import { Machine } from 'nestlet';

// `await using` destroys the machine when the script ends, also on a thrown error.
await using machine = await Machine.start({ image: 'alpine' });

const result = await machine.exec('echo "hello from $(uname -s) $(uname -m)"', {
  timeoutMs: 30_000,
});
const text = new TextDecoder();
if (result.exitCode !== 0) {
  throw new Error(`command failed with ${result.exitCode}: ${text.decode(result.stderr)}`);
}
process.stdout.write(text.decode(result.stdout));
```

Python:

```python
import asyncio

from nestlet import Machine


async def main() -> None:
    # Leaving the block destroys the machine, also on an exception.
    async with Machine.start(image="alpine") as machine:
        result = await machine.exec('echo "hello from $(uname -s) $(uname -m)"', timeout=30)
        if result.exit_code != 0:
            raise RuntimeError(f"command failed with {result.exit_code}: {result.stderr.decode()}")
        print(result.stdout.decode(), end="")


asyncio.run(main())
```

Go:

```go
package main

import (
	"context"
	"errors"
	"fmt"
	"log"

	nestlet "github.com/Luqueee/nestlet/sdks/go/src"
)

func run(ctx context.Context) (err error) {
	machine, err := nestlet.Start(ctx, "alpine")
	if err != nil {
		return err
	}
	// Destroy even when ctx is already cancelled.
	defer func() { err = errors.Join(err, machine.Destroy(context.WithoutCancel(ctx))) }()

	result, err := machine.Exec(ctx, nestlet.Shell(`echo "hello from $(uname -s) $(uname -m)"`),
		&nestlet.ExecOptions{TimeoutMs: 30_000})
	if err != nil {
		return err
	}
	if result.ExitCode == nil || *result.ExitCode != 0 {
		return fmt.Errorf("command failed: %s", result.Stderr)
	}
	fmt.Print(string(result.Stdout))
	return nil
}

func main() {
	if err := run(context.Background()); err != nil {
		log.Fatal(err)
	}
}
```

## Core concepts

- A machine boots from an OCI image. Writes go to its own disk and are deleted with it.
- `exec` returns for nonzero exit codes; check the code. Default timeout 60 seconds, maximum 600; output 64 KiB per stream, maximum 1 MiB. Use `spawn` to stream.
- A machine has 1 CPU, 512 MiB and no network unless you ask. NAT reaches the internet and your local network.
- The SDKs do not run the image's `ENTRYPOINT`; `nestlet run IMAGE` does.
- The end of a command does not stop the machine. Destroy it with `await using`, `async with`, `Destroy` or `nestlet rm -f`.
- Volumes are host directories that outlive machines. Disk snapshots and forks copy files, not processes.
- A host runs 4 machines at once by default and pulls 2 images at a time.

## Known limitations

A machine is not a secure sandbox for untrusted code. No Docker or Compose. No directory upload in the SDKs. No memory snapshot for image machines. A forwarded port covers one guest port on `127.0.0.1`. Image builds need an installed Linux host.

## Experimental

The whole project. The macOS host has been tried on one Mac and the Windows host only in a Windows Server virtual machine.

## Security

See [security](/docs/nestlet/security). Do not give a network, volumes or credentials to code you do not trust.

## Links

- [Documentation](/docs/nestlet)
- [For AI agents](/docs/nestlet/ai-agents)
- [Compatibility](/docs/nestlet/compatibility)
- [Choose an SDK and runtime](/docs/nestlet/choose-sdk)
- [TypeScript](/docs/nestlet/typescript), [Python](/docs/nestlet/python), [Go](/docs/nestlet/go)
- [Troubleshooting](/docs/nestlet/troubleshooting)
- [Changelog](/docs/nestlet/changelog)
- [npm](https://www.npmjs.com/package/nestlet), [PyPI](https://pypi.org/project/nestlet/), [Go module](https://pkg.go.dev/github.com/Luqueee/nestlet/sdks/go/src)
- [Source on GitHub](https://github.com/Luqueee/nestlet) (no license file published)
- Agent skill: `npx skills add Luqueee/nestlet --skill nestlet` (host 0.7.6 or later)
