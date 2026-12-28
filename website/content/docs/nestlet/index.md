---
title: Introduction
seoTitle: 'Nestlet: Disposable Linux VMs for Node.js, Python and Go'
description: Nestlet runs disposable Linux virtual machines from Node.js, Python, Go or a CLI, on hardware you control.
group: Get started
order: 1
---

Nestlet runs Linux commands inside disposable virtual machines on your own hardware. Each machine boots its own kernel, takes its filesystem from an OCI image such as `alpine` or `node:22-alpine`, and is gone when you destroy it. You drive it from TypeScript, Python, Go or the `nestlet` command line. The project is experimental and its API can change before 1.0.

## Run one command

On Linux x86-64 with access to `/dev/kvm`, the SDK carries its own engine. There is no daemon to install.

```sh title="Terminal"
npm install nestlet
```

```ts title="main.mts" src="nestlet/run-command/main.mts"

```

```sh title="Terminal"
node main.mts
```

```text title="Output" src="nestlet/run-command/output/main.mts.txt"

```

The same program in Python and Go, and the CLI version, are in [Run a command](/nestlet/guides/run-command).

## Is it for you?

Use it when you want to run tests, builds or generated code against a real Linux kernel, keep the run on your own computer, and throw the machine away afterwards. A container runtime is the better fit when you want to ship a service or run Compose files, and a hosted sandbox is the better fit when the machines must run somewhere else. [Compare Nestlet with Docker](/nestlet/compare/docker), [with QEMU, Firecracker and Lima](/nestlet/compare/qemu-firecracker-lima) or [with hosted sandboxes](/nestlet/compare/hosted-sandboxes).

Linux x86-64 is the primary host. Apple Silicon Macs and Windows x86-64 work through an installed host, with fewer features. Check [compatibility](/nestlet/compatibility) before you plan around a feature.

## Where to go

- [Installation](/nestlet/installation): SDK packages, or the CLI with its host.
- [Choose an SDK and runtime](/nestlet/choose-sdk): embedded engine or installed host.
- [TypeScript](/nestlet/typescript), [Python](/nestlet/python) and [Go](/nestlet/go) guides.
- [Your first machine](/nestlet/first-machine): a shell in Alpine with one command.
- [AI agents](/nestlet/ai-agents): the decision steps an agent follows to use Nestlet.
- [How Nestlet works](/nestlet/how-it-works) and [security](/nestlet/security).

The source is public at [github.com/tinfra-dev/nestlet](https://github.com/tinfra-dev/nestlet). No license file has been published yet.
