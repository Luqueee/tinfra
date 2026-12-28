---
title: Nestlet, QEMU, Firecracker and Lima
seoTitle: Nestlet vs QEMU, Firecracker and Lima | Nestlet
description: How Nestlet relates to the virtualizers and VM tools you may already know.
group: Compare
order: 81
---

These sit at different layers. QEMU and Firecracker are virtual machine monitors that start a VM from what you give them; Nestlet uses QEMU that way. Lima manages long-lived Linux VMs on your computer. Nestlet is a library and host for short-lived VMs that your program creates.

Facts about other projects come from their official documentation, linked below and checked on 2026-12-27. This page makes no performance comparison.

|                 | Nestlet                                          | QEMU                                                      | Firecracker                                                                                                                             | Lima                                                                   |
| --------------- | ------------------------------------------------ | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Layer           | Runtime, host, SDKs, CLI                         | Emulator and virtualizer                                  | MicroVM monitor                                                                                                                         | VM manager and CLI                                                     |
| You supply      | An OCI image name                                | Disks, kernel or firmware, devices, network               | [Kernel image, root filesystem and network setup](https://github.com/firecracker-microvm/firecracker/blob/main/docs/getting-started.md) | A VM template                                                          |
| Hypervisor      | QEMU with KVM or WHPX; Apple's framework on Macs | KVM, HVF, WHPX and others                                 | KVM                                                                                                                                     | [Apple's framework or QEMU](https://lima-vm.io/docs/config/vmtype/)    |
| Hosts           | Linux x86-64, Apple silicon Mac, Windows x86-64  | Many                                                      | Linux with KVM                                                                                                                          | [macOS and Linux, Windows experimental](https://lima-vm.io/docs/)      |
| SDKs            | TypeScript, Python, Go                           | QMP protocol                                              | HTTP API                                                                                                                                | None; CLI                                                              |
| Snapshots       | Disk; memory for system disks                    | Yes                                                       | [Memory and device state](https://github.com/firecracker-microvm/firecracker/blob/main/docs/snapshotting/snapshot-support.md)           | [Yes, with limits](https://lima-vm.io/docs/config/snapshots/)          |
| Files and ports | Files API, volumes, one forwarded port           | You configure them                                        | You configure them                                                                                                                      | [Automatic file sharing and port forwarding](https://lima-vm.io/docs/) |
| OCI images      | Boots from them                                  | No                                                        | No, you build the root filesystem                                                                                                       | Runs containerd inside the VM                                          |
| Persistence     | Volumes, disk snapshots                          | Your disk images                                          | Your disk images                                                                                                                        | The VM and its disk stay until you delete them                         |
| Operations      | No daemon when embedded, else `nestletd`         | A process you run                                         | A process per microVM that you orchestrate                                                                                              | VMs you create, start and stop                                         |
| Cost            | Nothing sold                                     | Nothing sold                                              | Nothing sold                                                                                                                            | Nothing sold                                                           |
| Status          | Experimental 0.x                                 | Long established                                          | [Powers AWS Lambda and Fargate](https://github.com/firecracker-microvm/firecracker)                                                     | [CNCF incubating project](https://lima-vm.io/)                         |
| License         | Source on GitHub, no license file published      | [GPLv2](https://github.com/qemu/qemu/blob/master/LICENSE) | [Apache-2.0](https://github.com/firecracker-microvm/firecracker/blob/main/LICENSE)                                                      | [Apache-2.0](https://github.com/lima-vm/lima/blob/master/LICENSE)      |

## When to choose Nestlet

Your code creates a machine per task or test, runs commands and destroys it, and you want an SDK call instead of assembling a VM.

## When to choose the others

- **QEMU**: you need another guest OS or architecture, custom devices or full control of the machine.
- **Firecracker**: you are building your own microVM platform on Linux and want a minimal monitor.
- **Lima**: you want a persistent Linux development VM on a Mac or Linux computer, with your files shared into it.

## Using both

Nestlet already runs on QEMU on Linux and Windows. Keep a Lima VM for daily development and use Nestlet for disposable machines on the same computer.

## Related

- [Architecture](/docs/nestlet/concepts/architecture)
- [Docker](/docs/nestlet/compare/docker)
- [Linux on an Apple silicon Mac](/docs/nestlet/guides/macos)
