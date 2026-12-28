---
title: Copy files in and out
seoTitle: Copy Files Into and Out of a Linux VM | Nestlet
description: Write, upload and read files in a machine with the SDK files API, or copy directories with nestlet cp.
group: Guides
order: 12
---

Write bytes or upload a local file with `machine.files`, run your command, then read the result back. The CLI copies whole directories with `nestlet cp`. Nestlet moves files through its guest agent, so this works without a network.

## The program

```ts title="main.mts" tab="TypeScript" src="nestlet/files/main.mts"

```

```python title="main.py" tab="Python" src="nestlet/files/main.py"

```

```go title="main.go" tab="Go" src="nestlet/files/main.go"

```

```sh title="main.sh" tab="CLI" src="nestlet/files/main.sh"

```

Run it:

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

```text title="Output" src="nestlet/files/output/main.mts.txt"

```

## How the files API behaves

- Guest paths are absolute, and the parent directory must exist. Writing to a missing directory fails with `file-not-found`.
- A write is atomic. The default mode is `0644`; set it with `mode`.
- `upload` streams a local file from disk, so large files do not have to fit in your program's memory. `read` returns the whole file in memory.
- There is no download-to-disk call. Read the bytes and write them yourself.
- There is no directory copy in the SDK. Upload files one by one after `mkdir -p`, or pack them with `tar`, as above.

## nestlet cp

`nestlet cp` needs a host 0.7.6 or later, and `sh` and `tar` in the image. Write the side in the machine as `MACHINE:PATH`, with an absolute path.

```sh title="Terminal"
nestlet cp --exclude node_modules . box:/app
nestlet cp box:/app ./app-from-box
```

If the destination is a directory, the copy goes inside it under the source name; otherwise it takes the destination name. A source of `.` or ending in `/.` copies what the directory holds. Symbolic links are copied as links, and existing files are overwritten. A successful copy prints nothing.

## Alternatives

To share a live directory instead of copying, mount a [volume](/docs/nestlet/guides/volumes). Volumes are not available on macOS or Windows hosts.

## Related

- [Volumes](/docs/nestlet/guides/volumes)
- [Coding agent workspace](/docs/nestlet/guides/coding-agent-workspace)
- [Errors](/docs/nestlet/reference/errors)
