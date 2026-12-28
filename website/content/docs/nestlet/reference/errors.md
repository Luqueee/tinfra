---
title: Errors
description: Error types in each SDK, the error kinds and what the CLI exit code means.
group: Reference
order: 72
---

A failed operation raises a typed error with a `kind` that you can branch on. A command that exits with a nonzero code is not an error: you get its result.

## Error types

|            | Operation failed | Bad argument           | Runtime cannot start                     |
| ---------- | ---------------- | ---------------------- | ---------------------------------------- |
| TypeScript | `MachineError`   | `MachineConfigError`   | `HostSetupError`, `UnsupportedHostError` |
| Python     | `OperationError` | `ConfigError`          | `EngineError`                            |
| Go         | `*nestlet.Error` | `*nestlet.ConfigError` | `ErrUnsupportedHost`                     |

All Python errors derive from `NestletError`. A `MachineError` message reads `Machine <operation> failed: <kind> (gRPC <code>)`, and carries `operation`, `code`, `reason` and `metadata`.

## Kinds

| Kind                                                      | Meaning                                                      |
| --------------------------------------------------------- | ------------------------------------------------------------ |
| `invalid-argument`                                        | A value the host rejects                                     |
| `not-found`                                               | No machine, volume or snapshot by that name                  |
| `already-exists`                                          | The name is taken                                            |
| `failed-precondition`                                     | The machine is in the wrong state, for example stopped       |
| `resource-exhausted`                                      | Machine limit, concurrent pulls or guest processes exhausted |
| `deadline-exceeded`                                       | A timeout passed, including `exec`'s                         |
| `unavailable`                                             | The host or the guest does not answer                        |
| `unsupported-capability`                                  | This host cannot do it: network, snapshot, fork, build       |
| `network-unavailable`, `network-timeout`                  | The guest network did not come up                            |
| `address-in-use`, `bridge-not-approved`                   | A network request the host refuses                           |
| `volume-in-use`, `restart-unsupported`                    | Volume conflicts; a machine with volumes cannot restart      |
| `unsupported-for-image-machines`, `incompatible-snapshot` | The operation needs a system disk, or another snapshot       |
| `file-not-found`, `path-escape`, `file-too-large`         | Files API failures                                           |
| `image-*`, `registry-*`                                   | Image catalog and pull failures                              |
| `build-failed`, `commit-failed`                           | Image build or commit                                        |
| `internal`                                                | A host fault                                                 |

A build error can include unfiltered build output in its detail, so do not log it where secrets must not appear.

## Handle errors

```ts title="main.mts" tab="TypeScript" src="nestlet/errors/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/errors/main.py"

```

```go title="main.go" tab="Go" src="nestlet/errors/main.go"

```

## CLI exit codes

`nestlet run` and `nestlet exec` exit with the command's own code. A Nestlet failure prints a line starting `nestlet:` and exits 1.

## Related

- [Troubleshooting](/docs/nestlet/troubleshooting)
- [AI agents](/docs/nestlet/ai-agents#recover-from-errors)
