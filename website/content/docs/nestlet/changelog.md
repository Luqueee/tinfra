---
title: Changelog
seoTitle: 'Nestlet Changelog: SDK, Host and CLI Releases'
description: What changed in each stable Nestlet release, for the SDKs and for the host and CLI.
group: Reference
order: 75
---

Stable releases, newest first. The SDKs and the host with its CLI are released separately, each with its own version numbers. Before 1.0, a minor release can break compatibility. This page is generated from the [releases on GitHub](https://github.com/tinfra-dev/nestlet/releases).

## SDK 0.9.1

2026-12-27 · npm, PyPI and Go · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/sdks/typescript/v0.9.1)

- TypeScript: the `Machine` API no longer forgets a volume while it is registered. The embedded runtime now stays open until the volume is removed. ([#266](https://github.com/tinfra-dev/nestlet/pull/266))
- Processes in image machines now see a full `/proc` and the usual `/dev` entries, so tools such as `free`, `top`, `psutil`, Python `multiprocessing` and bash process substitution work. ([#262](https://github.com/tinfra-dev/nestlet/pull/262))
- Process output streams no longer stall while the reader is keeping up. ([#259](https://github.com/tinfra-dev/nestlet/pull/259))
- The npm and PyPI pages have a new description, keywords and links to the documentation. ([#265](https://github.com/tinfra-dev/nestlet/pull/265))
- Includes engine 0.7.7.

## Host and CLI 0.7.7

2026-12-27 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.7)

- **New:** full /proc and the usual /dev entries for image machines ([#262](https://github.com/tinfra-dev/nestlet/pull/262))

## Host and CLI 0.7.6

2026-12-27 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.6)

- **New:** copy files in and out of a machine with nestlet cp ([#257](https://github.com/tinfra-dev/nestlet/pull/257))
- **Faster:** stop process streams from stalling ([#259](https://github.com/tinfra-dev/nestlet/pull/259))

## Host and CLI 0.7.5

2026-12-26 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.5)

- **New:** release notes list what changed since the previous version ([#247](https://github.com/tinfra-dev/nestlet/pull/247))
- **New:** nestlet update on macOS and Windows ([#250](https://github.com/tinfra-dev/nestlet/pull/250))

## SDK 0.9.0

2026-12-24 · npm, PyPI and Go · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/sdks/typescript/v0.9.0)

- The SDKs can run machines on Apple Silicon Macs: install a macOS host (0.7.3 or later) with `nestlet daemon install` and connect to the socket it prints. ([#237](https://github.com/tinfra-dev/nestlet/pull/237))
- The TypeScript SDK works with a Windows x86-64 host (0.7.4 or later) through the pipe that `nestlet daemon install` prints. The Go and Python SDKs do not support Windows. ([#239](https://github.com/tinfra-dev/nestlet/pull/239), [#242](https://github.com/tinfra-dev/nestlet/pull/242))
- The embedded runtime still needs Linux x86-64. On macOS and Windows, its error now says how to connect to a host.
- Starting a machine from an image no longer requires a host with system disk support. ([#237](https://github.com/tinfra-dev/nestlet/pull/237), [#239](https://github.com/tinfra-dev/nestlet/pull/239))
- Includes engine 0.7.4.

## Host and CLI 0.7.4

2026-12-24 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.4)

Nestlet now runs on Windows x86-64, without WSL2 and without administrator permission ([#242](https://github.com/tinfra-dev/nestlet/pull/242))

Nothing changes on Linux and macOS.

- `install.ps1` installs it for your user: `powershell -c "irm https://github.com/tinfra-dev/nestlet/releases/latest/download/install.ps1 | iex"`, then `nestlet daemon install`. The host starts each time you sign in.
- `run`, `exec`, `ps`, `start`, `stop`, `rm`, `--network`, disk snapshots and `fork` work. The TypeScript SDK works through the pipe that `nestlet daemon install` prints.
- It needs the Windows Hypervisor Platform. If it is disabled, `nestlet daemon install` prints the command that enables it.
- Not available on Windows: shared directories, memory snapshots, system disks, `build`, `commit`, bridges, `nestlet update` (run the installer again), and the Go and Python SDKs.
- Tested on Windows Server 2025 in a virtual machine. Not tested: Windows 11, a physical computer, Windows Terminal and a real antivirus.

## Host and CLI 0.7.3

2026-12-24 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.3)

## SDK 0.8.2

2026-12-23 · npm, PyPI and Go · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/sdks/typescript/v0.8.2)

- When a pull fails because the image does not exist or the registry refuses access to it, the error now names the image. With an external host this needs host 0.7.2 or later. ([#227](https://github.com/tinfra-dev/nestlet/pull/227))
- Includes engine 0.7.2.

## Host and CLI 0.7.2

2026-12-23 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.2)

## SDK 0.8.1

2026-12-23 · npm, PyPI and Go · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/sdks/typescript/v0.8.1)

- First release of the Python SDK: `pip install nestlet` (Python 3.11 or later, `asyncio` only). On Linux x86-64 it includes the engine; on other platforms it connects to a host you name. ([#221](https://github.com/tinfra-dev/nestlet/pull/221))
- The first example of the TypeScript README now runs as written. ([#225](https://github.com/tinfra-dev/nestlet/pull/225))
- Includes engine 0.7.1. The TypeScript and Go APIs do not change.

## Host and CLI 0.7.1

2026-12-23 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.1)

## SDK 0.8.0

2026-12-23 · npm, PyPI and Go · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/sdks/typescript/v0.8.0)

- \*\*Breaking:\*\* `snapshot` now saves only the disk of a machine. To also save its memory and `restore` it, as before, pass `memory: true` (Go: `SnapshotOptions.Memory`). ([#212](https://github.com/tinfra-dev/nestlet/pull/212))
- Disk snapshots work on system-disk and image machines and stay until you remove them, so a later run of your program can start machines from them. With an external host they need host 0.7.0 or later. ([#212](https://github.com/tinfra-dev/nestlet/pull/212))
- The embedded runtime keeps images on disk, so later runs do not download them again. The new `dataDir` and `imageCacheLimitMiB` options (Go: `DataDir`, `ImageCacheLimitMiB`) set where they are stored and how much space they may take. ([#211](https://github.com/tinfra-dev/nestlet/pull/211))
- Preparing an image takes less memory and storage. ([#210](https://github.com/tinfra-dev/nestlet/pull/210))
- Machine IDs are now 12 hexadecimal characters. ([#209](https://github.com/tinfra-dev/nestlet/pull/209))
- Includes engine 0.7.0.

## Host and CLI 0.7.0

2026-12-23 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.0)

## Host and CLI 0.6.4

2026-12-22 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.6.4)

## Host and CLI 0.6.3

2026-12-22 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.6.3)

## Host and CLI 0.6.2

2026-12-22 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.6.2)

## Host and CLI 0.6.0

2026-12-21 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.6.0)

## Host and CLI 0.5.0

2026-12-21 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.5.0)

## Host and CLI 0.4.0

2026-12-19 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.4.0)

## Host and CLI 0.3.0

2026-12-19 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.3.0)

## Host and CLI 0.2.4

2026-12-19 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.2.4)

## Host and CLI 0.2.3

2026-12-19 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.2.3)

## Host and CLI 0.2.2

2026-12-18 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.2.2)

## Host and CLI 0.2.1

2026-12-18 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.2.1)

## Host and CLI 0.2.0

2026-12-18 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.2.0)

## Host and CLI 0.1.0

2026-12-18 · `nestlet` and `nestletd` · [Release on GitHub](https://github.com/tinfra-dev/nestlet/releases/tag/v0.1.0)
