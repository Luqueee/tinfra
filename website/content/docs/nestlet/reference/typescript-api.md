---
title: TypeScript API reference
description: Every export of the nestlet npm package 0.9.1, with signatures, defaults and error types, taken from its type declarations.
group: SDKs
order: 42
languages: [typescript]
---

This page is generated from the type declarations published in `nestlet@0.9.1`. For a walkthrough, start with the [TypeScript SDK guide](/nestlet/typescript).

The package has three entry points. `nestlet` is the main one. `nestlet/machines` exports 52 of the same names for code that only drives machines on a running host. `nestlet/grpc` is the raw protocol client.

## Entry points

### createNestletClient

Source: [index.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/index.ts)

Creates a lazy client. Without a socket it owns an embedded runtime, started on first use.

```ts
declare function createNestletClient(options?: NestletClientOptions): NestletClient;
```

### Image

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts), [facade/image.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/image.ts)

The host's verified local OCI image catalog. Handles are host-scoped; `Machine.start` boots one.

```ts
declare const Image: {
  /** Streams an OCI layout tar into the catalog, optionally tagging it. */
  load: (path: string, options?: LoadImageOptions) => Promise<Image>;
  /** Writes the image to a new file at `path`; never overwrites. */
  save: (image: Image | string, path: string, options?: ImageOptions) => Promise<void>;
  /** Fetches an image from a registry the host permits; see `MachineClient.pullImage`. */
  pull: (reference: string, options?: PullImageOptions) => Promise<Image>;
  list: () => Promise<readonly Image[]>;
  inspect: (image: Image | string) => Promise<ImageDetail>;
  tag: (image: Image | string, tag: string) => Promise<Image>;
  remove: (image: Image | string) => Promise<RemoveReport>;
  prune: () => Promise<PruneReport>;
  /**
   * A build plan from a local image: an `Image` handle (its digest is pinned) or a tag or digest
   * string. Steps are immutable and do no I/O until `.build(tag, options)`, which needs
   * `negotiate().build`; the base must already be in the catalog.
   */
  from: (base: Image | string) => ImagePlan;
  /** Builds from the Dockerfile at `path`; the context defaults to its directory. */
  dockerfile: (path: string, options?: DockerfileOptions) => DockerfilePlan;
};

interface Image {
  readonly kind: 'image';
  /** Identity of the host that issued this handle. */
  readonly hostId: string;
  /** "sha256:<hex>" of the image manifest. */
  readonly digest: string;
  /** Local tags that point at this image; empty for an untagged image. */
  readonly tags: readonly string[];
  /** Sum of the manifest's config and layer sizes. */
  readonly sizeBytes: bigint;
  /** Operating system the image runs on, from its config. */
  readonly os: string;
  /** CPU architecture the image runs on, from its config. */
  readonly architecture: string;
  /** Zero when the config records no creation time. */
  readonly createdAt: Date | undefined;
}
```

### Machine

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts), [model/core.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/core.ts)

Machines on the local managed host, or the host named by `NESTLET_SOCKET`.

```ts
declare const Machine: {
  /** Starts a machine from a system disk or a catalog image, with optional lease ownership. */
  create: (options: CreateMachineOptions) => Promise<Machine>;
  /** Renews a lease created by this client or another client of the same host. */
  renewLease: (id: string) => Promise<number | undefined>;
  /** Releases a machine created by this client or another client of the same host. */
  delete: (id: string) => Promise<void>;
  /** Nothing starts until `.start()`. */
  builder: (name?: string) => MachineBuilder;
  /**
   * Boots a system disk (a handle or id string), a local image (an `Image` handle, which pins
   * its digest, or `{ image: 'tag-or-digest' }`) or a disk snapshot (`{ snapshot }`). Image machines take directory mounts and NAT,
   * but not bridge networking.
   */
  start(
    source: SystemDisk | Image | ImageReference | SnapshotReference | string,
    options?: StartOptions,
  ): Promise<Machine>;
  /** `source` is a machine or the id or name of a running machine on the host. */
  fork: (source: Machine | string, options?: ForkOptions) => Promise<Machine>;
  /** Continues a snapshot taken with `{ memory: true }`. */
  restore: (snapshot: Snapshot | string, options?: RestoreOptions) => Promise<Machine>;
};

interface Machine extends AsyncDisposable {
  /** Assigned by the host. */
  readonly id: string;
  readonly name?: string;
  /** The last state the host reported. */
  readonly state: MachineState;
  /** The volumes mounted while it runs; empty once it has stopped. */
  readonly mounts: readonly MachineMount[];
  /** The guest's IPv4 address without prefix; set only while the last observation is `configured`. */
  readonly ip: string | undefined;
  /** The last observation of the guest's network; absent for a machine without one. */
  readonly network: MachineNetwork | undefined;
  /**
   * Where the host published the forward requested with `forward(port)`: a loopback endpoint, as
   * last reported; absent without a forward and once the machine is not running. It never means
   * the service in the guest is ready.
   */
  readonly forward: MachineForward | undefined;
  /** Digest of the image the machine booted; absent for a system-disk machine. */
  readonly imageDigest?: string;
  /** Set only on a machine made by `restore`. A restored machine cannot be sealed. */
  readonly restored?: RestoreReport;
  /**
   * Stops keeping the machine alive and leaves it for reclamation. An embedded runtime also
   * releases its machines when its client closes.
   */
  abandon(): void;
  /** Starts the primary workload. */
  startWorkload(options: WorkloadOptions): Promise<WorkloadStatus>;
  /** Reads the primary workload status from the host. */
  workload(): Promise<WorkloadStatus | undefined>;
  /** Extends a lease-owned machine's host-enforced lease. */
  renewLease(): Promise<number | undefined>;
  /**
   * Starts an interactive process in the running machine and resolves once the guest has started
   * it; see `ProcessOptions` for its directory, user and terminal. Ending, cancelling or killing it
   * kills it; a machine that stops, restarts or is destroyed ends it. A host or guest without the
   * capability fails with kind `unsupported-capability`.
   */
  spawn(argv: readonly string[], options?: ProcessOptions): Promise<MachineProcess>;
  /** Returns a machine as the host last observed it. */
  refresh(): Promise<void>;
  /** Runs one command as guest root and returns when it ends or a bound is hit. */
  exec(command: readonly string[] | string, options?: ExecOptions): Promise<ExecResult>;
  /** Powers the guest off gracefully and keeps the machine's disk under the host. */
  stop(): Promise<void>;
  /** Gracefully shuts down and publishes the machine's overlay as a new generation. */
  seal(diskId: string): Promise<SystemDisk>;
  /** Stops the machine if needed and discards everything it owns. Idempotent. */
  destroy(): Promise<void>;
  /**
   * Boot a STOPPED machine again from the disks it kept: a cold boot, so memory and processes
   * are gone and the disk is as the guest left it. The machine keeps its id and name. Only a
   * machine that never had a volume can restart (FAILED_PRECONDITION otherwise).
   * A failed boot leaves the machine STOPPED with its disks, ready for another try.
   */
  restart(options?: RestartOptions): Promise<void>;
  readonly files: MachineFiles;
  /**
   * Cold boots a new machine from a consistent view of a running machine's disk. Never copies
   * RAM or processes, never publishes a disk or snapshot, and leaves the source running.
   * Replay rules are those of CreateMachine.
   */
  fork(options?: ForkOptions): Promise<Machine>;
  /**
   * Saves a running machine's disk under a name and keeps the machine running. The snapshot stays
   * until it is removed, and a builder's `snapshot` starts machines from it. With `memory` it also
   * saves the memory, for `restore`, and lives for the host session only.
   */
  snapshot(name: string, options?: SnapshotOptions): Promise<Snapshot>;
  /**
   * Publishes the filesystem of a running image machine as a new local image: one layer over
   * the image the machine booted, holding what it added, changed and deleted, taken from one
   * crash-consistent view of its disk (the guest is told to sync and its CPUs pause while the
   * disk file is copied). The machine keeps running and its state is unchanged. Nothing is
   * tagged unless the whole commit succeeds. The layer is computed in the isolated build VM.
   *   FAILED_PRECONDITION "unsupported capability: commit ..." when the host has no build VM;
   *   FAILED_PRECONDITION when the machine is not running or does not run an image (a system
   *   disk machine is sealed, not committed); INVALID_ARGUMENT for a bad tag; NOT_FOUND for an
   *   unknown machine; ABORTED when the layer computation fails; DEADLINE_EXCEEDED on timeout;
   *   RESOURCE_EXHAUSTED when storage runs out.
   */
  commit(tag: string, options?: ImageOptions): Promise<Image>;
}
```

