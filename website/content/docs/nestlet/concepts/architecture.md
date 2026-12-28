---
title: Architecture
description: The layers between your program and a command running inside a Nestlet machine.
group: Concepts
order: 64
---

Your program calls an SDK, the SDK speaks one protocol to a Rust runtime, the runtime starts a virtual machine through a backend, and an agent inside the guest runs your command.

```text
TypeScript / Python / Go SDK          nestlet CLI
        |                                  |
        | protobuf messages                |
        |                                  |
   embedded: FFI calls            gRPC over a Unix socket or named pipe
        |                                  |
        +-----------> Rust runtime <-------+
                      (in your process, or nestletd)
                             |
              backend: QEMU + KVM (Linux), QEMU + WHPX (Windows),
                       Virtualization.framework (macOS)
                             |
                    guest Linux kernel
                             |
                    Nestlet guest agent
                             |
                   your command or image workload
```

## The layers

- **Contract**: the service is defined in protobuf under [api/nestlet](https://github.com/Luqueee/nestlet/tree/main/api/nestlet). Every SDK and the CLI use it, which is why they behave alike.
- **Embedded path**: the SDK loads the runtime as a native library and calls it through FFI. There is no daemon and no socket to another process.
- **Host path**: the SDK or CLI connects with gRPC to `nestletd`. A local socket checks the user ID of the caller.
- **Backend**: on Linux and Windows the runtime runs QEMU, with KVM or the Windows Hypervisor Platform. QEMU is a part Nestlet uses, not an alternative to it. On Macs it uses Apple's Virtualization.framework.
- **Guest**: each machine has its own kernel. Nestlet supplies the kernel and the boot files.
- **Agent**: a small program in the guest that runs commands, moves files and reports results to the runtime.
- **Workload**: the files come from your [image](/docs/nestlet/concepts/images).

## Related

- [How Nestlet works](/docs/nestlet/how-it-works)
- [Security](/docs/nestlet/security)
- [Nestlet and QEMU, Firecracker and Lima](/docs/nestlet/compare/qemu-firecracker-lima)
