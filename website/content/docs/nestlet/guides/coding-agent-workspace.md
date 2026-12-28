---
title: A workspace for a coding agent
seoTitle: A Disposable Linux Workspace for Coding Agents | Nestlet
description: Create a machine, copy a project in, install, build and test it, fetch the result and destroy the machine.
group: AI agents
order: 31
---

Give an agent its own machine for a task: start it from an image with the project's tools, upload the project, run the install, build and test steps with timeouts, read the artifact back and destroy the machine. The agent's commands never run on your computer.

[nestlet-demo:coding-workspace]

## Requirements

- Linux x86-64 with `/dev/kvm`, or an [installed host](/docs/nestlet/installation)
- NAT, so that `npm` can download packages. See [network reach](/docs/nestlet/guides/networking#what-a-machine-can-reach)
- An SDK, or the CLI with host 0.7.6 or later for `nestlet cp`

## The sample project

The program uploads a small project with one dependency, a build script and a test. These are its files:

```json title="sample/package.json" src="nestlet/coding-workspace/sample/package.json"

```

```js title="sample/src/durations.js" src="nestlet/coding-workspace/sample/src/durations.js"

```

```js title="sample/test/durations.test.js" src="nestlet/coding-workspace/sample/test/durations.test.js"

```

```js title="sample/build.js" src="nestlet/coding-workspace/sample/build.js"

```

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/coding-workspace/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/coding-workspace/main.py"

```

```go title="main.go" tab="Go" src="nestlet/coding-workspace/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/coding-workspace/main.sh"

```

Put the program next to the `sample/` directory and run it:

```sh title="Terminal" tab="TypeScript"
node main.mts
```

```sh title="Terminal" tab="Python"
python main.py
```

```sh title="Terminal" tab="Go"
go run main.go
```

```sh title="Terminal" tab="CLI"
sh main.sh
```

```text title="Output" src="nestlet/coding-workspace/output/main.mts.txt"

```

It also writes `durations.json` in the current directory.

## What happened

Each step runs with a 300 second timeout and 256 KiB of output per stream, and a nonzero exit throws with the captured output, so an agent can read the error and retry. Files go up one by one because the SDK has no directory copy and a parent directory must exist. The CLI version uses `nestlet cp` for the whole directory.

## Before you give an agent access

A separate kernel limits what code in the guest can do to your computer, but a machine is not a secure sandbox for untrusted code. NAT lets the guest reach your local network. Do not put credentials in the machine unless the task needs them, and remember that a disk snapshot keeps whatever was on the disk. See [security](/docs/nestlet/security).

To skip `npm install` on every task, install once, take a disk snapshot and start later machines from it. [Storage](/docs/nestlet/concepts/storage) shows the difference between snapshots and forks.

## Agent skill

The repository ships a skill that teaches a coding agent the CLI workflow: create a machine, copy the project, run tests, fetch results and delete the machine. It needs a host 0.7.6 or later.

```sh title="Terminal"
npx skills add Luqueee/nestlet --skill nestlet
```

Its source is [skills/nestlet/SKILL.md](https://github.com/Luqueee/nestlet/blob/main/skills/nestlet/SKILL.md).

## Related

- [AI agents](/docs/nestlet/ai-agents)
- [Copy files](/docs/nestlet/guides/files)
- [Security](/docs/nestlet/security)