### Network

Source: [machine/network.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/network.ts)

Network plans. Addressing is requested at start and validated by the host. No plan is chosen
by default: a machine without one has no network.

```ts
declare const Network: {
  /**
   * A NIC on an administrator-approved host bridge. The host creates one TAP per running
   * machine, enslaves it to the bridge and never creates the bridge or touches its uplink.
   */
  bridge(name?: string): {
    dhcp(): NetworkPlan;
    static(options: StaticIpv4): NetworkPlan;
  };
  /**
   * Explicit user-mode NAT: the guest reaches the outside, nothing reaches the guest. It is
   * never a fallback and is only offered when NegotiateCapabilities.nat_network is true.
   */
  nat: () => NetworkPlan;
};
```

### Snapshot

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts), [facade/snapshot.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/snapshot.ts)

```ts
declare const Snapshot: {
  /** The caller's snapshots: those of disks, and those with memory of this session. */
  list: () => Promise<readonly Snapshot[]>;
  open: (snapshot: Snapshot | string) => Promise<Snapshot>;
  remove: (snapshot: Snapshot | string) => Promise<Snapshot>;
};

interface Snapshot {
  readonly kind: 'snapshot';
  /** Name given by the caller; unique among the caller's snapshots of both kinds. */
  readonly name: string;
  /** ID of the machine the snapshot was taken from. */
  readonly sourceMachineId: string;
  /** The sealed generation the source was started from; empty for any other source. */
  readonly diskId?: string;
  /** Virtual CPUs of the source machine. */
  readonly cpus: number;
  /** Memory of the source machine, in MiB. */
  readonly memoryMiB: number;
  /**
   * What a restore must find unchanged on the host: backend, machine type, CPU, versions. Empty
   * for a disk snapshot, which starts with a cold boot.
   */
  readonly compatibility: Readonly<Record<string, string>>;
  /**
   * Whether guest memory is included: RestoreSnapshot starts machines from a snapshot with memory,
   * and CreateMachine from one without. The files are private to the host user, but memory and
   * disk can both contain credentials.
   */
  readonly containsMemory: boolean;
  /** Issued by the host when the snapshot is taken; never reused. */
  readonly id: string;
  /** When the snapshot was taken. */
  readonly createdAt: Date;
  /**
   * Space the snapshot's own files take on the host, in bytes. The disk of the image that a disk
   * snapshot shares with others is not counted.
   */
  readonly sizeBytes: number;
  /** Digest of the image the source runs; empty for a system disk machine. */
  readonly imageDigest?: string;
  /** The reference that image was started by; empty for a system disk machine. */
  readonly imageReference?: string;
}
```

### SystemDisk

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts), [facade/system_disk.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/system_disk.ts)

```ts
declare const SystemDisk: {
  open: (id: string) => Promise<SystemDisk>;
};

interface SystemDisk {
  readonly kind: 'system-disk';
  /** Generation ID, unique in the host's store. */
  readonly id: string;
  /** Empty for an imported base. */
  readonly parentId?: string;
  /** sha256 of the whole backing chain, lowercase hex. */
  readonly digest: string;
}
```

### Volume

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts), [facade/volume.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/volume.ts)

```ts
declare const Volume: {
  create: (name: string, options?: VolumeOptions) => Promise<Volume>;
  open: (volume: Volume | string) => Promise<Volume>;
  remove: (volume: Volume | string) => Promise<Volume>;
};

interface Volume {
  readonly kind: 'volume';
  /** Unique name on the host, as given to CreateVolume. */
  readonly name: string;
  /** Some running machine currently mounts the volume. */
  readonly mounted: boolean;
  /** Issued by the host when the volume is created; never reused. */
  readonly id: string;
  /** Directory on the host that the volume serves: the supplied path, or the managed one. */
  readonly path: string;
}
```

## Errors

### HostSetupError

Source: [host/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/host/errors.ts)

The embedded runtime cannot start or its required artifacts are unavailable.

```ts
declare class HostSetupError extends Error {
  constructor(message: string, options?: ErrorOptions);
}
```

### InvalidReferenceError

Source: [machine/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/errors.ts)

A reference to an image, disk, machine, volume or snapshot has the wrong kind or is malformed.
Thrown before any request is sent.

```ts
declare class InvalidReferenceError extends MachineConfigError {}
```

### MachineConfigError

Source: [machine/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/errors.ts)

