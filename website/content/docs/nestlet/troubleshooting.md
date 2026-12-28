---
title: Troubleshooting
description: Exact error messages from Nestlet, their cause and the fix.
group: Reference
order: 73
---

Find the message you see below. Each entry gives its cause and the fix.

## KVM is not accessible

`embedded runtime needs accessible /dev/kvm`, in TypeScript wrapped as `Cannot start embedded Nestlet: ...`.

Your user cannot open `/dev/kvm`, or it does not exist. On a physical computer, turn on virtualization in the firmware. In a virtual machine, turn on nested virtualization. If the file exists, add yourself to the `kvm` group (or the group that owns it), then log in again.

## User namespaces

The embedded engine needs unprivileged user namespaces. Check with `unshare -Ur true`. Some distributions and container runtimes turn them off.

## Wrong system for the embedded engine

- `embedded runtime requires Linux x86-64`, or `Embedded Nestlet requires Linux x86-64; ...`
- `the embedded engine needs Linux x86-64; ...` (Python)
- `nestlet: embedded runtime requires Linux x86-64 and cgo; use Dial or DialTCP for an external host: ...` (Go)

On macOS and Windows install a [host](/docs/nestlet/installation). For Go on Linux, build with cgo enabled.

`this installation of nestlet has no embedded engine, which needs glibc 2.28 or later; ...`: your Linux is older, or the wheel was built without the engine. Use a host.

## No host answers

`nestlet: no host answers at <socket>: ...`

The CLI never starts a host. Run `nestlet daemon install --user`, or start `nestletd` in a terminal. Check with `nestlet daemon status --user` and `nestlet daemon logs --user`.

## Daemon install finds something missing

- `OVMF firmware not found: install the edk2-ovmf (Arch, Fedora) or ovmf (Debian, Ubuntu) package; ...`
- `warning  passt is not on PATH ...`: machines start, but NAT does not work until you install `passt`.

## Image problems

- `nestlet: the image does not exist or this host has no access to it`: check the name and tag.
- `machine failed to start` with `debian` or `ubuntu`: hosts 0.6.3 and older only boot Alpine-based images. Update.
- `the image has no valid nonempty default command`: pass a command.

## Command problems

- `nestlet: the guest rejected the process: its user, directory or environment`: the program does not exist, or an option came after the image. Put `run` options before the image: `nestlet run --network alpine`.
- `nestlet: machine is MACHINE_STATE_STOPPED`: start it with `nestlet start NAME`.
- `nestlet: no such machine: <name>`: `nestlet ps` lists machines.
- `wget: bad address '...'` inside the guest: the machine has no network. Add `--network` or NAT.
- `tty` prints "not a tty" under `exec -it`.

## Limits

- `machine capacity exhausted`: the host runs `max_machines` already.
- `your machine limit is reached: delete one first`: `max_machines_per_user` on a system host.
- `too many pulls in progress`: pull images two at a time or fewer.
- `the guest runs too many processes`: wait for processes to exit, or kill them.
- `machine name is in use`, or `nestlet: machine failed to start` for a duplicate `--name`: pick another name.
- `nestlet: machine <id> is running: stop it first or use rm -f`.

## Network

- `nat network is forbidden by this host: remove "nat": false from host.json`
- `nat network needs passt, which this host does not have: install the passt package`

## Windows

`the Windows Hypervisor Platform is not enabled: ...`: run `Enable-WindowsOptionalFeature -Online -FeatureName HypervisorPlatform` in PowerShell as administrator, then restart. If it is already enabled, turn on virtualization in the firmware.

## Still stuck

The embedded engine prints `nestletd:` lines on standard error. A host logs to journald (`nestlet daemon logs`), or to `~/.local/state/nestlet/nestletd.log` on macOS. Open an issue on [GitHub](https://github.com/Luqueee/nestlet/issues) with those lines.

## Related

- [Compatibility](/docs/nestlet/compatibility)
- [Errors](/docs/nestlet/reference/errors)
- [Configuration](/docs/nestlet/reference/configuration)
