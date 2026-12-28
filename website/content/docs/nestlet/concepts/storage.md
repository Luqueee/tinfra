---
title: What survives a machine
description: Compare volumes, disk snapshots, forks and memory snapshots, and see what each keeps.
group: Concepts
order: 62
---

Destroying a machine deletes its disk. To keep data, write it into a volume, save the disk as a snapshot, or copy it out with the files API before you destroy the machine.

[nestlet-demo:storage-lifecycle]

## What survives what

|                                | Machine disk writes         | Volume files                                | Running processes and memory |
| ------------------------------ | --------------------------- | ------------------------------------------- | ---------------------------- |
| Command ends                   | Kept                        | Kept                                        | The machine keeps running    |
| `stop` then `restart`          | Kept                        | Kept. A machine with volumes cannot restart | Lost                         |
| `destroy`                      | Deleted                     | Kept                                        | Deleted                      |
| Disk snapshot                  | Saved in the snapshot       | Not included                                | Not included                 |
| Fork                           | Copied into the new machine | `shared` or `copy`, your choice             | Not included                 |
| Memory snapshot (system disks) | Saved                       | Depends on the volume mode                  | Saved, for this host session |

## Volume, disk snapshot, fork or memory snapshot

- **Volume**: a host directory mounted into machines. Use it for data that must outlive them. [Guide](/docs/nestlet/guides/volumes).
- **Disk snapshot**: a named copy of a machine's disk. It survives restarts of the host and stays until you remove it. Machines started from it boot cold.
- **Fork**: a new machine booted from a copy of a running machine's disk, without keeping a named snapshot. [Guide](/docs/nestlet/guides/fork).
- **Memory snapshot**: disk and memory of a system-disk machine, continued with `restore`. It lasts only as long as the host or engine, and restored machines share machine ID, SSH keys and entropy state.

The snapshot store is not encrypted. Anything written to disk, including tokens, stays in the snapshot until you remove it.

## Try it

```ts title="main.mts" tab="TypeScript" src="nestlet/storage-lifecycle/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/storage-lifecycle/main.py"

```

```go title="main.go" tab="Go" src="nestlet/storage-lifecycle/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/storage-lifecycle/main.sh"

```

```text title="Output" src="nestlet/storage-lifecycle/output/main.mts.txt"

```

With the embedded engine, images and disk snapshots live in `~/.local/state/nestlet/sdk` (or `NESTLET_DATA_DIR`). Imported system disks, memory snapshots and managed volumes last until the client that made them closes.

## Related

- [Volumes](/docs/nestlet/guides/volumes)
- [Fork a machine](/docs/nestlet/guides/fork)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