The caller's input is invalid. Thrown before any request is sent.

```ts
declare class MachineConfigError extends Error {
  readonly field: string;
  constructor(field: string, reason: string);
}
```

### MachineError

Source: [machine/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/errors.ts)

The host refused or failed a machine operation. The host's own diagnostic is never exposed,
except for `buildImage` and `commitMachine`, whose `detail` is the host's diagnostics: Dockerfile
line errors, the failing step or layer computation and its bounded output. That text is not sanitized and can contain secrets.
For `network-timeout`, `detail` is the guest's reason, such as
`duplicate address`, bounded and with control characters replaced.
`property` names the host property that changed when `kind` is `incompatible-snapshot`.
`reason` and `metadata` carry the host's structured ErrorInfo; metadata can include caller input.

```ts
declare class MachineError extends Error {
  readonly operation: string;
  readonly code: number;
  readonly kind: MachineFailureKind;
  readonly property?: string;
  readonly detail?: string;
  readonly reason: string | undefined;
  readonly metadata: Readonly<Record<string, string>>;
  constructor(operation: string, code: number, refined?: Refinement, detail?: string);
}
```

### MachineFailureKind

Source: [machine/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/errors.ts)

```ts
type MachineFailureKind =
  | 'invalid-argument'
  | 'not-found'
  | 'already-exists'
  | 'failed-precondition'
  | 'resource-exhausted'
  | 'deadline-exceeded'
  | 'unavailable'
  | 'incompatible-snapshot'
  | 'volume-in-use'
  | 'network-unavailable'
  | 'network-timeout'
  | 'address-in-use'
  | 'bridge-not-approved'
  | 'unsupported-for-image-machines'
  | 'restart-unsupported'
  | 'image-verification-failed'
  | 'image-in-use'
  | 'registry-not-permitted'
  | 'registry-denied'
  | 'image-not-found-in-registry'
  | 'file-not-found'
  | 'path-escape'
  | 'file-too-large'
  | 'unsupported-capability'
  | 'build-failed'
  | 'build-context-invalid'
  | 'commit-failed'
  | 'internal';
```

### UnsupportedHostError

Source: [machine/errors.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/errors.ts)

The host runs without the `system` configuration and does not serve machines.

```ts
declare class UnsupportedHostError extends Error {
  constructor();
}
```

## Types

### BuildCapabilities

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

What the host reports about builds.

```ts
type BuildCapabilities = Pick<HostCapabilities, 'build' | 'buildNetworks' | 'maxContextBytes'>;
```

### BuildClient

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

The image build operation of `MachineClient`.

```ts
interface BuildClient {
  /**
   * Builds an image from a Dockerfile and a packed context inside an isolated build VM of the
   * host. Needs `negotiate().build`; bases come from the local catalog, never from a registry.
   * `MachineError.detail` carries the host's build diagnostics. Not retried.
   */
  buildImage(request: BuildRequest): Promise<BuiltImage>;
}
```

### BuildOptions

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

```ts
interface BuildOptions {
  /**
   * The build context directory. Default: the Dockerfile's directory for a Dockerfile build.
   * Required when a fluent plan has `copy` steps; a plan without them sends an empty context.
   */
  readonly context?: string;
  /**
   * `.dockerignore`-style patterns, applied after those of a `.dockerignore` file at the context
   * root, if there is one. Blank lines and `#` comments are skipped; `*`, `?`, `**`, a trailing
   * `/` (directories only), a leading `/` (anchored) and `!` (negation, last match wins).
   */
  readonly ignore?: readonly string[];
  /** A name from `negotiate().buildNetworks`. Absent: the build has no network. */
  readonly network?: string;
  /** `false` runs every step even when an identical one was built before. Default `true`. */
  readonly cache?: boolean;
  /** Positive integer milliseconds; absent selects the host default. */
  readonly timeoutMs?: number;
  /** Aborting cancels the build on the host. */
  readonly signal?: AbortSignal;
}
```

### BuildRequest

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

```ts
interface BuildRequest extends BuildOptions {
  /** Local tag to publish (`name:tag`). */
  readonly tag: string;
  /** The Dockerfile text. */
  readonly dockerfile: string;
}
```

### BuiltImage

Source: [facade/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/build.ts)

The image a build produced and how the build went.

```ts
interface BuiltImage {
  /** The network mode applied: "none" or the approved network's name. */
  readonly network: string;
  /** How many steps the build reused from its cache. */
  readonly cachedSteps: number;
  /** How many steps the build ran or reused, cached ones included. */
  readonly totalSteps: number;
  readonly kind: 'image';
  /** Identity of the host that issued this handle. */
  readonly hostId: string;
  /** "sha256:<hex>" of the image manifest. */
  readonly digest: string;
  /** Local tags that point at this image; empty for an untagged image. */
  readonly tags: readonly string[];
  /** Sum of the manifest's config and layer sizes. */
  readonly sizeBytes: bigint;
  /** Operating system the image runs on, from its config. */
  readonly os: string;
  /** CPU architecture the image runs on, from its config. */
  readonly architecture: string;
  /** Zero when the config records no creation time. */
  readonly createdAt: Date | undefined;
}
```

### ByteSize

Exported from `nestlet/machines`. Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

Bytes as a number or bigint, or a string like `"512MiB"` or `"2GB"` (`B`, `KB`..`TB`, `KiB`..`TiB`).

```ts
type ByteSize = number | bigint | string;
```

### CreateMachineOptions

Source: [model/workload.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/workload.ts)

Machine creation fields accepted by the host. Exactly one image or disk source is required.

```ts
interface CreateMachineOptions {
  readonly requestId?: string;
  readonly name?: string;
  readonly diskId?: string;
  readonly image?: {
    readonly hostId?: string;
    readonly reference: string;
  };
  /** The name of a disk snapshot to start from instead of `diskId` or `image`. */
  readonly snapshot?: string;
  readonly cpus?: number;
  readonly memoryMib?: number;
  readonly network?: NetworkInput;
  readonly mounts?: readonly {
    readonly volume?: string;
    readonly volumeId?: string;
    readonly path: string;
    readonly readOnly?: boolean;
    readonly guestUid?: number;
    readonly guestGid?: number;
  }[];
  readonly startTimeoutMs?: number;
  readonly networkTimeoutMs?: number;
  readonly guestTcpPort?: number;
  readonly lease?: boolean;
  /**
   * The host keeps the machine until it is deleted (`destroy`, `deleteMachine`); closing the client or
   * abandoning the handle leaves it running. When the host stops, an image machine without volumes or a
   * bridge keeps its disks and the next host lists it as stopped. Cannot be combined with `lease`.
   */
  readonly detached?: boolean;
}
```

### DockerfileOptions

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

```ts
interface DockerfileOptions {
  /** Default build context; `build` options override it. Default: the Dockerfile's directory. */
  readonly context?: string;
}
```

### DockerfilePlan

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

```ts
interface DockerfilePlan {
  build(tag: string, options?: BuildOptions): Promise<BuiltImage>;
}
```

### ExecOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface ExecOptions {
  /** Zero selects the host default. */
  readonly timeoutMs?: number;
  /** Per-stream cap; zero selects the host default. Excess is dropped and reported. */
  readonly maxOutputBytes?: number;
}
```

