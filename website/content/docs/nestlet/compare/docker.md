---
title: Nestlet and Docker
seoTitle: Nestlet vs Docker and Docker Sandboxes | Nestlet
description: 'Containers, Docker Sandboxes and Nestlet: what each isolates, where it runs and when to use which.'
group: Compare
order: 80
---

Docker containers share the host's kernel, while every Nestlet machine boots its own. Use containers to build, ship and run services; use Nestlet when a command should run in a disposable virtual machine that your program controls. Docker Sandboxes, a separate Docker product, also runs microVMs.

Facts about other projects come from their official documentation, linked below and checked on 2026-12-27. This page makes no performance comparison.

|                     | Nestlet                                                   | Docker containers                                                                                                                                  | Docker Sandboxes                                                                                                   |
| ------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| What it is          | Linux VMs from your code or CLI                           | Container engine and tooling                                                                                                                       | MicroVM sandboxes aimed at coding agents                                                                           |
| Kernel              | One per machine                                           | [Shared with the host](https://docs.docker.com/engine/security/)                                                                                   | [One per sandbox](https://docs.docker.com/sandboxes/architecture), each with its own Docker daemon                 |
| Runs                | On your machine or server                                 | On your machine or server                                                                                                                          | [Locally or in Docker's cloud](https://docs.docker.com/sandboxes/)                                                 |
| Local hosts         | Linux x86-64, Apple silicon Mac, Windows x86-64           | Linux, macOS, Windows                                                                                                                              | [macOS 14+ Apple silicon, Windows 11 x86-64, Ubuntu 24.04+ with KVM](https://docs.docker.com/ai/sandboxes/install) |
| Programmatic use    | TypeScript, Python and Go SDKs                            | Engine API and SDKs                                                                                                                                | [API, SDK and `sbx` CLI](https://docs.docker.com/sandboxes/)                                                       |
| Images              | OCI images, as a filesystem source                        | OCI images, run directly                                                                                                                           | Docker builds and Compose inside the sandbox                                                                       |
| Snapshots and forks | Disk snapshots and forks                                  | [`docker commit`](https://docs.docker.com/reference/cli/docker/container/commit/) saves a container as an image                                    | See Docker's documentation                                                                                         |
| Networking          | Off unless you ask for NAT; one forwarded port            | [Bridge networks and published ports](https://docs.docker.com/engine/network/)                                                                     | [Network access policies](https://docs.docker.com/sandboxes/)                                                      |
| Persistence         | Volumes, disk snapshots                                   | [Volumes](https://docs.docker.com/engine/storage/volumes/)                                                                                         | Workspace sharing with your files                                                                                  |
| Operations          | No daemon when embedded, else `nestletd`                  | Docker daemon                                                                                                                                      | `sbx` CLI, or Docker's cloud                                                                                       |
| Status              | Experimental 0.x                                          | Long established                                                                                                                                   | See Docker's documentation                                                                                         |
| License and price   | Source on GitHub, no license file published; nothing sold | [Moby is Apache-2.0](https://github.com/moby/moby/blob/master/LICENSE); Docker's products have [their own pricing](https://www.docker.com/pricing) | [Local use free, cloud compute pay as you go](https://docs.docker.com/ai/sandboxes/faq)                            |

## When to choose Nestlet

- Your program needs to start, drive and destroy VMs itself, from TypeScript, Python or Go, with no Docker installation.
- You want the engine inside your process on Linux, with no daemon.
- You need forks of a prepared disk as a library call.

## When to choose Docker

- You build and ship container images, or need Compose, registries and orchestrators.
- You want Docker's sandbox features for coding agents, such as workspace sharing, network access policies and credential injection, or a hosted option.
- You need a mature, widely deployed tool.

## Using both

Build an image with Docker, export it as an OCI archive and load it into Nestlet, as in [OCI images](/docs/nestlet/guides/images#load-your-own-image). Nestlet does not run Docker containers or Compose files.

## Related

- [QEMU, Firecracker and Lima](/docs/nestlet/compare/qemu-firecracker-lima)
- [Hosted sandboxes](/docs/nestlet/compare/hosted-sandboxes)
- [Security](/docs/nestlet/security)
