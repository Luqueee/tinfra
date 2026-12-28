---
title: CLI reference
description: Every nestlet 0.7.7 command with its flags, copied from the --help output of the release binary.
group: Reference
order: 70
languages: [cli]
---

This page is generated from the `--help` output of the `nestlet` binary in the [0.7.7 release](https://github.com/tinfra-dev/nestlet/releases/tag/v0.7.7). To get the command, follow [Installation](/nestlet/installation). The text comes from [help.rs](https://github.com/tinfra-dev/nestlet/blob/v0.7.7/crates/nestlet-runtime/src/cli/help.rs).

```text
NESTLET
Run and manage lightweight virtual machines.

MACHINES
  run         Start a machine
  exec        Run a command in a machine
  cp          Copy files with a machine
  ps, list    List machines and resource usage
  start       Start a stopped machine
  stop        Stop a machine
  rm          Remove a machine
  snapshot    Save the disk of a machine under a name
  snapshots   List or remove snapshots
  fork        Fork a machine
  volume      Manage shared volumes

SYSTEM
  daemon      Install and manage the local host
  update      Update Nestlet and its daemons
  completion  Generate shell completion
  help        Show this help

Use `nestlet <command> --help` for details.
Global options: --host SOCKET (before the command), --version

Examples:
  nestlet daemon install --user
  nestlet run alpine
  nestlet daemon status
```

## nestlet run

```text
Usage: nestlet run [-i|-t|-it] [--rm] [--name NAME] [--network]
  [--volume NAME:GUEST_PATH[:ro|rw,uid=N,gid=N]]... IMAGE [COMMAND [ARG...]]
       nestlet run [OPTIONS] --snapshot NAME [COMMAND [ARG...]]

--snapshot starts from a disk snapshot instead of an image.
A bare `nestlet run` opens an Alpine shell. Without --rm the machine stays
running.
Volumes default to read-write and guest owner 0:0; multiple machines may mount
one.
```

## nestlet exec

```text
Usage: nestlet exec [-i|-t|-it] MACHINE COMMAND [ARG...]
```

## nestlet cp

```text
Usage: nestlet cp [--exclude NAME]... SOURCE DEST

Copy a file or a directory between this computer and a running machine. One of
SOURCE and DEST is MACHINE:PATH, with an absolute PATH.
If DEST is a directory the copy goes inside it, otherwise it takes that name. A
SOURCE of . or ending in /. copies the contents of the directory.
--exclude NAME skips every file or directory of that name.
The image of the machine needs sh and tar.
```

## nestlet ps

```text
Usage: nestlet ps | list

Show name, status, image, uptime and guest CPU/memory consumption.
```

## nestlet start

```text
Usage: nestlet start MACHINE
```

## nestlet stop

```text
Usage: nestlet stop MACHINE
```

## nestlet rm

```text
Usage: nestlet rm [-f] MACHINE
```

## nestlet snapshot

```text
Usage: nestlet snapshot MACHINE NAME [--memory] [--volume-mode shared|copy]

Save the disk; start machines from it with `nestlet run --snapshot NAME`. It is
kept until removed.
--memory also saves the running processes of a machine without an image; that
snapshot lasts as long as the host.
Mounted volumes require shared (live directories) or copy (independent copies).
```

## nestlet snapshots

```text
Usage: nestlet snapshots
       nestlet snapshots rm NAME

Show name, kind, image, creation time and size, or remove a snapshot. Machines
started from it keep running.
```

## nestlet fork

```text
Usage: nestlet fork MACHINE [--name NAME] [--volume-mode shared|copy]

Mounted volumes require shared (live directories) or copy (independent copies).
```

## nestlet volume

```text
Usage: nestlet volume <create|open|rm> [OPTIONS]

Use `nestlet volume <command> --help` for details.
```

### nestlet volume create

```text
Usage: nestlet volume create NAME [--path DIR]

Register DIR or create a managed directory. Prints name, host path and mount
state.
```

### nestlet volume open

```text
Usage: nestlet volume open NAME

Print name, host path and mount state.
```

### nestlet volume rm

```text
Usage: nestlet volume rm NAME

Unregister the volume without deleting its directory.
```

## nestlet daemon

```text
Usage: nestlet daemon <install|status|start|stop|restart|logs> [OPTIONS]

Use `nestlet daemon <command> --help` for details.
```

### nestlet daemon install

```text
Usage: nestlet daemon install [--user] [--assets DIR] [--no-units] [--linger]

Install the host and guest assets. System scope is the default and requests sudo
after verifying the release.
  --user       Install for the current user without root
  --assets DIR Use guest assets from DIR instead of downloading
  --no-units   Do not install systemd units
  --linger     Keep the user service after logout (requires --user)
```

### nestlet daemon status

```text
Usage: nestlet daemon status [--user] [--verbose]

Show READY, RUNNING or STOPPED. --verbose includes socket and service states.
```

### nestlet daemon start

```text
Usage: nestlet daemon start [--user]

Start the socket for on-demand host activation.
```

### nestlet daemon stop

```text
Usage: nestlet daemon stop [--user]

Stop the socket and service. Running machines may be interrupted or destroyed.
```

### nestlet daemon restart

```text
Usage: nestlet daemon restart [--user]

Restart the socket and service. Running machines may be interrupted or
destroyed.
```

### nestlet daemon logs

```text
Usage: nestlet daemon logs [--user] [--follow]

Show the host journal. --follow streams new entries.
```

## nestlet update

```text
Usage: nestlet update [--channel stable|dev | --branch NAME] [--yes]

Install the newest signed version of nestlet, nestletd and the installed
daemons. A running daemon restarts, which stops its machines: the command asks
first, and --yes accepts.
--channel is remembered. dev also offers development versions; stable goes back
to the newest stable version.
--branch installs the newest build of a branch of the Nestlet repository,
without a release, and is remembered too. It needs a GitHub session: `gh auth
login` or GH_TOKEN.
```

## nestlet completion

```text
Usage: nestlet completion <bash|zsh|fish>

Print a shell completion script. See the installation documentation for
activation.
The script asks the host for machine names with `nestlet completion machines`.
```