### ExecResult

Source: [facade/exec.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/exec.ts)

How a command ended and what it wrote.

```ts
interface ExecResult {
  /** Standard output, up to the request's per-stream cap. */
  readonly stdout: Uint8Array;
  /** Standard error, up to the request's per-stream cap. */
  readonly stderr: Uint8Array;
  /** True when standard output went over the cap and the excess was dropped. */
  readonly stdoutTruncated: boolean;
  /** True when standard error went over the cap and the excess was dropped. */
  readonly stderrTruncated: boolean;
  /** Exit status, set when the process exited by itself. */
  readonly exitCode?: number;
  /** Number of the signal that ended the process, set when a signal did. */
  readonly signal?: number;
}
```

### FileCapabilities

Source: [model/files.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/files.ts)

What the host reports about file transfer: `MachineFiles` can be used up to `maxFileBytes`.

```ts
type FileCapabilities = Pick<HostCapabilities, 'files' | 'maxFileBytes'>;
```

### FileReadOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface FileReadOptions {
  /** Zero selects the host default; above the host's maximum is INVALID_ARGUMENT. */
  readonly maxBytes?: number;
}
```

### FileWriteOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface FileWriteOptions {
  /** Permission bits; zero means 0644. */
  readonly mode?: number;
}
```

### FileWriteResult

Source: [facade/files.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/files.ts)

What a file write stored.

```ts
interface FileWriteResult {
  /** Number of bytes stored. */
  readonly sizeBytes: number;
}
```

### ForkOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface ForkOptions {
  /** Optional name of the child; the child never inherits the source's name. */
  readonly name?: string;
  /** Zero inherits the source's CPU count. */
  readonly cpus?: number;
  /** Zero inherits the source's memory. */
  readonly memoryMiB?: number;
  /** Like the member above but as a size; not combinable with it. */
  readonly memory?: ByteSize;
  /**
   * Absent means no network. The source's network is never inherited and a source attached
   * to a bridge is rejected with FAILED_PRECONDITION.
   */
  readonly network?: NetworkInput;
  /**
   * What the child does with the source's directory mounts: `'shared'` mounts the same live
   * directories, `'copy'` gives it independent copies. Required when the source has mounts.
   */
  readonly volumeMode?: VolumeCheckpointMode;
}
```

### HostCapabilities

Source: [facade/capabilities.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/capabilities.ts)

What the host reports it can do.

```ts
interface HostCapabilities {
  /** Machines can be booted from sealed system disks (GetDisk, CreateMachine, SealMachine). */
  readonly systemDisks: boolean;
  /** Machines can be attached to an approved host bridge; see `bridges`. */
  readonly bridgeNetwork: boolean;
  /** Bridges the administrator approved. Empty when bridge networking is off. */
  readonly bridges: readonly string[];
  /** A running machine's disk can be captured live, so ForkMachine is available. */
  readonly liveDiskCapture: boolean;
  /**
   * A running machine's memory can be saved and restored, so memory snapshots and
   * RestoreSnapshot are available. Implies live_disk_capture.
   */
  readonly memoryCheckpoint: boolean;
  /** CreateVolume and mounts in CreateMachine are available. */
  readonly volumes: boolean;
  /** The image catalog RPCs are available. */
  readonly images: boolean;
  /** Identity of this host's catalog; image handles carry it. */
  readonly hostId: string;
  /** Largest archive LoadImage accepts, in bytes. Zero when images are unavailable. */
  readonly maxArchiveBytes: bigint;
  /**
   * Upper bound, in milliseconds, between the loss of a machine's owner (its `OwnMachine` stream
   * ending or the connection going silent) and the host starting to destroy the running or
   * stopped machine; it also bounds how long a new machine waits for its first owner.
   */
  readonly machineLeaseMs: number;
  /** PullImage is available. */
  readonly imagePull: boolean;
  /** Registries a pull may contact, as references name them. */
  readonly registries: readonly string[];
  /** DownloadMachineFile and UploadMachineFile are available. */
  readonly files: boolean;
  /** Largest file DownloadMachineFile and UploadMachineFile move, in bytes. Zero when files are unavailable. */
  readonly maxFileBytes: number;
  /** BuildImage is available. */
  readonly build: boolean;
  /** Networks a build may ask for, besides none. */
  readonly buildNetworks: readonly string[];
  /** Largest build context BuildImage accepts, in bytes. Zero when builds are unavailable. */
  readonly maxContextBytes: number;
  /** PublishMachineImage is available (it needs the build VM). */
  readonly commit: boolean;
  /** The bridge a network without a name selects; empty when none is configured. */
  readonly defaultBridge?: string;
  /** Explicit user-mode NAT is available. */
  readonly natNetwork: boolean;
  /** CreateMachineRequest.guest_tcp_port is available: user-mode NAT with host loopback forwards. */
  readonly tcpForward: boolean;
  /**
   * RunMachineProcess is available. It also needs the machine's guest to run foreground
   * processes in the machine's process root, which a guest that lacks it refuses as
   * `unsupported_capability` naming `guest_foreground` (or `foreground`).
   */
  readonly machineProcess: boolean;
  /** CreateSnapshot can take a disk snapshot, and CreateMachine starts machines from one. */
  readonly diskSnapshots: boolean;
}
```

### ImageDetail

Source: [facade/image.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/image.ts)

An image with its layers and its config.

```ts
interface ImageDetail {
  /** The image this detail describes. */
  readonly image: Image;
  /** The layers of the image, in manifest order. */
  readonly layers: readonly ImageLayer[];
  /** The image config as JSON; it is never executed. */
  readonly config: unknown;
}
```

### ImageLayer

Source: [facade/image.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/image.ts)

One layer of an image.

```ts
interface ImageLayer {
  /** Digest of the layer blob. */
  readonly digest: string;
  /** Size of the layer blob, in bytes. */
  readonly sizeBytes: bigint;
  /** Media type of the layer blob. */
  readonly mediaType: string;
}
```

### ImageOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface ImageOptions {
  /** Aborting cancels the call. */
  readonly signal?: AbortSignal;
}
```

