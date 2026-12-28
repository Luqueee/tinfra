---
title: Installation
description: Install the Nestlet SDK for TypeScript, Python or Go, or the CLI and host on Linux, macOS and Windows.
group: Get started
order: 2
---

Install the SDK package for your language. On Linux x86-64 that is all you need, because the SDK brings an embedded engine. Install the `nestlet` CLI and its host when you want shell commands, or when your program runs on an [Apple Silicon Mac](/nestlet/installation#set-up-the-host-on-macos) or [Windows](/nestlet/installation#set-up-the-host-on-windows). [Choose an SDK and runtime](/nestlet/choose-sdk) explains the difference.

## Before you start

On Linux x86-64, the embedded engine needs:

- Read and write access to `/dev/kvm`
- Unprivileged user namespaces
- For the Python wheel, glibc 2.28 or later
- For Go, cgo and a C compiler

Check the first two:

```console title="Terminal"
$ test -r /dev/kvm -a -w /dev/kvm && echo "kvm ok"
kvm ok
$ unshare -Ur true && echo "user namespaces ok"
user namespaces ok
```

If `/dev/kvm` exists but is not accessible, add yourself to the `kvm` group with `sudo usermod -aG kvm $USER`, then log out and back in. The [compatibility matrix](/nestlet/compatibility) lists the other hosts.

## Install the SDK

TypeScript needs Node.js 24 or later. Python needs 3.11 or later. Go needs 1.26 or later.

```sh title="Terminal" tab="TypeScript"
npm install nestlet
```

```sh title="Terminal" tab="Python"
pip install nestlet
```

```sh title="Terminal" tab="Go"
go mod init example
go get github.com/Luqueee/nestlet/sdks/go/src
```

Before 1.0, a minor release can break compatibility, so pin the version you install; the [changelog](/nestlet/changelog) lists what changed.

## Install the binaries

The installer downloads `nestlet` and `nestletd` from the latest release.

```sh title="Terminal" tab="Linux"
curl -fsSL https://github.com/tinfra-dev/nestlet/releases/latest/download/install.sh | sh
```

```sh title="Terminal" tab="macOS"
curl -fsSL https://github.com/tinfra-dev/nestlet/releases/latest/download/install.sh | sh
```

```powershell title="PowerShell" tab="Windows"
powershell -c "irm https://github.com/tinfra-dev/nestlet/releases/latest/download/install.ps1 | iex"
```

The script checks each archive against the release's SHA-256 and installs nothing if it does not match. On Linux and macOS the programs end up in `~/.local/bin`; if that is not on your `PATH`, the installer prints the `export` line to add. It also sets up shell completion for Bash, Zsh and Fish. To build from source instead, run `cargo build --locked -p nestlet-runtime --bins` in the repository.

To confirm that GitHub Actions built a release from the Nestlet repository, download the archive and verify its build provenance with the GitHub CLI. On macOS the file name ends in `-aarch64-macos.tar.gz`:

```sh title="Terminal"
# The latest release. To verify another one, set version=X.Y.Z instead.
version=$(curl -fsSLo /dev/null -w '%{url_effective}' https://github.com/tinfra-dev/nestlet/releases/latest)
version=${version##*/v}
f="nestlet-${version}-x86_64-linux-musl.tar.gz"
curl -fsSLO "https://github.com/tinfra-dev/nestlet/releases/download/v${version}/$f"
gh attestation verify "$f" --repo Luqueee/nestlet
```

Releases up to 0.7.9 are signed under the repository's previous owner. For later ones, use `--repo tinfra-dev/nestlet`.

## Set up the host on Linux

The Linux host uses the QEMU on your system. Install these packages from your distribution:

- QEMU, including `qemu-img`
- OVMF firmware (`edk2-ovmf` on Arch and Fedora, `ovmf` on Debian and Ubuntu)
- `mkfs.ext4`, from e2fsprogs
- passt, if machines need network access

Then set up a host that runs as your user, without sudo:

```sh title="Terminal"
nestlet daemon install --user
```

The command checks `/dev/kvm` and the packages above, downloads the guest kernel and disks into `~/.local/share/nestlet/guest/` and installs a systemd user service. systemd starts the host the first time you run a command. A failed check prints a `missing` line that names the package; install it and run the command again.

The user service stops when you log out. `nestlet daemon install --user --linger` keeps it running. Without systemd, run `nestlet daemon install --user --no-units` and keep `nestletd` running in a terminal.

`nestlet daemon install` without `--user` installs a system host instead. It runs as root, serves every user of the computer and asks for sudo. Read [the security notes on system hosts](/nestlet/security) before you choose it.

## Set up the host on macOS

You need an Apple Silicon Mac and host 0.7.3 or later. One Mac has been tested: an M5 running macOS 27.2.1. Intel Macs are not supported.

```console title="Terminal"
$ nestlet daemon install
nestlet daemon install (nestlet X.Y.Z)
ok       program and guest files verified
ok       host running, and at each login: /Users/you/Library/LaunchAgents/dev.nestlet.nestletd.plist
ok       socket, NESTLET_SOCKET for the SDKs: /Users/you/.local/state/nestlet/run/host.sock
nestlet daemon install done: `nestlet run -it alpine /bin/sh`
```

The host registers a launch agent that starts it now and at each login. SDKs reach it through the socket it prints. Machines run ARM64 images only, and several features are missing; see [Linux services on a Mac](/nestlet/guides/macos).

## Set up the host on Windows

You need Windows x86-64 with the Windows Hypervisor Platform turned on, and host 0.7.4 or later. It has been tested on Windows Server 2025 build 26100 in a virtual machine. Windows 11 and physical computers are not tested.

Open a new terminal after the installer, so that `nestlet` is on your `PATH`:

```powershell title="PowerShell"
nestlet daemon install
```

The installer puts the programs, QEMU and the guest files in `%LOCALAPPDATA%\nestlet`. `daemon install` starts the host, sets it to start at each sign-in and prints its named pipe, which the TypeScript SDK reads from `NESTLET_SOCKET`. Neither step needs administrator permission.

Turning on the Windows Hypervisor Platform does need it. When it is off, the command fails with: ``the Windows Hypervisor Platform is not enabled: run `Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform` in PowerShell as administrator, then restart Windows; if it is enabled already, turn on virtualization in the firmware settings``.

## Update

`nestlet update` installs a newer signed release and updates the host you had set up. It asks before it stops running machines. `--channel stable|dev` picks the channel. On macOS and Windows, version 0.7.4 and earlier do not have the command: run the installer once more, then `nestlet daemon install`.

SDK packages are updated with npm, pip or `go get`. See [versions](/nestlet/compatibility).

## Next steps

- [Your first machine](/nestlet/first-machine) with the CLI.
- [Run a command](/nestlet/guides/run-command) from TypeScript, Python or Go.
- [Network access](/nestlet/guides/networking) and [copying files](/nestlet/guides/files), which machines do not get or need by default.
- [Troubleshooting](/nestlet/troubleshooting) when a check fails.
