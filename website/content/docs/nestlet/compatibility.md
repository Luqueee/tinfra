---
title: Compatibility
seoTitle: 'Nestlet Compatibility: Linux, macOS, Windows, SDKs'
description: Which hosts, guest architectures, features and SDKs work with Nestlet, and the status of each.
group: Get started
order: 5
---

Nestlet's primary host is Linux x86-64. Apple Silicon Macs and Windows x86-64 run machines through an installed host with fewer features. Intel Macs and Linux on ARM64 are not supported.

## What the statuses mean

- **Supported**: the main target. The project runs its conformance scenarios against real virtual machines here.
- **Available with restrictions**: works, but named features are missing.
- **Experimentally tested**: ran on very few machines. Expect problems on yours.
- **Untested**: nobody has run it. Do not count on it.
- **Unsupported**: does not run.

## Hosts

| Host                     | Guest  | Virtual machine monitor                          | Status                                                                     |
| ------------------------ | ------ | ------------------------------------------------ | -------------------------------------------------------------------------- |
| Linux x86-64             | x86-64 | QEMU with KVM                                    | Supported                                                                  |
| Apple Silicon macOS      | ARM64  | Apple Virtualization.framework                   | Available with restrictions. Tested on one Mac (M5, macOS 27.2.1)          |
| Windows Server x86-64    | x86-64 | QEMU with the Windows Hypervisor Platform (WHPX) | Experimentally tested: one Windows Server 2025 build 26100 virtual machine |
| Windows 11, physical PCs | x86-64 | QEMU with WHPX                                   | Untested                                                                   |
| Intel macOS              |        |                                                  | Unsupported                                                                |
| Linux ARM64              |        |                                                  | Unsupported                                                                |

The guest architecture is the host's. An image must have a build for it: `linux/amd64` on Linux and Windows, `linux/arm64` on a Mac.

| Host                | Embedded engine | External host | CLI | TypeScript    | Python        | Go            | Minimum versions                 |
| ------------------- | --------------- | ------------- | --- | ------------- | ------------- | ------------- | -------------------------------- |
| Linux x86-64        | Yes             | Yes           | Yes | Both runtimes | Both runtimes | Both runtimes | —                                |
| Apple Silicon macOS | No              | Yes           | Yes | External host | External host | External host | Host 0.7.3, SDK newer than 0.8.2 |
| Windows x86-64      | No              | Yes           | Yes | External host | Unsupported   | Unsupported   | Host 0.7.4, SDK newer than 0.8.2 |

Language runtimes: Node.js 24 or later, Python 3.11 or later, Go 1.26 or later. The embedded Go build needs cgo, and the Python wheel with the engine needs glibc 2.28 or later.

## Features by platform

| Feature                              | Linux embedded | Linux host                   | macOS host          | Windows host        |
| ------------------------------------ | -------------- | ---------------------------- | ------------------- | ------------------- |
| `exec` and `spawn`                   | Yes            | Yes                          | Yes                 | Yes                 |
| NAT network                          | Yes            | With `passt`                 | Yes                 | Yes                 |
| Port forwarding                      | Yes            | With `passt`                 | Yes                 | Yes                 |
| Files API                            | Yes            | Yes                          | Yes                 | Yes                 |
| `nestlet cp`                         | No CLI         | Host 0.7.6 or later          | Host 0.7.6 or later | Host 0.7.6 or later |
| Volumes (shared directories)         | Yes            | Yes                          | No                  | No                  |
| Disk snapshots                       | Yes            | Yes                          | No                  | Yes                 |
| Forks                                | Yes            | Yes                          | No                  | Yes                 |
| Memory snapshots (system disks only) | Yes            | Yes                          | No                  | No                  |
| System disks                         | Yes            | Yes                          | No                  | No                  |
| Image build and `commit`             | No             | With a build disk configured | No                  | No                  |
| Host bridges                         | No             | With `bridges` configured    | No                  | No                  |

A memory snapshot needs a machine started from a system disk. Machines started from an OCI image cannot take one anywhere.

## Permissions per platform

| Host               | What you need                                                                           |
| ------------------ | --------------------------------------------------------------------------------------- |
| Linux, embedded    | Read and write on `/dev/kvm`, unprivileged user namespaces                              |
| Linux, user host   | Read and write on `/dev/kvm`. No sudo                                                   |
| Linux, system host | sudo to install. The host runs as root                                                  |
| macOS              | No administrator rights. A per-user launch agent                                        |
| Windows            | Administrator rights once, to turn on the Windows Hypervisor Platform. None for Nestlet |

Install commands for each are in [Installation](/docs/nestlet/installation).

## SDK differences

|                         | TypeScript                       | Python                            | Go                                          |
| ----------------------- | -------------------------------- | --------------------------------- | ------------------------------------------- |
| Picks the runtime from  | `NESTLET_SOCKET` or `socketPath` | `socket_path` or `NESTLET_SOCKET` | The function you call (`Connect` or `Dial`) |
| Embedded engine         | Linux x86-64                     | Linux x86-64, glibc 2.28          | Linux x86-64, cgo                           |
| Cancel a running `exec` | Not possible; use `timeoutMs`    | Cancel the task                   | Cancel the context                          |
| Time units              | Milliseconds                     | Seconds                           | Milliseconds in options                     |
| Windows host            | Yes                              | No                                | No                                          |

See [Choose an SDK and runtime](/docs/nestlet/choose-sdk).

## Versions

SDKs and hosts are released separately, both as 0.x versions. A new minor version can be incompatible. SDKs ask the host what it can do and refuse an operation it lacks, so mixing versions fails loudly rather than silently. Keep the SDK and the host you run current together. The [changelog](/docs/nestlet/changelog) lists what each release changed.

The Rust crates are not published to crates.io. The source is public on GitHub; no license file has been published yet.

## Evidence

The project records its test runs in [conformance-evidence.md](https://github.com/Luqueee/nestlet/blob/main/docs/runtime/conformance-evidence.md). The examples on this site were run on Linux x86-64. No example was run on macOS or Windows.

## Related

- [Installation](/docs/nestlet/installation)
- [Linux services on a Mac](/docs/nestlet/guides/macos)
- [Security](/docs/nestlet/security)