### ImagePlan

Source: [model/build.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/build.ts)

An immutable build plan; nothing is read or sent until `build`.

```ts
interface ImagePlan {
  /** A string runs through the shell, an array is the exec form. */
  run(command: string | readonly string[]): ImagePlan;
  env(vars: Readonly<Record<string, string>>): ImagePlan;
  /** An absolute path. */
  workdir(path: string): ImagePlan;
  /** `source` is relative to the build context; `destination` is absolute or relative to `workdir`. */
  copy(source: string, destination: string): ImagePlan;
  build(tag: string, options?: BuildOptions): Promise<BuiltImage>;
}
```

### ImageReference

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts)

A local image named by tag or digest, as `Machine.start({ image: 'app:latest' })`. A bare
string given to `Machine.start` is always a system disk id.

```ts
interface ImageReference {
  readonly image: string;
}
```

### LoadImageOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface LoadImageOptions {
  /** Optional tag to apply once the image is verified. */
  readonly tag?: string;
  /** Aborting cancels the call. */
  readonly signal?: AbortSignal;
}
```

### MachineBuilder

Source: [machine/builder.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/builder.ts)

Boots a machine from a sealed system disk, a local image or a disk snapshot: exactly one.

```ts
interface MachineBuilder {
  /** The sealed disk to boot, from `openDisk` or `seal`, or its id. */
  system(disk: SystemDisk | string): MachineBuilder;
  /** Virtual CPUs of the machine; absent defaults to 1, or to the snapshot's. An explicit zero is INVALID_ARGUMENT. */
  cpus(cpus: number): MachineBuilder;
  /** Guest memory in MiB; absent defaults to 512, or to the snapshot's. An explicit zero is INVALID_ARGUMENT. */
  memoryMiB(memoryMiB: number): MachineBuilder;
  /** Like `memoryMiB` but as a size, rounded up to whole MiB. */
  memory(size: ByteSize): MachineBuilder;
  /** Absent means no network. */
  network(plan: NetworkInput): MachineBuilder;
  /**
   * Mounts a directory volume at a guest path; any number of machines can mount one volume at
   * once. Read-write unless `readOnly`; the guest sees the files owned by `guestUid` and
   * `guestGid` (default 0:0). The host validates the path, the overlap and the access.
   */
  mount(volume: Volume | string, path: string, options?: MountOptions): MachineBuilder;
  /**
   * Boot a catalog image instead of a system disk. The
   * machine pins the image's digest until it is destroyed. No bridge network (`nat` is allowed), and the
   * machine cannot be sealed or snapshotted with its memory. Image commands are never run.
   */
  image(image: Image | string): MachineBuilder;
  /**
   * Boot from a snapshot taken without `memory`, or its name. The machine has a disk of its own, and
   * removing the snapshot leaves it running.
   */
  snapshot(snapshot: Snapshot | string): MachineBuilder;
  /**
   * How long start waits for the guest to confirm its network when one was requested.
   * Zero selects the host default (30 s). On expiry the start fails with DEADLINE_EXCEEDED
   * "network not configured: <detail>" and the machine is torn down; no other address, port
   * forward or network is substituted.
   */
  networkTimeoutMs(networkTimeoutMs: number): MachineBuilder;
  /**
   * Publish this guest TCP port (1 to 65535) on a loopback endpoint of the host; zero means no
   * forward. Needs `nat` (INVALID_ARGUMENT without it or with a bridge `network`) and
   * NegotiateCapabilities.tcp_forward (otherwise FAILED_PRECONDITION, reason
   * `unsupported_capability`, metadata `capability`=tcp_forward). The host binds 127.0.0.1 only and
   * picks the host port before QEMU starts without reserving it: if the VM cannot bind it the
   * start fails with the VM's diagnostic, the machine is torn down and no endpoint is reported.
   * More forwards can be added later as further fields.
   */
  forward(forward: number): MachineBuilder;
  /** Retries once after a lost connection; the host replays the original machine. */
  start(): Promise<Machine>;
}
```

### MachineClient

Source: [model/client.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/client.ts)

```ts
interface MachineClient extends BuildClient {
  /** Imports an independent QCOW2 into this embedded runtime without modifying the source. */
  importSystemDisk(source: SystemDiskSource): Promise<SystemDisk>;
  /** Starts a machine from a system disk or a catalog image, with optional lease ownership. */
  createMachine(options: CreateMachineOptions): Promise<Machine>;
  /** Renews a lease by ID, including one created by another client. */
  renewMachineLease(id: string): Promise<number | undefined>;
  /** Releases a machine by ID, including one created by another client. */
  deleteMachine(id: string): Promise<void>;
  /** Observes a machine by id without owning it; `not_found` when no machine has that id. */
  open(id: string): Promise<MachineObserver>;
  negotiate(): Promise<HostCapabilities>;
  /** Resolves a system disk generation in the host's store. */
  openDisk(id: string): Promise<SystemDisk>;
  /**
   * Boots a machine from a sealed disk on a fresh private overlay. A repeated request_id with
   * identical input returns the original machine; with different input, ALREADY_EXISTS.
   */
  builder(name?: string): MachineBuilder;
  /** Lists the machines of the host, in machine_id order, one page at a time. */
  listMachines(): Promise<readonly MachineReply[]>;
  /**
   * Cold boots a new machine from a consistent view of a running machine's disk. Never copies
   * RAM or processes, never publishes a disk or snapshot, and leaves the source running.
   * Replay rules are those of CreateMachine.
   */
  fork(source: Machine | string, options?: ForkOptions): Promise<Machine>;
  /**
   * Saves a running machine's disk under a name and keeps the machine running. The snapshot stays
   * until it is removed, and a builder's `snapshot` starts machines from it. With `memory` it also
   * saves the memory, for `restore`, and lives for the host session only.
   */
  snapshot(source: Machine | string, name: string, options?: SnapshotOptions): Promise<Snapshot>;
  /** Lists the snapshots of the host, in id order. */
  listSnapshots(): Promise<readonly Snapshot[]>;
  /** Resolves a snapshot by name, optionally pinned to the id it was issued for. */
  openSnapshot(snapshot: Snapshot | string): Promise<Snapshot>;
  /** Deletes the snapshot. Machines already started or restored from it keep running. */
  removeSnapshot(snapshot: Snapshot | string): Promise<Snapshot>;
  /**
   * Starts a new machine from the disk and memory of a snapshot taken with `memory`. Never falls
   * back to a cold boot.
   */
  restore(snapshot: Snapshot | string, options?: RestoreOptions): Promise<Machine>;
  /**
   * Registers a host directory under `name`, or creates a managed one when no `path` is given;
   * the returned volume reports the directory's path. ALREADY_EXISTS for a taken name; the host
   * rejects paths the caller cannot access.
   */
  createVolume(name: string, options?: VolumeOptions): Promise<Volume>;
  /** Resolves a volume by name, optionally pinned to the id it was issued for. */
  openVolume(volume: Volume | string): Promise<Volume>;
  /** Removes the registration; the directory and its contents are never deleted. FAILED_PRECONDITION "volume in use" while mounted. */
  removeVolume(volume: Volume | string): Promise<Volume>;
  /** Streams the OCI layout tar at `path` into the host's catalog, where it is verified. Needs `negotiate().images`; not retried after a lost connection. */
  loadImage(path: string, options?: LoadImageOptions): Promise<Image>;
  /** Writes the image as an OCI layout tar to a new file at `path`, atomically. An existing path is never overwritten and a failed save leaves no file. */
  saveImage(image: Image | string, path: string, options?: ImageOptions): Promise<void>;
  /** Lists the images in the host's catalog. */
  listImages(): Promise<readonly Image[]>;
  /** Returns an image with its layers and config. */
  inspectImage(image: Image | string): Promise<ImageDetail>;
  /** Points a tag at the image; a moved tag leaves the old content in place. */
  tagImage(image: Image | string, tag: string): Promise<Image>;
  /**
   * A tag reference only removes that tag. A digest reference deletes the content and every tag
   * on it, unless a machine uses it: FAILED_PRECONDITION "image in use: <reference>".
   */
  removeImage(image: Image | string): Promise<RemoveReport>;
  /**
   * Download an image from a registry the host's policy names, verify every digest and add
   * it to the catalog under its reference as a tag (none for a reference by digest).
   */
  pullImage(reference: string, options?: PullImageOptions): Promise<Image>;
  /** Deletes untagged, unused images and reports what was freed. */
  pruneImages(): Promise<PruneReport>;
  /**
   * Publishes the filesystem of a running image machine as a new local image: one layer over
   * the image the machine booted, holding what it added, changed and deleted, taken from one
   * crash-consistent view of its disk (the guest is told to sync and its CPUs pause while the
   * disk file is copied). The machine keeps running and its state is unchanged. Nothing is
   * tagged unless the whole commit succeeds. The layer is computed in the isolated build VM.
   *   FAILED_PRECONDITION "unsupported capability: commit ..." when the host has no build VM;
   *   FAILED_PRECONDITION when the machine is not running or does not run an image (a system
   *   disk machine is sealed, not committed); INVALID_ARGUMENT for a bad tag; NOT_FOUND for an
   *   unknown machine; ABORTED when the layer computation fails; DEADLINE_EXCEEDED on timeout;
   *   RESOURCE_EXHAUSTED when storage runs out.
   */
  commitMachine(machine: Machine | string, tag: string, options?: ImageOptions): Promise<Image>;
}
```

### MachineFiles

Source: [machine/api.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/api.ts)

```ts
interface MachineFiles {
  /** Reads the whole file into memory. */
  read(path: string, options?: FileReadOptions): Promise<Uint8Array>;
  /** Creates the file or atomically replaces it; the parent directory must exist. A string is UTF-8. A link at the final component is refused. */
  write(
    path: string,
    data: Uint8Array | string,
    options?: FileWriteOptions,
  ): Promise<FileWriteResult>;
  /** Streams the local regular file `localPath` (never a link, directory or pipe) to `remotePath` like `write`. A file that changes size while it is sent aborts the upload and leaves nothing. The only operation that reads a caller-selected local path. */
  upload(
    localPath: string,
    remotePath: string,
    options?: FileWriteOptions,
  ): Promise<FileWriteResult>;
}
```

### MachineForward

Source: [facade/network.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/network.ts)

Where a forward is published: always the host's IPv4 loopback address. The endpoint is
allocated before the machine starts and only reported once the VM has started with it; it
says nothing about whether a service in the guest is ready.

```ts
interface MachineForward {
  /** Host address the forward listens on: "127.0.0.1". */
  readonly address: string;
  /** Host port allocated for the forward. */
  readonly port: number;
  /** The guest port it reaches. */
  readonly guestPort: number;
}
```

### MachineMount

Source: [facade/volume.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/volume.ts)

A volume mounted in a machine at a guest path.

```ts
interface MachineMount {
  /** Name of the volume to mount, in the format of CreateVolumeRequest.name. */
  readonly volume: string;
  /** Absolute, normalized guest path with no traversal; mounts of one machine never overlap. */
  readonly path: string;
  /** Presence is required: false mounts read-write, true read-only. The host always reports it. */
  readonly readOnly: boolean;
  /** Owner the guest sees on the mounted files. Absent is 0; the host always reports it. */
  readonly guestUid: number;
  /** Group the guest sees on the mounted files. Absent is 0; the host always reports it. */
  readonly guestGid: number;
}
```

### MachineNetwork

Source: [facade/network.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/network.ts)

The latest guest observation of a machine's network. Address, prefix, gateway and DNS are set
only when the state is `configured`; in every other state they are absent, never the old
values. A confirmed address says nothing about whether a service on it is ready.

```ts
interface MachineNetwork {
  /** Where the guest's address configuration stands. */
  readonly state: NetworkState;
  /** The requested mode: "dhcp", "static" or "nat". */
  readonly mode: 'dhcp' | 'static' | 'nat';
  /** IPv4 address without prefix; empty unless CONFIGURED. */
  readonly address?: string;
  /** Prefix length of `address`; absent unless CONFIGURED. */
  readonly prefix?: number;
  /** IPv4 gateway; empty unless CONFIGURED. */
  readonly gateway?: string;
  /** IPv4 resolvers; empty unless CONFIGURED. */
  readonly dns: readonly string[];
  /** MAC of the guest NIC, always known. */
  readonly mac: string;
  /** Short reason when the state is not CONFIGURED (for example "duplicate address"). */
  readonly detail?: string;
  /**
   * When the host last heard from the guest; absent when it has not heard from it (the machine is
   * not running or the guest has not been observed yet).
   */
  readonly observedAt: Date | undefined;
}
```

### MachineObserver

Source: [model/core.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/core.ts)

A read-only view of a machine by id. It owns nothing: closing the client or reading it never changes the machine.

```ts
interface MachineObserver {
  readonly id: string;
  readonly name?: string;
  /** The state the host reported at the last `refresh`. */
  readonly state: MachineState;
  readonly mounts: readonly MachineMount[];
  /** The guest's IPv4 address without prefix; set only while the last observation is `configured`. */
  readonly ip: string | undefined;
  readonly network: MachineNetwork | undefined;
  /** The forward published at the last `refresh`; absent once the machine is not running. */
  readonly forward: MachineForward | undefined;
  /** Digest of the image the machine booted; absent for a system-disk machine. */
  readonly imageDigest?: string;
  /** Reads the primary workload status from the host. */
  workload(): Promise<WorkloadStatus | undefined>;
  /** Runs a process in the machine, as `Machine.spawn` does; it owns nothing, so another client can enter a machine this way. */
  spawn(argv: readonly string[], options?: ProcessOptions): Promise<MachineProcess>;
  /** Asks the host again. A machine that is gone fails with `not_found`. */
  refresh(): Promise<void>;
}
```

### MachineProcess

Source: [model/process.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/process.ts)

One process of a running machine. Its lifetime is its stream: `kill()`, an abort, closing the
client, and stopping, restarting or destroying the machine end it. Read `stdout` and `stderr`
together: a stream nobody reads holds the other back once about 1 MiB of it is queued.

```ts
interface MachineProcess extends AsyncDisposable {
  /** Set only when started with `stdin: true`. */
  readonly stdin: ProcessInput | undefined;
  readonly stdout: AsyncIterable<Uint8Array>;
  /** Empty with a terminal. */
  readonly stderr: AsyncIterable<Uint8Array>;
  /** Only with a terminal. */
  resize(size: TerminalSize): Promise<void>;
  /** Settles when the process ends; rejects when the stream fails or is killed. */
  readonly exited: Promise<ProcessExit>;
  /** Ends the process: the guest kills it when its stream goes away. */
  kill(): void;
}
```

### MachineState

Source: [facade/machine.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/machine.ts)

The last state the host reported for a machine.

```ts
type MachineState = 'running' | 'stopped' | 'destroyed' | 'cleanup-failed';
```

### MountOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

How one volume is mounted.

```ts
interface MountOptions {
  /** Mount read-only; default read-write. */
  readonly readOnly?: boolean;
  /** Owner the guest sees on the files; default 0. */
  readonly guestUid?: number;
  /** Group the guest sees on the files; default 0. */
  readonly guestGid?: number;
}
```

### NestletClient

Source: [model/client.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/client.ts)

```ts
interface NestletClient {
  /** Machines booted from system disks. Nothing connects until the first call. */
  readonly machines: MachineClient;
  close(): Promise<void>;
}
```

### NestletClientOptions

Source: [model/core.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/core.ts)

A socket to an external host. Without one, the client owns an embedded runtime, to which the
other options apply.

```ts
interface NestletClientOptions {
  readonly socketPath?: string;
  /**
   * Directory that keeps images for later runs, private to the user and shared by any number of
   * clients. Default: `nestlet/sdk` in the user's state directory. A relative path is resolved
   * against the current directory.
   */
  readonly dataDir?: string;
  /**
   * MiB that images may take before pulled ones are evicted, least recently used first.
   * Default 20480.
   */
  readonly imageCacheLimitMiB?: number;
}
```

### NetworkInput

Source: [machine/plans.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/plans.ts)

A plan, or 'dhcp': the default bridge with DHCP, never NAT.

```ts
type NetworkInput = NetworkPlan | 'dhcp';
```

### NetworkPlan

Source: [machine/plans.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/plans.ts)

A network attachment plan from `Network`. Describes the attachment; nothing happens until
start, and the addressing is only requested: `Machine.network` reports what the guest confirmed.

```ts
type NetworkPlan =
  | {
      readonly kind: 'network-plan';
      readonly mode: 'dhcp';
      readonly bridge?: string;
    }
  | {
      readonly kind: 'network-plan';
      readonly mode: 'static';
      readonly bridge?: string;
      readonly address: string;
      readonly gateway: string;
      readonly dns: readonly string[];
    }
  | {
      readonly kind: 'network-plan';
      readonly mode: 'nat';
    };
