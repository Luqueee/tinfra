---
title: Configuration
description: Environment variables, host.json settings and the paths the engine and the host use.
group: Reference
order: 71
---

The SDKs are configured with options and two environment variables. An installed host reads one optional `host.json`. You need neither to run the embedded engine on Linux.

## Environment variables

| Variable           | Read by               | Effect                                                                    |
| ------------------ | --------------------- | ------------------------------------------------------------------------- |
| `NESTLET_SOCKET`   | TypeScript and Python | Absolute path of a host socket or Windows pipe. Selects the external host |
| `NESTLET_DATA_DIR` | All three SDKs        | Data directory of the embedded engine                                     |
| `NESTLET_HOST`     | CLI                   | Host socket, unless `--host` is given                                     |
| `NESTLET_CONFIG`   | `nestletd`            | Path of the host's `host.json`                                            |
| `NESTLET_ENGINE`   | `nestletd`            | Engine directory, same as `--engine`                                      |

The Go SDK never reads `NESTLET_SOCKET`; call `nestlet.Dial` instead. In TypeScript, setting both `NESTLET_SOCKET` and `NESTLET_DATA_DIR` throws `MachineConfigError`, and `createNestletClient` reads neither. See [choose an SDK and runtime](/docs/nestlet/choose-sdk) for the precedence.

## SDK client options

| TypeScript `createNestletClient` | Python `nestlet.connect` | Effect                                            |
| -------------------------------- | ------------------------ | ------------------------------------------------- |
| `socketPath`                     | `socket_path`            | Use a host                                        |
| `dataDir`                        | `data_dir`               | Embedded data directory                           |
| `imageCacheLimitMiB`             | `image_cache_limit_mib`  | Size of the pulled image cache, 20 GiB by default |

The embedded data directory is `~/.local/state/nestlet/sdk`, or `$XDG_STATE_HOME/nestlet/sdk`.

## host.json

The host reads `NESTLET_CONFIG`, else `$XDG_CONFIG_HOME/nestlet/host.json` (`~/.config` when unset), else it runs on defaults. A system host reads only `/etc/nestlet/host.json`, owned by root. The file is a JSON object of at most 64 KiB, and unknown fields are rejected.

| Field                              | Default                              | Effect                                                   |
| ---------------------------------- | ------------------------------------ | -------------------------------------------------------- |
| `socket`                           | `$XDG_RUNTIME_DIR/nestlet/host.sock` | Where the host listens                                   |
| `max_machines`                     | 4                                    | Machines running at once, 1 to 64                        |
| `max_machines_per_user`            | unset                                | Per-user limit on a system host                          |
| `lease_ms`                         | 3000                                 | How long a machine outlives a lost owner, 1000 to 300000 |
| `nat`                              | `true`                               | `false` forbids NAT                                      |
| `passt`                            | found on `PATH`                      | Path of `passt`                                          |
| `bridges`, `default_bridge`        | none                                 | Host bridges machines may use                            |
| `registries`                       | Docker Hub, anonymous                | A list replaces it; `[]` turns pulling off               |
| `max_archive_bytes`                | 16 GiB                               | Largest image archive                                    |
| `build`                            | unset                                | Enables image builds; needs `disk_id`                    |
| `store`                            | `$XDG_STATE_HOME/nestlet/store`      | Images, snapshots, volumes, kept machines                |
| `cache_dir`                        | `$XDG_STATE_HOME/nestlet/cache`      | Guest image cache                                        |
| `firmware`, `mkfs_ext4`, `backend` | found on the system                  | Override tool locations                                  |
| `foreground_guest_statistics`      | `false`                              | Guest CPU and memory statistics for image commands       |

Restart the host after editing it: `nestlet daemon restart --user`.

## macOS and Windows paths

|          | macOS                                  | Windows                            |
| -------- | -------------------------------------- | ---------------------------------- |
| Socket   | `~/.local/state/nestlet/run/host.sock` | `\\.\pipe\nestlet-<SID>`           |
| Settings | `~/.config/nestlet/host.json`          | `%LOCALAPPDATA%\nestlet\host.json` |

## Machine defaults

A machine has 1 CPU and 512 MiB of memory unless you ask for more, and no network. The machine's disk, image included, is a 16 GiB sparse disk. Starting waits up to 120 seconds by default.

## Related

- [Installation](/docs/nestlet/installation)
- [Troubleshooting](/docs/nestlet/troubleshooting)
- [Security](/docs/nestlet/security)
