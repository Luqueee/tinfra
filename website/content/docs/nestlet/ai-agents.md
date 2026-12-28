---
title: AI agents
seoTitle: 'Nestlet for AI Agents: Inspect, Run and Clean Up'
description: The steps an agent follows to decide whether Nestlet fits, pick a runtime, run a task and clean up.
group: AI agents
order: 30
---

Nestlet gives an agent a disposable Linux virtual machine on the computer it runs on: the agent starts one, runs commands in it, reads the results and destroys it. Follow the steps below in order. Stop at the first one that fails and report why.

## 1. Inspect the host

```sh title="Terminal"
uname -s -m
test -r /dev/kvm -a -w /dev/kvm && echo "kvm ok" || echo "no kvm"
unshare -Ur true 2>/dev/null && echo "userns ok" || echo "no userns"
node --version; python3 --version; go version
command -v nestlet && nestlet daemon status --user
```

## 2. Check compatibility

| `uname -s -m`                         | Result                                                        |
| ------------------------------------- | ------------------------------------------------------------- |
| `Linux x86_64`, `kvm ok`, `userns ok` | Embedded engine works                                         |
| `Linux x86_64` with a host answering  | Use the external host                                         |
| `Linux x86_64`, `no kvm`              | Stop. A virtual machine needs nested virtualization turned on |
| `Darwin arm64`                        | External host only, with fewer features                       |
| Windows x86-64                        | External host, TypeScript only                                |
| `Darwin x86_64`, `Linux aarch64`      | Unsupported. Stop                                             |

The guest has the host's architecture, so do not pick an image or a binary for another one. Full table: [compatibility](/docs/nestlet/compatibility).

## 3. Choose an SDK

Use the SDK of the project you are working in. The packages are `nestlet` on npm and PyPI, and the Go module `github.com/Luqueee/nestlet/sdks/go`, imported as `github.com/Luqueee/nestlet/sdks/go/src`. Without a project, use the CLI.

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

Before 1.0 a minor release can break the API, so pin the version you installed: use `npm install --save-exact nestlet` for TypeScript, or write `nestlet==X.Y.Z` with the number `pip show nestlet` prints into the Python project's requirements. Go records it in `go.mod`. The [changelog](/docs/nestlet/changelog) lists what changed.

## 4. Select the runtime

With Linux x86-64 and `/dev/kvm`, use the embedded engine: nothing else to install. Otherwise set `NESTLET_SOCKET` to the socket or pipe that `nestlet daemon install` printed (Go: call `nestlet.Dial(path)`). Details: [choose an SDK and runtime](/docs/nestlet/choose-sdk). Do not install a host or system packages without the user's permission.

## 5. Prepare the machine

Choose an image that already has the tools, such as `node:22-alpine` or `python:3.12-alpine`. Ask for NAT only when the task downloads something: a machine has no network by default. Upload the project with `machine.files` or `nestlet cp`.

## 6. Execute

This complete program runs a command with a timeout, fails on a nonzero exit and destroys the machine even on errors:

```ts title="main.mts" tab="TypeScript" src="nestlet/run-command/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/run-command/main.py"

```

```go title="main.go" tab="Go" src="nestlet/run-command/main.go"

```

Rules that matter:

- `exec` resolves for a nonzero exit. Check the exit code (`exitCode`, `exit_code`, `ExitCode`).
- Set a timeout. The default is 60 seconds and the maximum is 600.
- `exec` keeps 64 KiB of each stream by default and 1 MiB at most. Check the truncated flags, and use `spawn` for long or large output.
- The end of a command does not stop the machine. `destroy` does.

## 7. Collect results

Read files with `machine.files.read` (`Files().Read` in Go) before the machine is destroyed. Output you need must be read or printed by then.

## 8. Clean up

Use `await using`, `async with` or a deferred `Destroy`. With the CLI, use `--rm` or `nestlet rm -f NAME`: `nestlet run` without `--rm` leaves the machine running. Remove disk snapshots you created, since they stay until removed.

## Recover from errors

| Error                                        | What to do                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------- |
| `embedded runtime needs accessible /dev/kvm` | Tell the user to grant KVM access, or use an external host                |
| `resource-exhausted`                         | Run fewer machines at once; pull images one at a time                     |
| `deadline-exceeded`                          | Raise the timeout, or split the step                                      |
| `unsupported-capability`                     | The host cannot do that (network, snapshot, fork, build). Change the plan |
| `no host answers at ...` (CLI)               | No host is running. Ask before running `nestlet daemon install`           |

More in [errors](/docs/nestlet/reference/errors) and [troubleshooting](/docs/nestlet/troubleshooting).

## Common mistakes

- Inventing methods. The API is in the [TypeScript](/docs/nestlet/reference/typescript-api), [Python](/docs/nestlet/reference/python-api) and [Go](/docs/nestlet/reference/go-api) references. There is no `machine.run`, no `files.download` and no directory upload.
- Wrong imports. TypeScript and Python import from `nestlet`; Go imports `github.com/Luqueee/nestlet/sdks/go/src`.
- Assuming Docker behaviour. Nestlet is not a container runtime and has no Compose.
- Expecting `ENTRYPOINT` to run. The SDKs do not run it. `nestlet run IMAGE` with no command does.
- Assuming a network. Without NAT, downloads fail.
- Treating a fork or disk snapshot as a memory copy. Both restore files; processes do not come back.
- Mixing old hosts with new SDKs. Keep them current together.

## Agent skill

For CLI-based agents, the repository ships a skill (host 0.7.6 or later):

```sh title="Terminal"
npx skills add Luqueee/nestlet --skill nestlet
```

## Related

- [Coding agent workspace](/docs/nestlet/guides/coding-agent-workspace)
- [Security](/docs/nestlet/security)
- [Who destroys a machine](/docs/nestlet/concepts/ownership)