```

### NetworkState

Source: [facade/network.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/network.ts)

`configuring`: no address yet. `configured`: the guest confirmed one. `lost`: it had one and
lost it. `unknown`: the guest cannot be asked.

```ts
type NetworkState = 'configuring' | 'configured' | 'lost' | 'unknown';
```

### ProcessExit

Source: [model/process.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/process.ts)

How a process ended: one of the two is set.

```ts
interface ProcessExit {
  readonly code: number | undefined;
  /** The number of the signal that ended it. */
  readonly signal: number | undefined;
}
```

### ProcessInput

Source: [model/process.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/process.ts)

```ts
interface ProcessInput {
  /** Resolves once the guest can take more. */
  write(data: Uint8Array | string): Promise<void>;
  /** Ends the input; with a terminal this sends end-of-file (`^D`). */
  end(): Promise<void>;
}
```

### ProcessOptions

Source: [model/process.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/process.ts)

```ts
interface ProcessOptions {
  /**
   * Runs the image's `Entrypoint` followed by its `Cmd`, as `imageDefault` does for the primary
   * workload. Pass an empty `argv` to `spawn` with it: the host refuses both together, a system-disk
   * machine, and an image without a valid nonempty command.
   */
  readonly imageDefault?: boolean;
  /**
   * Environment variables added to the machine's base: the image config's `Env` for an image
   * machine, only a default `PATH` for a system-disk machine. A name given here replaces the base
   * value. Nothing is inherited from the agent or the caller.
   */
  readonly env?: Readonly<Record<string, string>>;
  /**
   * Absolute working directory in the machine's process root. Defaults to the image's working
   * directory for an image machine and `/` for a system-disk machine.
   */
  readonly cwd?: string;
  /**
   * `name[:group]`, each a name or a number, resolved by the guest in its own `/etc/passwd` and
   * `/etc/group`; an unknown name fails the start. Defaults to the image's user for an image
   * machine and root for a system-disk machine. It selects the identity only: it is not a
   * sandbox, and root and numeric ids are valid choices.
   */
  readonly user?: string;
  /** Whether the process takes input: `stdin` is set only then. Default `false`. */
  readonly stdin?: boolean;
  /** Runs the process on a pseudo-terminal; its stderr comes through `stdout`. */
  readonly terminal?: TerminalSize;
  /** Aborting kills the process, as `kill()` does. */
  readonly signal?: AbortSignal;
}
```

### PruneReport

Source: [facade/image.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/image.ts)

What an image prune deleted.

```ts
interface PruneReport {
  /** Digests of the images that were deleted. */
  readonly removedDigests: readonly string[];
  /** Bytes the deletion freed on the host. */
  readonly reclaimedBytes: bigint;
}
```

### PullImageOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface PullImageOptions {
  /** `linux/<arch>`; the host runs only its own architecture. Absent selects it. */
  readonly platform?: string;
  /** Aborting cancels the call. */
  readonly signal?: AbortSignal;
}
```

