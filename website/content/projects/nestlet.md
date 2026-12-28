## Why I built it

Nestlet started because of another of my projects. [Tinfra](/docs/tinfra/) prepares the services and databases that integration tests need, and in practice that often means Docker containers. Containers started on the same machine share its kernel and its Docker daemon. I wanted isolated environments to run them in.

The destination is a disposable Linux machine for each environment, with its containers inside. A test asks for it from code, uses it and throws the whole thing away.

[nestlet-diagram:goal]

That is where the project is heading, and it is not all there yet. Tinfra has an adapter that runs a service from its image inside a Nestlet machine, without Docker being involved, but the published adapter pins Nestlet 0.3.0 and has not been verified against the current SDK. A Docker engine of its own inside the machine, with Compose on top, is the part still to come.

The goal also shaped the design. A test should not begin with "first install a daemon and start it as root". Nestlet had to work as a library: install a package, call a function, get a machine.

## One contract, two ways in

Everything Nestlet can do with a machine is described once, in Protocol Buffers: create it, run a command, copy a file, take a snapshot. One Rust service implements that contract, and there are two ways to reach it.

[nestlet-diagram:contract]

**Over gRPC.** `nestletd` is a separate process that serves the contract on a Unix socket. The CLI works this way, and so does an SDK when you give it a socket. The host can be shared by several programs.

**Through FFI.** On Linux x86-64 the SDKs load the runtime inside your own process by default. There is no daemon, no socket and no hidden gRPC server on localhost. The SDK encodes the same protobuf message, passes the bytes across a C interface with the name of the method, and Rust decodes them and calls the same function that the gRPC server would have called.

So there are not two implementations to keep in step. Validation, limits and errors live in one place, and changing how you connect does not change what a machine is.

## Keeping the FFI boundary small

The obvious way to expose a Rust library is one C function for each operation. With dozens of operations and three languages, every new feature would mean touching all the bindings by hand.

Nestlet's C interface does not know what a machine is. It knows how to make a call:

```c
/* Methods are canonical protobuf method names, e.g. "CreateMachine". */
int nestlet_call_start_v1(nestlet_runtime_v1 *runtime, nestlet_bytes_v1 method,
    int mode, nestlet_call_v1 **out);
int nestlet_call_send_v1(nestlet_call_v1 *call, nestlet_bytes_v1 message);
int nestlet_call_recv_v1(nestlet_call_v1 *call, nestlet_buffer_v1 *message,
    nestlet_status_v1 *status);
int nestlet_call_cancel_v1(nestlet_call_v1 *call);
```

`mode` is one of gRPC's four kinds of call: a single request and response, a stream in either direction, or both at once. The final status carries gRPC's code, message and details. It is the shape of gRPC without the network, so a new operation in the contract does not change the C interface.

[nestlet-diagram:bindings]

Most of the care goes into what happens at the edge:

- **Waiting without blocking.** A call that has nothing to deliver says so and offers a file descriptor to wait on. Node's event loop and Python's `asyncio` keep running while a machine boots.
- **Backpressure.** Each direction holds one message at a time. A program that reads slowly slows the producer down instead of filling up memory.
- **Errors stay errors.** A Rust panic is caught at the boundary and never unwinds into another language.
- **Clear ownership.** Incoming bytes are copied, and what Rust allocates, Rust frees. An SDK built for a different version of the interface is refused before anything starts.

## The engine travels with the package

A runtime inside your process still needs QEMU, firmware, a kernel and the guest's agent. Asking you to install those would bring back the problem the library was meant to remove, so the SDK packages include them.

They are pinned by SHA-256. On first use, Nestlet copies each file into anonymous memory, seals it so that it cannot change, and checks it again. What runs is the copy that was verified, not whatever happens to be on disk at that moment. It also ignores any QEMU you already have installed.

QEMU itself still runs as a child process. Only the Rust runtime lives inside yours.

## A second gRPC, inside the machine

Once a machine has booted, something has to start your command inside it. That is the job of a small Rust agent, and the host talks to it with gRPC too, using a separate internal contract.

