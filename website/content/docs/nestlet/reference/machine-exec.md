---
title: machine.exec()
description: Run a command as root inside a machine and collect its output and exit status.
group: SDKs
order: 41
languages: [typescript]
---

`machine.exec()` runs one command as root in a started machine and resolves with its output and exit status. It is the TypeScript method; Python calls it `exec` and Go `Exec`.

```ts
exec(command, options?): Promise<ExecResult>
```

## Parameters

`command`: `readonly string[] | string`. An array is the argument list, passed as is. A string runs through the guest's shell, which expands variables and wildcards: `'echo /etc/os-*'` prints `/etc/os-release`.

`options`: `ExecOptions`, optional.

| Option           | Type      | Description                                                                                 |
| ---------------- | --------- | ------------------------------------------------------------------------------------------- |
| `timeoutMs`      | `number?` | Longest the command may run, in milliseconds. Default 60 000 (also for 0), at most 600 000. |
| `maxOutputBytes` | `number?` | Most bytes kept from each of stdout and stderr. Default 64 KiB (also for 0), at most 1 MiB. |

```ts title="Running machine"
const result = await machine.exec(['uname', '-s'], { timeoutMs: 10_000 });

console.log(result.exitCode); // 0
```

## Returns

| Field              | Type         | Description                                                    |
| ------------------ | ------------ | -------------------------------------------------------------- |
| `stdout`, `stderr` | `Uint8Array` | The bytes the command wrote, up to the output limit.           |
| `exitCode`         | `number?`    | The exit status, set when the process exited on its own.       |
| `signal`           | `number?`    | The signal number, set when a signal ended the process.        |
| `stdoutTruncated`  | `boolean`    | True when stdout went over the limit and the rest was dropped. |
| `stderrTruncated`  | `boolean`    | The same for stderr.                                           |

## Errors

A nonzero exit or a signal resolves the promise. It rejects with `MachineError`, exported by `nestlet`, when the command runs past `timeoutMs` (`kind` is `deadline-exceeded`) or when the host or the connection to it fails.

## Check the exit status

Because a failed command still resolves, read `exitCode` before you use the output. A process killed by a signal has no exit code, so fall back to `signal`.

```ts title="Running machine"
const r = await machine.exec(['test', '-f', '/missing']);
if (r.exitCode !== 0) {
  console.error(r.signal ?? r.exitCode); // 1
}
```

Each `exec` has its own `/dev/shm`. SDK 0.9.0 and older with the embedded engine, and hosts 0.7.6 and older, lack `/proc/meminfo`, `/dev/shm`, `/dev/fd` and `/dev/pts` inside `exec`.

## Related

- [TypeScript guide](/docs/nestlet/typescript)
- [Run a command](/docs/nestlet/guides/run-command)
- [TypeScript API reference](/docs/nestlet/reference/typescript-api)