### RemoveReport

Source: [facade/image.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/image.ts)

What an image removal deleted.

```ts
interface RemoveReport {
  /** The image that was removed or untagged. */
  readonly image: Image;
  /** False when only a tag was removed. */
  readonly contentDeleted: boolean;
}
```

### RestartOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface RestartOptions {
  /** Zero selects the host default. */
  readonly startTimeoutMs?: number;
  /** Aborting cancels the call. */
  readonly signal?: AbortSignal;
}
```

### RestoreOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface RestoreOptions {
  /** Optional name of the new machine; unique among live machines. */
  readonly name?: string;
  /** Bounds the boot of the restored machine; absent selects the host default. */
  readonly startTimeoutMs?: number;
}
```

### RestoreReport

Source: [facade/snapshot.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/snapshot.ts)

A machine restored from a snapshot and what it still shares with its source.

```ts
interface RestoreReport {
  /** True only when the guest confirmed that its clock was set to the host's current time. */
  readonly clockRefreshed: boolean;
  /**
   * Identity attributes the restored machine still shares with the source and with other
   * restores of the same snapshot, for example machine-id, ssh-host-keys, hostname,
   * entropy and boot-id. Only guest-confirmed changes are ever left out.
   */
  readonly sharedIdentity: readonly string[];
}
```

### SnapshotOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

```ts
interface SnapshotOptions {
  /**
   * Also saves the memory, so that `restore` continues the machine where it was. Default false:
   * only the disk. Not available for a machine that runs an image.
   */
  readonly memory?: boolean;
  /** Bounds the pause, disk capture and memory save; absent selects the host default. */
  readonly timeoutMs?: number;
  /**
   * What a snapshot with memory does with the machine's directory mounts: `'shared'` keeps
   * referring to the same live directories, `'copy'` takes independent copies. Required then when
   * the machine has mounts. A disk snapshot never contains them and takes no mode.
   */
  readonly volumeMode?: VolumeCheckpointMode;
}
```

### SnapshotReference

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts)

A disk snapshot, or its name, as `Machine.start({ snapshot: 'ready' })`.

```ts
interface SnapshotReference {
  readonly snapshot: Snapshot | string;
}
```

### StartOptions

Source: [entry.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/entry.ts)

What `Machine.start` accepts; the same defaults and checks as the builder.

```ts
interface StartOptions {
  readonly name?: string;
  /** Default 1, or what the snapshot's source had. */
  readonly cpus?: number;
  /** Bytes or a size string like `"2GB"`; default 512 MiB, or what the snapshot's source had. */
  readonly memory?: ByteSize;
  readonly network?: NetworkInput;
  /** Wait for the guest's network, at most 600000 ms; 0 selects the host default of 30 s. */
  readonly networkTimeoutMs?: number;
  /** Publishes this guest TCP port (1 to 65535) on a host loopback endpoint; needs `Network.nat()`. */
  readonly forward?: number;
  /** Directory volumes to mount; `readOnly` and the guest owner are as in `MachineBuilder.mount`. */
  readonly mounts?: readonly ({
    readonly volume: Volume | string;
    readonly path: string;
  } & MountOptions)[];
}
```

### StaticIpv4

Source: [machine/plans.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/plans.ts)

The guest applies this configuration without DHCP.

```ts
interface StaticIpv4 {
  /** IPv4 address in CIDR form, a usable host address of its subnet (prefix 1..=30). */
  readonly address: string;
  /** IPv4 gateway, on the address's subnet and different from it. */
  readonly gateway: string;
  /** IPv4 resolvers, at most three. */
  readonly dns?: readonly string[];
}
```

### SystemDiskSource

Source: [model/client.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/client.ts)

```ts
interface SystemDiskSource {
  readonly path: string;
  readonly id: string;
  readonly role: string;
}
```

### TerminalSize

Source: [model/process.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/process.ts)

A terminal size.

```ts
interface TerminalSize {
  readonly rows: number;
  readonly cols: number;
}
```

### VolumeCheckpointMode

Source: [facade/volume.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/facade/volume.ts)

How a snapshot or fork treats the directories its machine has mounted.

```ts
type VolumeCheckpointMode = 'shared' | 'copy';
```

### VolumeOptions

Source: [machine/options.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/machine/options.ts)

Options of `createVolume`.

```ts
interface VolumeOptions {
  /**
   * Absolute host directory to register; the host checks it against the caller's own access.
   * Absent creates a managed directory, whose path the returned volume reports.
   */
  readonly path?: string;
}
```

### WorkloadOptions

Source: [model/workload.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/workload.ts)

The generated protocol carries these workload fields without SDK-side policy.

```ts
interface WorkloadOptions {
  readonly requestId?: string;
  readonly imageDefault?: boolean;
  readonly argv?: readonly string[];
  readonly env?: readonly {
    readonly key: string;
    readonly value: string;
  }[];
  readonly cwd?: string;
  readonly user?: string;
  readonly releaseOnExit?: boolean;
}
```

### WorkloadStatus

Source: [model/workload.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/model/workload.ts)

```ts
interface WorkloadStatus {
  readonly state: 'starting' | 'running' | 'exited' | 'failed';
  readonly exit?: {
    readonly code?: number;
    readonly signal?: number;
  };
  readonly failure?: string;
  readonly cleanupFailure?: string;
  readonly releaseOnExit: boolean;
}
```

## nestlet/grpc

`createMachineGrpcClient` returns a [Connect](https://connectrpc.com/) client of the host's machine service over its Unix socket. The entry point also exports 196 generated Protocol Buffers messages, enums and schemas. Source: [grpc.ts](https://github.com/tinfra-dev/nestlet/blob/sdks/typescript/v0.9.1/sdks/typescript/src/grpc.ts)

```ts
declare function createMachineGrpcClient(socketPath: string): Client<typeof MachineService>;
```
