# HTTP in a Nestlet OCI workspace

Run one typed HTTP test against the same executable either as a local process or in a Nestlet workspace. The example binds the service to `workspaces(nestlet(...))` from `@tinfra/workspaces`: the Nestlet runtime owns the workspace and Tinfra waits separately for `/health` before exposing the HTTP URL. Any other `WorkspaceRuntime` works the same way. Loading or planning the project starts no infrastructure. Nestlet mode never falls back to a local process.

## Prepare the inputs

Use [Nestlet `c6be347`](https://github.com/tinfra-dev/nestlet/tree/c6be3476f60900385165c168dabf807990f3e334). Build `cargo build --locked -p nestlet-runtime --bin nestlet-host` and follow [the runtime fixture instructions](https://github.com/tinfra-dev/nestlet/blob/c6be3476f60900385165c168dabf807990f3e334/docs/runtime/README.md#host-grpc-wire-contract) for the kernel, boot disk and initramfs with the matching static `nestlet-oci-prepare` helper. Supply a blank ext4 QCOW2 disk and a writable cache directory. KVM requires Linux x86-64, usable `/dev/kvm`, QEMU, `qemu-img` and `mkfs.ext4`.

Run `bash crates/nestlet-runtime/tests/fixtures/oci/build.sh "$fixture/oci"` from Nestlet, with `fixture` an existing absolute output directory and `oci` a new subdirectory. Verify `SHA256SUMS` from `oci/layout`. For the local run, extract `workload` from the first layer blob into `$fixture` (`tar -xf "$fixture/oci/layout/blobs/sha256/<layer-digest>" -C "$fixture" workload`; the manifest referenced by `index.json` lists that digest). Port 8080 must be free on Linux for this run.

For KVM only, `nestlet` 0.3.0 is an optional peer of `@tinfra/workspaces`; this repository already installs it. In your own project run `npm install nestlet@0.3.0`. The host must serve machines (`system`) with NAT enabled and offer the `tcp_forward` capability.

Create an input JSON file with absolute paths:

```json
{
  "executable": "/fixtures/nestlet-host",
  "backend": { "kind": "qemu" },
  "assets": {
    "kernel": "/fixtures/bzImage",
    "initramfs": "/fixtures/initramfs.cpio.gz",
    "bootImage": "/fixtures/base.qcow2",
    "blankDisk": "/fixtures/blank.qcow2",
    "cacheDir": "/fixtures/cache"
  },
  "images": {
    "http": "/fixtures/oci/layout"
  },
  "system": {
    "store": "/fixtures/store",
    "firmware": { "code": "/fixtures/OVMF_CODE.fd", "varsTemplate": "/fixtures/OVMF_VARS.fd" },
    "nat": true
  }
}
```

The `assets` object also accepts absolute paths for `qemu`, `qemuImg` and `mkfsExt4`. All inputs must be trusted and supplied up front. No CLI, descriptor file or Nestlet source checkout is used at runtime.

## Run

From the Tinfra root, run `bun install --frozen-lockfile && bun run build`, then `cd examples/oci-workspace-http`. Use Node 24 or 26 or newer. With the other mode's variable unset:

```sh
TINFRA_OCI_HTTP_WORKLOAD=/fixtures/workload node ../../packages/cli/dist/commands/bin.js test
TINFRA_NESTLET_INPUT=/fixtures/input.json node ../../packages/cli/dist/commands/bin.js --verbose test
TINFRA_NESTLET_INPUT=/fixtures/input.json bun parallel.ts
```

The last command starts two independent sessions, checks both HTTP endpoints, and verifies that releasing the first does not interrupt the second. Use a short local `TMPDIR` so its Unix socket paths fit the platform limit.

Use `--verbose` to see the cause of an input, launch or cleanup error. If workspace release cannot be confirmed, the client retains the private host and reports the workspace ID and control socket for diagnosis. Do not remove the private directory or force-stop the host until you have checked the workspaces. This example does not recover from a host crash or make untrusted workloads safe.
