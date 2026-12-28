---
title: Choose an SDK and runtime
description: Pick the embedded engine or an installed host, and see how each SDK and the CLI decide which one to use.
group: Get started
order: 4
---

Use the embedded engine when your program runs on Linux x86-64 and its machines can end with it. Use an installed host when you want the CLI, when the program runs on macOS or Windows, or when machines must outlive the program that started them.

## Embedded engine or installed host

|                           | Embedded engine            | Installed host (`nestletd`)                                        |
| ------------------------- | -------------------------- | ------------------------------------------------------------------ |
| Install                   | Comes with the SDK package | `nestlet daemon install`                                           |
| Hosts                     | Linux x86-64               | Linux x86-64, Apple Silicon macOS, Windows x86-64                  |
| System packages           | None                       | QEMU, OVMF, e2fsprogs and passt on Linux                           |
| Machines end              | With your program          | When a client destroys them, stops renewing them or the host stops |
| Detached machines         | Refused                    | Supported                                                          |
| Shows in `nestlet ps`     | No                         | Yes                                                                |
| Image builds and `commit` | No                         | When `host.json` configures a build disk                           |

## How each SDK picks

The rules differ by language, so set the choice explicitly when it matters.

|                                                     | Chooses the host from                                                                                                 | Without one                                               |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| TypeScript `Machine`, `Image`, `Volume`, `Snapshot` | `NESTLET_SOCKET`                                                                                                      | Embedded engine, data in `NESTLET_DATA_DIR`               |
| TypeScript `createNestletClient()`                  | The `socketPath` option only. Reads no environment variable                                                           | Embedded engine                                           |
| Python `Machine.start`, `nestlet.connect()`         | `socket_path`, then `NESTLET_SOCKET`                                                                                  | Embedded engine, data in `data_dir` or `NESTLET_DATA_DIR` |
| Go `Start`, `Connect`                               | Never a host. Use `Dial(path)` for one                                                                                | Embedded engine. `Start` reads `NESTLET_DATA_DIR`         |
| CLI                                                 | `--host`, then `NESTLET_HOST`, then `/run/nestlet/host.sock` if it answers, then `$XDG_RUNTIME_DIR/nestlet/host.sock` | Fails. It never starts a host                             |

Paths must be absolute. A TypeScript program that sets both `NESTLET_SOCKET` and `NESTLET_DATA_DIR` fails with `MachineConfigError`. Python ignores `NESTLET_DATA_DIR` when a socket is selected, and rejects a `data_dir` argument.

No SDK looks for a socket on its own, and none falls back to a host when the engine fails.

## Which language

The three SDKs speak the same protocol and cover the same operations. Pick the language of your program. Differences that affect code:

|                 | TypeScript                 | Python                     | Go                           |
| --------------- | -------------------------- | -------------------------- | ---------------------------- |
| Start a machine | `Machine.start({ image })` | `Machine.start(image=...)` | `nestlet.Start(ctx, image)`  |
| Cleanup         | `await using`, `destroy()` | `async with`, `destroy()`  | `defer machine.Destroy(ctx)` |
| Exec timeout    | `timeoutMs`                | `timeout` in seconds       | `TimeoutMs`                  |
| Cancellation    | `signal` on `spawn`        | Cancel the task            | `context.Context`            |
| Errors          | `MachineError`             | `OperationError`           | `*nestlet.Error`             |
| Windows host    | Yes                        | No                         | No                           |

Use the CLI for shell scripts and one-off machines. It does not publish ports and has no CPU or memory options.

## Next steps

- [TypeScript](/docs/nestlet/typescript), [Python](/docs/nestlet/python), [Go](/docs/nestlet/go)
- [Compatibility](/docs/nestlet/compatibility)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