[nestlet-diagram:run]

> _No network card needed._

This gRPC does not use the network. It runs over a virtio-serial port, a virtual cable between the host and the guest, so a machine without a network card can still run commands and stream their output.

Before the first command, both sides agree on a protocol version, the platform and the available capabilities. An incompatible guest fails there, not halfway through your work.

This part is the same in both modes. Whether you came in through FFI or through a socket, the path from the runtime to the guest does not change.

## From an image to a disk

An OCI image is a stack of compressed layers, not something that can boot. Nestlet boots its own kernel and uses the image as the filesystem. It unpacks the layers inside a separate preparation VM, so the host does not have to extract archives that somebody else made.

[nestlet-diagram:disk]

The result is a read-only disk with a checksum. Later machines verify it and reuse it, and each one writes to its own overlay. Two machines from the same image never see each other's changes.

## Using it

From TypeScript, a machine lasts as long as its scope:

```ts
import { Machine } from 'nestlet';

await using machine = await Machine.start({ image: 'alpine' });
const result = await machine.exec(['uname', '-a']);
console.log(new TextDecoder().decode(result.stdout));
```

Python does the same with `async with`:

```python
from nestlet import Machine

async with Machine.start(image="python", memory="1GB") as machine:
    result = await machine.exec(["python", "--version"], timeout=10)
    print(result.exit_code, result.stdout.decode())
```

```sh
npm install nestlet                             # TypeScript
pip install nestlet                             # Python
go get github.com/Luqueee/nestlet/sdks/go/src   # Go
```

The CLI should feel familiar if you have used containers:

```sh
nestlet run -it debian /bin/bash     # a shell in a new machine
nestlet run --rm alpine uname -a     # delete the machine afterwards
nestlet ps                           # status, uptime, CPU and memory
```

A machine starts without a network. `--network`, or `Network.nat()` in TypeScript and Python, gives it outgoing connections and DNS. That is connectivity, not a firewall: it can still reach your local network.

## Copying a prepared machine

Tests repeat the same preparation over and over: install, migrate, load data. Nestlet can copy a machine that has already done it.

```ts
await using base = await Machine.start({ image: 'alpine' });
await base.exec('echo prepared > /root/state');

await using worker = await base.fork({ name: 'worker' });
await worker.exec(['cat', '/root/state']); // prepared
```

[nestlet-diagram:copies]

A fork and a disk snapshot carry files and boot from cold. A memory snapshot continues the running processes, but it also holds any secrets that were in RAM, and it only works for machines that boot from a complete system disk instead of an OCI image.

## When the program dies

A test runner can be killed at any moment, and its machines should not stay behind.

With the embedded runtime on Linux, the kernel kills the QEMU processes when your program dies, and the next run removes the disks they left. With a shared host, the SDK keeps a gRPC stream open for each machine it owns, and that stream is the sign of life:

[nestlet-diagram:ownership]

With the default configuration, a machine outlives its owner by a little over six seconds at most. One that should last longer has to be created as detached, which only a separate host can offer.

## Where it stands

Nestlet is experimental, and not every platform is at the same point:

- **Linux x86-64 with KVM** is the main platform, and the only one where the embedded runtime works.
- **Apple Silicon** runs a host on Apple's Virtualization framework. It has no snapshots, forks or shared directories, and it has been tested on a single Mac.
- **Windows x86-64** runs a host on QEMU, used from the TypeScript SDK or the CLI. It has only been tested on Windows Server inside a virtual machine.

A virtual machine is a stronger boundary than a container, but Nestlet does not promise isolation for hostile code. Use it with guests and workloads you trust.

[Read the runtime reference](https://github.com/Luqueee/nestlet/blob/main/docs/runtime/README.md) · [Browse the SDKs](https://github.com/Luqueee/nestlet/tree/main/sdks) · [See the C interface](https://github.com/Luqueee/nestlet/blob/main/crates/nestlet-ffi/include/nestlet.h)
