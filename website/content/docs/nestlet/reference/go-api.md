---
title: Go API reference
description: Every exported identifier of the Nestlet Go SDK 0.9.1, with signatures, doc comments and error values, taken from the module.
group: SDKs
order: 51
languages: [go]
---

This page is generated from the module `github.com/Luqueee/nestlet/sdks/go@v0.9.1`. The package is `github.com/Luqueee/nestlet/sdks/go/src`, named `nestlet`. For a walkthrough, start with the [Go SDK guide](/nestlet/go).

Package nestlet starts disposable Linux virtual machines from Go and runs commands in them.

Start boots a machine from an OCI image on an in-process runtime, which needs Linux x86-64, cgo and read and write access to /dev/kvm. Dial connects to a host that is already running; an Apple Silicon Mac needs one. A machine has no network unless its builder asks for one. It runs until Machine.Destroy or until its client closes.

The package is experimental and gives no security guarantee for untrusted code. Guides and the platform matrix are at [https://luqueee.dev/docs/nestlet/go/](https://luqueee.dev/docs/nestlet/go/).

Native library SHA-256: 1aa941ded31b150f12febf9976053c7965709f85b6e2ac05c92cdf3885ebfcad

## Functions

### func ReasonOf

Source: [src/errors.go#L64](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L64)

ReasonOf is the reason of an error of this package: the host's, or invalid\_argument for a ConfigError. It is empty for any other error.

```go
func ReasonOf(err error) string
```

## Types

### BridgePlans

Source: [src/plan/plan.go#L25](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/plan/plan.go#L25)

BridgePlans makes the plans of one bridge; the host checks the addresses and the bridge name.

```go
type BridgePlans struct {
	// contains filtered or unexported fields
}
```

#### func Bridge

Source: [src/network_plan.go#L15](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/network_plan.go#L15)

A NIC on an administrator-approved host bridge; see plan.Bridge.

```go
func Bridge(bridge string) BridgePlans
```

#### BridgePlans.DHCP

Source: [src/plan/plan.go#L36](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/plan/plan.go#L36)

The guest acquires and renews its address from the DHCP service already on the bridge.

```go
func (p BridgePlans) DHCP() (NetworkPlan, error)
```

#### BridgePlans.Static

Source: [src/plan/plan.go#L51](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/plan/plan.go#L51)

The guest applies this configuration without DHCP.

```go
func (p BridgePlans) Static(o StaticIPv4) (NetworkPlan, error)
```

### BuildOptions

Source: [src/build.go#L15](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L15)

BuildOptions are the optional arguments of a build.

```go
type BuildOptions struct {
	// Context is a local directory the build may copy from; the host applies the ignore rules.
	Context string
	// Ignore lists patterns added to the `.dockerignore` of the context.
	Ignore []string
	// Network names a build network of Negotiate().BuildNetworks; none by default.
	Network string
	// NoCache rebuilds every step.
	NoCache   bool
	TimeoutMs uint32
}
```

### BuiltImage

Source: [src/model/build_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/build_gen.go#L10)

The image a build produced and how the build went.

```go
type BuiltImage struct {
	Image
	// The network mode applied: "none" or the approved network's name.
	Network string `json:"network"`
	// How many steps the build reused from its cache.
	CachedSteps uint32 `json:"cachedSteps"`
	// How many steps the build ran or reused, cached ones included.
	TotalSteps uint32 `json:"totalSteps"`
}
```

### Client

Source: [src/client.go#L34](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/client.go#L34)

Client talks to one host. It is safe for concurrent use. Close it: that destroys the machines it still holds.

```go
type Client struct {
	// contains filtered or unexported fields
}
```

#### func Connect

Source: [src/host.go#L49](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/host.go#L49)

Connect creates a client with its own in-process runtime. The runtime starts on the first RPC. Dial and DialTCP explicitly connect to an external host instead.

```go
func Connect(ctx context.Context, options ...ConnectOption) (*Client, error)
```

#### func Dial

Source: [src/client.go#L54](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/client.go#L54)

Dial connects to a host listening on the Unix socket at path.

```go
func Dial(path string) (*Client, error)
```

#### func DialTCP

Source: [src/client.go#L60](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/client.go#L60)

DialTCP connects to a host listening on a TCP address, without TLS or credentials. The host itself serves only a Unix socket, so this is for a tunnel or forwarder in front of it that the caller trusts: anyone who can reach that address controls every machine (the host's peer check only sees the forwarder). Prefer Dial.

```go
func DialTCP(address string) (*Client, error)
```

#### Client.BuildImage

Source: [src/build.go#L28](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L28)

BuildImage builds the Dockerfile text in an isolated build VM of the host and tags the result.

```go
func (c *Client) BuildImage(ctx context.Context, tag, dockerfile string, options *BuildOptions) (*BuiltImage, error)
```

#### Client.BuildPlan

Source: [src/build.go#L39](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L39)

BuildPlan builds the plan the host renders to a Dockerfile; a plan that copies needs options.Context.

```go
func (c *Client) BuildPlan(ctx context.Context, tag string, plan *ImagePlan, options *BuildOptions) (*BuiltImage, error)
```

#### Client.Builder

Source: [src/builder.go#L37](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L37)

Boots a machine from a sealed disk, an image or a disk snapshot on a fresh private overlay. A repeated request\_id with identical input returns the original machine; with different input, ALREADY\_EXISTS.

```go
func (c *Client) Builder(name string) *MachineBuilder
```

#### Client.Close

Source: [src/client.go#L85](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/client.go#L85)

Close destroys the machines the client still holds, then closes the connection and stops the host it launched. The host destroys any machine that remains once its owner is gone.

```go
func (c *Client) Close() error
```

#### Client.CommitMachine

Source: [src/inventory.go#L151](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L151)

Publishes the filesystem of a running image machine as a new local image: one layer over the image the machine booted, holding what it added, changed and deleted, taken from one crash-consistent view of its disk (the guest is told to sync and its CPUs pause while the disk file is copied). The machine keeps running and its state is unchanged. Nothing is tagged unless the whole commit succeeds. The layer is computed in the isolated build VM. FAILED\_PRECONDITION "unsupported capability: commit ..." when the host has no build VM; FAILED\_PRECONDITION when the machine is not running or does not run an image (a system disk machine is sealed, not committed); INVALID\_ARGUMENT for a bad tag; NOT\_FOUND for an unknown machine; ABORTED when the layer computation fails; DEADLINE\_EXCEEDED on timeout; RESOURCE\_EXHAUSTED when storage runs out.

```go
func (c *Client) CommitMachine(ctx context.Context, machine MachineRef, tag string) (*Image, error)
```

#### Client.CreateMachine

Source: [src/workload.go#L15](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L15)

CreateMachine starts a machine from a generated request. Lease-owned and detached machines open no owner stream. A detached machine (OWNERSHIP\_MODE\_DETACHED) outlives the client: Close does not delete it, only DeleteMachine does. When the host stops, an image machine without volumes or a bridge keeps its disks and the next host lists it as stopped.

```go
func (c *Client) CreateMachine(ctx context.Context, options *wire.CreateMachineRequest) (*Machine, error)
```

#### Client.CreateVolume

Source: [src/volumes.go#L45](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/volumes.go#L45)

Registers a host directory under name, or creates a managed one when options.Path is empty; the returned Volume reports the directory's path. ALREADY\_EXISTS for a taken name; the host rejects paths the caller cannot access.

```go
func (c *Client) CreateVolume(ctx context.Context, name string, options *VolumeOptions) (*Volume, error)
```

#### Client.DeleteMachine

Source: [src/workload.go#L87](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L87)

DeleteMachine releases a machine by ID, including one created by another client.

```go
func (c *Client) DeleteMachine(ctx context.Context, id string) (*wire.Machine, error)
```

#### Client.Fork

Source: [src/inventory.go#L73](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L73)

Cold boots a new machine from a consistent view of a running machine's disk. Never copies RAM or processes, never publishes a disk or snapshot, and leaves the source running. Replay rules are those of CreateMachine.

```go
func (c *Client) Fork(ctx context.Context, source MachineRef, options *ForkOptions) (*Machine, error)
```

#### Client.ImportSystemDisk

Source: [src/disks.go#L19](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/disks.go#L19)

ImportSystemDisk copies a caller-selected system image into this client's embedded runtime. Explicit external host connections do not support local imports.

```go
func (c *Client) ImportSystemDisk(ctx context.Context, source SystemDiskSource) (*SystemDisk, error)
```

#### Client.InspectImage

Source: [src/images.go#L142](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L142)

Returns an image with its layers and config.

```go
func (c *Client) InspectImage(ctx context.Context, image ImageRef) (*ImageDetail, error)
```

#### Client.ListImages

Source: [src/images.go#L109](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L109)

Lists the images in the host's catalog.

```go
func (c *Client) ListImages(ctx context.Context) ([]Image, error)
```

#### Client.ListMachines

Source: [src/inventory.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L41)

Lists the machines of the host, in machine\_id order, one page at a time.

```go
func (c *Client) ListMachines(ctx context.Context) ([]MachineReply, error)
```

#### Client.ListSnapshots

Source: [src/snapshots.go#L87](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L87)

Lists the snapshots of the host, in id order.

```go
func (c *Client) ListSnapshots(ctx context.Context) ([]Snapshot, error)
```

#### Client.LoadImage

Source: [src/images.go#L28](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L28)

Streams the OCI layout tar at `path` into the host's catalog, where it is verified. Needs `negotiate().images`; not retried after a lost connection.

```go
func (c *Client) LoadImage(ctx context.Context, path string, options *LoadImageOptions) (*Image, error)
```

#### Client.Negotiate

Source: [src/inventory.go#L28](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L28)

Reports what this host can do. Must be called before CreateMachine.

```go
func (c *Client) Negotiate(ctx context.Context) (*HostCapabilities, error)
```

#### Client.OpenDisk

Source: [src/disks.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/disks.go#L41)

Resolves a system disk generation in the host's store.

```go
func (c *Client) OpenDisk(ctx context.Context, id string) (*SystemDisk, error)
```

#### Client.OpenMachine

Source: [src/observer.go#L17](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L17)

OpenMachine observes the machine with this ID without owning it. An ID no machine has, or one the host has already reclaimed, is a NotFound error.

```go
func (c *Client) OpenMachine(ctx context.Context, id string) (*MachineObserver, error)
```

#### Client.OpenSnapshot

Source: [src/snapshots.go#L117](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L117)

Resolves a snapshot by name, optionally pinned to the id it was issued for.

```go
func (c *Client) OpenSnapshot(ctx context.Context, snapshot SnapshotRef) (*Snapshot, error)
```

#### Client.OpenVolume

Source: [src/volumes.go#L66](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/volumes.go#L66)

Resolves a volume by name, optionally pinned to the id it was issued for.

```go
func (c *Client) OpenVolume(ctx context.Context, volume VolumeRef) (*Volume, error)
```

#### Client.PruneImages

Source: [src/images.go#L240](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L240)

Deletes untagged, unused images and reports what was freed.

```go
func (c *Client) PruneImages(ctx context.Context) (*PruneReport, error)
```

#### Client.PullImage

Source: [src/images.go#L216](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L216)

Download an image from a registry the host's policy names, verify every digest and add it to the catalog under its reference as a tag (none for a reference by digest).

```go
func (c *Client) PullImage(ctx context.Context, reference string, options *PullImageOptions) (*Image, error)
```

#### Client.RemoveImage

Source: [src/images.go#L190](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L190)

A tag reference only removes that tag. A digest reference deletes the content and every tag on it, unless a machine uses it: FAILED\_PRECONDITION "image in use: \<reference>".

```go
func (c *Client) RemoveImage(ctx context.Context, image ImageRef) (*RemoveReport, error)
```

#### Client.RemoveSnapshot

Source: [src/snapshots.go#L139](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L139)

Deletes the snapshot. Machines already started or restored from it keep running.

```go
func (c *Client) RemoveSnapshot(ctx context.Context, snapshot SnapshotRef) (*Snapshot, error)
```

#### Client.RemoveVolume

Source: [src/volumes.go#L92](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/volumes.go#L92)

Removes the registration; the directory and its contents are never deleted. FAILED\_PRECONDITION "volume in use" while mounted.

```go
func (c *Client) RemoveVolume(ctx context.Context, volume VolumeRef) (*Volume, error)
```

#### Client.RenewMachineLease

Source: [src/workload.go#L79](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L79)

RenewMachineLease renews a lease by ID, including one created by another client.

```go
func (c *Client) RenewMachineLease(ctx context.Context, id string) (*wire.Machine, error)
```

#### Client.Restore

Source: [src/snapshots.go#L162](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L162)

Starts a new machine from the disk and memory of a snapshot taken with SnapshotOptions.Memory. Never falls back to a cold boot.

```go
func (c *Client) Restore(ctx context.Context, snapshot SnapshotRef, options *RestoreOptions) (*Machine, error)
```

#### Client.SaveImage

Source: [src/images.go#L66](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L66)

Writes the image as an OCI layout tar to a new file at `path`, atomically. An existing path is never overwritten and a failed save leaves no file.

```go
func (c *Client) SaveImage(ctx context.Context, image ImageRef, path string) error
```

#### Client.Snapshot

Source: [src/snapshots.go#L35](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L35)

Saves a running machine's disk under a name and keeps the machine running. The snapshot stays until it is removed, and MachineBuilder.Snapshot starts machines from it. With SnapshotOptions.Memory it also saves the memory, for Restore, and lives for the host session only.

```go
func (c *Client) Snapshot(ctx context.Context, source MachineRef, name string, options *SnapshotOptions) (*Snapshot, error)
```

#### Client.TagImage

Source: [src/images.go#L164](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L164)

Points a tag at the image; a moved tag leaves the old content in place.

```go
func (c *Client) TagImage(ctx context.Context, image ImageRef, tag string) (*Image, error)
```

### Command

Source: [src/support.go#L73](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/support.go#L73)

Command is what a machine runs: a shell command line or the literal arguments of one program.

```go
type Command struct {
	// contains filtered or unexported fields
}
```

#### func Argv

Source: [src/support.go#L83](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/support.go#L83)

Argv runs one program with literal arguments, no shell.

```go
func Argv(argv ...string) Command
```

#### func Shell

Source: [src/support.go#L80](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/support.go#L80)

Shell runs the line with the guest's shell.

```go
func Shell(line string) Command
```

### ConfigError

Source: [src/errors.go#L18](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L18)

ConfigError reports input that is invalid. It is returned before any request is sent.

```go
type ConfigError struct {
	Field   string
	Problem string
}
```

#### ConfigError.Error

Source: [src/errors.go#L23](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L23)

```go
func (e *ConfigError) Error() string
```

### ConnectOption

Source: [src/host.go#L9](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/host.go#L9)

ConnectOption configures the embedded runtime of Connect.

```go
type ConnectOption func(*storageOptions)
```

#### func DataDir

Source: [src/host.go#L21](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/host.go#L21)

DataDir is the directory for images, prepared disks and disk snapshots, shared between programs. The default is the user's data directory. It must be on a local disk and closed to other users; a missing one is created.

```go
func DataDir(dir string) ConnectOption
```

#### func ImageCacheLimitMiB

Source: [src/host.go#L37](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/host.go#L37)

ImageCacheLimitMiB is the size above which pulled images that nothing uses are deleted, the least recently used first.

```go
func ImageCacheLimitMiB(limit uint32) ConnectOption
```

### DiskID

Source: [src/model/system_disk.go#L9](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/system_disk.go#L9)

DiskID is a system disk referred to by its id.

```go
type DiskID string
```

### Error

Source: [src/errors.go#L33](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L33)

Error is a refusal or failure of the host. The host's own diagnostic is never exposed, except in Detail for BuildImage and CommitMachine (Dockerfile line errors, the failing step, bounded output, not sanitized and possibly with secrets) and for the kind network-timeout (the guest's reason, such as `duplicate address`).

```go
type Error struct {
	Operation string
	// Code is the plain gRPC class of the failure.
	Code codes.Code
	// Kind is what the host's Reason refines the Code to; the Code's class for an unknown Reason.
	Kind ErrorKind
	// Reason is the `reason` of the host's `google.rpc.ErrorInfo` (`volume_in_use`); empty when the
	// host attached none. A refusal before any request has the reason of its Kind.
	Reason string
	// Metadata is the `ErrorInfo` metadata of the host.
	Metadata map[string]string
	// Property names what changed when Kind is KindIncompatibleSnapshot.
	Property string
	Detail   string
}
```

#### Error.Error

Source: [src/errors.go#L49](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L49)

```go
func (e *Error) Error() string
```

### ErrorKind

Source: [src/errors_reasons_gen.go#L7](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors_reasons_gen.go#L7)

ErrorKind is what an SDK error says about a failure, in the dash-separated form of the `error_kind` of each `ErrorReason` value.

```go
type ErrorKind string
```

### ExecOptions

Source: [src/calls.go#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L12)

ExecOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type ExecOptions struct {
	TimeoutMs      uint32
	MaxOutputBytes uint32
}
```

### ExecResult

Source: [src/model/exec_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/exec_gen.go#L10)

How a command ended and what it wrote.

```go
type ExecResult struct {
	// Standard output, up to the request's per-stream cap.
	Stdout []byte `json:"stdout"`
	// Standard error, up to the request's per-stream cap.
	Stderr []byte `json:"stderr"`
	// True when standard output went over the cap and the excess was dropped.
	StdoutTruncated bool `json:"stdoutTruncated"`
	// True when standard error went over the cap and the excess was dropped.
	StderrTruncated bool `json:"stderrTruncated"`
	// Exit status, set when the process exited by itself.
	ExitCode *int32 `json:"exitCode,omitempty"`
	// Number of the signal that ended the process, set when a signal did.
	Signal *int32 `json:"signal,omitempty"`
}
```

### FileReadOptions

Source: [src/files.go#L13](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L13)

FileReadOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type FileReadOptions struct {
	MaxBytes uint64
}
```

### FileWriteOptions

Source: [src/files.go#L19](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L19)

FileWriteOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type FileWriteOptions struct {
	Mode uint32
}
```

### FileWriteResult

Source: [src/model/files_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/files_gen.go#L10)

What a file write stored.

```go
type FileWriteResult struct {
	// Number of bytes stored.
	SizeBytes uint64 `json:"sizeBytes"`
}
```

### ForkOptions

Source: [src/inventory.go#L13](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L13)

ForkOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type ForkOptions struct {
	Name      string
	Cpus      uint32
	MemoryMiB uint32
	// Memory is like MemoryMiB but as a size in bytes, rounded up to whole MiB; not
	// combinable with it.
	Memory  uint64
	Network *NetworkPlan
	// VolumeMode is what the child does with the source's directory mounts:
	// VolumeCheckpointModeShared mounts the same live directories, VolumeCheckpointModeCopy gives
	// it independent copies. Required when the source has mounts.
	VolumeMode VolumeCheckpointMode
}
```

### HostCapabilities

Source: [src/model/capabilities_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/capabilities_gen.go#L10)

What the host reports it can do.

```go
type HostCapabilities struct {
	// Machines can be booted from sealed system disks (GetDisk, CreateMachine, SealMachine).
	SystemDisks bool `json:"systemDisks"`
	// Machines can be attached to an approved host bridge; see `bridges`.
	BridgeNetwork bool `json:"bridgeNetwork"`
	// Bridges the administrator approved. Empty when bridge networking is off.
	Bridges []string `json:"bridges"`
	// A running machine's disk can be captured live, so ForkMachine is available.
	LiveDiskCapture bool `json:"liveDiskCapture"`
	// A running machine's memory can be saved and restored, so memory snapshots and
	// RestoreSnapshot are available. Implies live_disk_capture.
	MemoryCheckpoint bool `json:"memoryCheckpoint"`
	// CreateVolume and mounts in CreateMachine are available.
	Volumes bool `json:"volumes"`
	// The image catalog RPCs are available.
	Images bool `json:"images"`
	// Identity of this host's catalog; image handles carry it.
	HostID string `json:"hostId"`
	// Largest archive LoadImage accepts, in bytes. Zero when images are unavailable.
	MaxArchiveBytes uint64 `json:"maxArchiveBytes"`
	// Upper bound, in milliseconds, between the loss of a machine's owner (its `OwnMachine` stream
	// ending or the connection going silent) and the host starting to destroy the running or
	// stopped machine; it also bounds how long a new machine waits for its first owner.
	MachineLeaseMs uint32 `json:"machineLeaseMs"`
	// PullImage is available.
	ImagePull bool `json:"imagePull"`
	// Registries a pull may contact, as references name them.
	Registries []string `json:"registries"`
	// DownloadMachineFile and UploadMachineFile are available.
	Files bool `json:"files"`
	// Largest file DownloadMachineFile and UploadMachineFile move, in bytes. Zero when files are unavailable.
	MaxFileBytes uint64 `json:"maxFileBytes"`
	// BuildImage is available.
	Build bool `json:"build"`
	// Networks a build may ask for, besides none.
	BuildNetworks []string `json:"buildNetworks"`
	// Largest build context BuildImage accepts, in bytes. Zero when builds are unavailable.
	MaxContextBytes uint64 `json:"maxContextBytes"`
	// PublishMachineImage is available (it needs the build VM).
	Commit bool `json:"commit"`
	// The bridge a network without a name selects; empty when none is configured.
	DefaultBridge string `json:"defaultBridge,omitempty"`
	// Explicit user-mode NAT is available.
	NATNetwork bool `json:"natNetwork"`
	// CreateMachineRequest.guest_tcp_port is available: user-mode NAT with host loopback forwards.
	TCPForward bool `json:"tcpForward"`
	// RunMachineProcess is available. It also needs the machine's guest to run foreground
	// processes in the machine's process root, which a guest that lacks it refuses as
	// `unsupported_capability` naming `guest_foreground` (or `foreground`).
	MachineProcess bool `json:"machineProcess"`
	// CreateSnapshot can take a disk snapshot, and CreateMachine starts machines from one.
	DiskSnapshots bool `json:"diskSnapshots"`
}
```

### Image

Source: [src/model/image_gen.go#L14](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L14)

An OCI image in the host's verified local catalog. Host-scoped: only the host that issued it accepts it. It is not a system disk; a machine boots it with `image`.

```go
type Image struct {
	// Identity of the host that issued this handle.
	HostID string `json:"hostId"`
	// "sha256:<hex>" of the image manifest.
	Digest string `json:"digest"`
	// Local tags that point at this image; empty for an untagged image.
	Tags []string `json:"tags"`
	// Sum of the manifest's config and layer sizes.
	SizeBytes uint64 `json:"sizeBytes"`
	// Operating system the image runs on, from its config.
	Os string `json:"os"`
	// CPU architecture the image runs on, from its config.
	Architecture string `json:"architecture"`
	// Zero when the config records no creation time.
	CreatedAt time.Time `json:"createdAt,omitempty"`
}
```

### ImageDetail

Source: [src/model/image_gen.go#L94](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L94)

An image with its layers and its config.

```go
type ImageDetail struct {
	// The image this detail describes.
	Image Image `json:"image"`
	// The layers of the image, in manifest order.
	Layers []ImageLayer `json:"layers"`
	// The image config as JSON; it is never executed.
	Config json.RawMessage `json:"config"`
}
```

### ImageLayer

Source: [src/model/image_gen.go#L76](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L76)

One layer of an image.

```go
type ImageLayer struct {
	// Digest of the layer blob.
	Digest string `json:"digest"`
	// Size of the layer blob, in bytes.
	SizeBytes uint64 `json:"sizeBytes"`
	// Media type of the layer blob.
	MediaType string `json:"mediaType"`
}
```

### ImageName

Source: [src/model/image_gen.go#L59](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L59)

ImageName is an image referred to by tag or digest.

```go
type ImageName string
```

### ImagePlan

Source: [src/build.go#L57](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L57)

ImagePlan is an image described by a base and the steps on it. Nothing is checked against the host, read or sent until BuildPlan; the first invalid step is reported there.

```go
type ImagePlan struct {
	// contains filtered or unexported fields
}
```

#### func From

Source: [src/build.go#L64](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L64)

From starts a plan on a base image: an \*Image of the host, or a tag or digest.

```go
func From(base ImageRef) *ImagePlan
```

#### ImagePlan.Copy

Source: [src/build.go#L118](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L118)

Copy copies source, a path relative to the build context, to destination in the image.

```go
func (p *ImagePlan) Copy(source, destination string) *ImagePlan
```

#### ImagePlan.Env

Source: [src/build.go#L99](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L99)

Env sets environment variables, in key order.

```go
func (p *ImagePlan) Env(vars map[string]string) *ImagePlan
```

#### ImagePlan.Run

Source: [src/build.go#L87](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L87)

Run adds a command run in the image.

```go
func (p *ImagePlan) Run(command Command) *ImagePlan
```

#### ImagePlan.Workdir

Source: [src/build.go#L113](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/build.go#L113)

Workdir sets the working directory.

```go
func (p *ImagePlan) Workdir(path string) *ImagePlan
```

### ImageRef

Source: [src/model/image_gen.go#L54](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L54)

ImageRef names an image: a \*Image, which selects its exact content on its host, or an ImageName, a tag or digest the host resolves.

```go
type ImageRef interface {
	// contains filtered or unexported methods
}
```

### LoadImageOptions

Source: [src/images.go#L17](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L17)

LoadImageOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type LoadImageOptions struct {
	Tag string
}
```

### LocalClient

Source: [src/local.go#L118](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L118)

LocalClient provides the full client API on the automatically managed host. Keep it open while using machines started through its builder.

```go
type LocalClient struct {
	// contains filtered or unexported fields
}
```

#### func OpenLocal

Source: [src/local.go#L126](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L126)

OpenLocal opens the application's managed host without requiring a socket.

```go
func OpenLocal(ctx context.Context) (*LocalClient, error)
```

#### LocalClient.Close

Source: [src/local.go#L137](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L137)

Close releases this client; other local clients, machines and snapshots keep the host alive.

```go
func (c *LocalClient) Close() error
```

### LocalMachine

Source: [src/local.go#L145](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L145)

LocalMachine owns a machine on an automatically started per-application host.

```go
type LocalMachine struct {
	// contains filtered or unexported fields
}
```

#### func Start

Source: [src/local.go#L159](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L159)

Start boots an image from the local catalog without requiring a socket or client. configure can use the existing machine builder to select resources or networking.

```go
func Start(ctx context.Context, image string, configure ...func(*MachineBuilder)) (*LocalMachine, error)
```

#### func StartSnapshot

Source: [src/local.go#L169](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L169)

StartSnapshot boots a new machine from a disk snapshot, which this or another program took.

```go
func StartSnapshot(ctx context.Context, snapshot string, configure ...func(*MachineBuilder)) (*LocalMachine, error)
```

#### func StartSystem

Source: [src/local.go#L164](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L164)

StartSystem boots a sealed system disk from the local store.

```go
func StartSystem(ctx context.Context, disk string, configure ...func(*MachineBuilder)) (*LocalMachine, error)
```

#### LocalMachine.Abandon

Source: [src/local.go#L203](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L203)

Abandon releases ownership and leaves reclaim to the host.

```go
func (m *LocalMachine) Abandon() error
```

#### LocalMachine.Destroy

Source: [src/local.go#L192](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L192)

Destroy releases the machine and stops the local host after its last owned resource.

```go
func (m *LocalMachine) Destroy(ctx context.Context) error
```

#### LocalMachine.Fork

Source: [src/local.go#L210](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L210)

Fork keeps the new machine on the same host as its source.

```go
func (m *LocalMachine) Fork(ctx context.Context, options *ForkOptions) (*LocalMachine, error)
```

#### LocalMachine.Snapshot

Source: [src/local.go#L232](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L232)

Snapshot keeps the saved state in the application's managed host.

```go
func (m *LocalMachine) Snapshot(ctx context.Context, name string, options *SnapshotOptions) (*LocalSnapshot, error)
```

### LocalSnapshot

Source: [src/local.go#L224](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L224)

LocalSnapshot with memory keeps the host alive until the snapshot is removed. A disk snapshot stays in the data directory and needs no host.

```go
type LocalSnapshot struct {
	// contains filtered or unexported fields
}
```

#### LocalSnapshot.Remove

Source: [src/local.go#L269](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L269)

Remove deletes the snapshot and releases its host ownership.

```go
func (s *LocalSnapshot) Remove(ctx context.Context) error
```

#### LocalSnapshot.Restore

Source: [src/local.go#L255](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/local.go#L255)

Restore starts another machine from this snapshot, which was taken with memory.

```go
func (s *LocalSnapshot) Restore(ctx context.Context, options *RestoreOptions) (*LocalMachine, error)
```

### Machine

Source: [src/machine.go#L14](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L14)

Machine is a running or stopped machine of a host. Its methods (Exec, Stop, Restart, Seal, Destroy, Refresh, Fork, Snapshot, Commit, Files) are generated. State and Mounts are what the host last said, from a call on this machine or its owner stream; Refresh asks again.

```go
type Machine struct {
	// contains filtered or unexported fields
}
```

#### Machine.Abandon

Source: [src/machine.go#L139](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L139)

Abandon stops keeping the machine alive without destroying it: it ends the owner stream and removes the machine from what Close destroys, leaving it to the host's reclaim. Calls on the handle keep working until the host has reclaimed the machine; a caller that wants it gone now calls Destroy.

```go
func (m *Machine) Abandon()
```

#### Machine.Commit

Source: [src/inventory.go#L185](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L185)

Publishes the filesystem of a running image machine as a new local image: one layer over the image the machine booted, holding what it added, changed and deleted, taken from one crash-consistent view of its disk (the guest is told to sync and its CPUs pause while the disk file is copied). The machine keeps running and its state is unchanged. Nothing is tagged unless the whole commit succeeds. The layer is computed in the isolated build VM. FAILED\_PRECONDITION "unsupported capability: commit ..." when the host has no build VM; FAILED\_PRECONDITION when the machine is not running or does not run an image (a system disk machine is sealed, not committed); INVALID\_ARGUMENT for a bad tag; NOT\_FOUND for an unknown machine; ABORTED when the layer computation fails; DEADLINE\_EXCEEDED on timeout; RESOURCE\_EXHAUSTED when storage runs out.

```go
func (m *Machine) Commit(ctx context.Context, tag string) (*Image, error)
```

#### Machine.Destroy

Source: [src/calls.go#L122](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L122)

Stops the machine if needed and discards everything it owns. Idempotent.

```go
func (m *Machine) Destroy(ctx context.Context) error
```

#### Machine.Exec

Source: [src/calls.go#L44](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L44)

Runs one command as guest root and returns when it ends or a bound is hit.

```go
func (m *Machine) Exec(ctx context.Context, command Command, options *ExecOptions) (*ExecResult, error)
```

#### Machine.Files

Source: [src/files.go#L27](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L27)

Files returns the file operations of the machine.

```go
func (m *Machine) Files() MachineFiles
```

#### Machine.Fork

Source: [src/inventory.go#L137](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/inventory.go#L137)

Cold boots a new machine from a consistent view of a running machine's disk. Never copies RAM or processes, never publishes a disk or snapshot, and leaves the source running. Replay rules are those of CreateMachine.

```go
func (m *Machine) Fork(ctx context.Context, options *ForkOptions) (*Machine, error)
```

#### Machine.Forward

Source: [src/machine.go#L67](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L67)

Forward is where the host published the forward requested with Forward on the builder: a loopback endpoint, nil without a forward and once the machine is not running. It is what the host last said, not a probe: it never means the service in the guest is ready.

```go
func (m *Machine) Forward() *MachineForward
```

#### Machine.ID

Source: [src/machine.go#L32](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L32)

ID is the identity the host gave the machine.

```go
func (m *Machine) ID() string
```

#### Machine.IP

Source: [src/machine.go#L77](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L77)

IP is the confirmed IPv4 address of the guest, or "".

```go
func (m *Machine) IP() string
```

#### Machine.ImageDigest

Source: [src/machine.go#L38](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L38)

ImageDigest is the digest of the image the machine booted, or "" for a system disk.

```go
func (m *Machine) ImageDigest() string
```

#### Machine.Mounts

Source: [src/machine.go#L51](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L51)

Mounts are the effective mounts of a running machine; none once it has stopped.

```go
func (m *Machine) Mounts() []MachineMount
```

#### Machine.Name

Source: [src/machine.go#L35](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L35)

Name is the name given at start, or "".

```go
func (m *Machine) Name() string
```

#### Machine.Network

Source: [src/machine.go#L58](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L58)

Network is the latest guest observation of the machine's network, nil without one.

```go
func (m *Machine) Network() *MachineNetwork
```

#### Machine.Refresh

Source: [src/calls.go#L24](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L24)

Returns a machine as the host last observed it.

```go
func (m *Machine) Refresh(ctx context.Context) error
```

#### Machine.RenewLease

Source: [src/workload.go#L74](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L74)

RenewLease extends the host-enforced lease of a lease-owned machine.

```go
func (m *Machine) RenewLease(ctx context.Context) (*wire.Machine, error)
```

#### Machine.Restart

Source: [src/calls.go#L151](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L151)

Boot a STOPPED machine again from the disks it kept: a cold boot, so memory and processes are gone and the disk is as the guest left it. The machine keeps its id and name. Only a machine that never had a volume can restart (FAILED\_PRECONDITION otherwise). A failed boot leaves the machine STOPPED with its disks, ready for another try.

```go
func (m *Machine) Restart(ctx context.Context, options *RestartOptions) error
```

#### Machine.Restored

Source: [src/machine.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L41)

Restored is what restoring a snapshot reports; nil for a machine that was not restored.

```go
func (m *Machine) Restored() *RestoreReport
```

#### Machine.Seal

Source: [src/calls.go#L90](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L90)

Gracefully shuts down and publishes the machine's overlay as a new generation.

```go
func (m *Machine) Seal(ctx context.Context, diskID string) (*SystemDisk, error)
```

#### Machine.Snapshot

Source: [src/snapshots.go#L82](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L82)

Saves a running machine's disk under a name and keeps the machine running. The snapshot stays until it is removed, and MachineBuilder.Snapshot starts machines from it. With SnapshotOptions.Memory it also saves the memory, for Restore, and lives for the host session only.

```go
func (m *Machine) Snapshot(ctx context.Context, name string, options *SnapshotOptions) (*Snapshot, error)
```

#### Machine.Spawn

Source: [src/process.go#L180](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L180)

Spawn starts an interactive process in the running machine and returns once the guest has started it. ctx governs the process: when it ends the process is killed. A host or guest that cannot run processes fails with kind KindUnsupportedCapability.

```go
func (m *Machine) Spawn(ctx context.Context, argv []string, options *ProcessOptions) (*Process, error)
```

#### Machine.StartWorkload

Source: [src/workload.go#L45](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L45)

StartWorkload starts the primary workload. The request ID is reused if the call is retried.

```go
func (m *Machine) StartWorkload(ctx context.Context, options *wire.StartMachineWorkloadRequest) (*wire.Machine, error)
```

#### Machine.State

Source: [src/machine.go#L44](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/machine.go#L44)

State is the last state the host reported.

```go
func (m *Machine) State() MachineState
```

#### Machine.Stop

Source: [src/calls.go#L70](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L70)

Powers the guest off gracefully and keeps the machine's disk under the host.

```go
func (m *Machine) Stop(ctx context.Context) error
```

#### Machine.Workload

Source: [src/workload.go#L63](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/workload.go#L63)

Workload reads the primary workload status from the host.

```go
func (m *Machine) Workload(ctx context.Context) (*wire.WorkloadStatus, error)
```

### MachineBuilder

Source: [src/builder.go#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L12)

```go
type MachineBuilder struct {
	// contains filtered or unexported fields
}
```

#### MachineBuilder.Cpus

Source: [src/builder.go#L61](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L61)

```go
func (b *MachineBuilder) Cpus(cpus uint32) *MachineBuilder
```

#### MachineBuilder.Forward

Source: [src/builder.go#L130](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L130)

```go
func (b *MachineBuilder) Forward(forward uint32) *MachineBuilder
```

#### MachineBuilder.Image

Source: [src/builder.go#L102](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L102)

```go
func (b *MachineBuilder) Image(image ImageRef) *MachineBuilder
```

#### MachineBuilder.Memory

Source: [src/builder.go#L72](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L72)

Memory is like MemoryMiB but as a size in bytes, rounded up to whole MiB.

```go
func (b *MachineBuilder) Memory(size uint64) *MachineBuilder
```

#### MachineBuilder.MemoryMiB

Source: [src/builder.go#L66](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L66)

```go
func (b *MachineBuilder) MemoryMiB(memoryMiB uint32) *MachineBuilder
```

#### MachineBuilder.Mount

Source: [src/builder.go#L93](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L93)

Mount mounts a directory volume at a guest path; any number of machines can mount one volume at once. A nil options is a read-write mount owned by 0:0 in the guest. The host validates the path, overlaps and access.

```go
func (b *MachineBuilder) Mount(volume VolumeRef, path string, options *MountOptions) *MachineBuilder
```

#### MachineBuilder.Network

Source: [src/builder.go#L81](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L81)

```go
func (b *MachineBuilder) Network(plan NetworkPlan) *MachineBuilder
```

#### MachineBuilder.NetworkTimeoutMs

Source: [src/builder.go#L125](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L125)

```go
func (b *MachineBuilder) NetworkTimeoutMs(networkTimeoutMs uint32) *MachineBuilder
```

#### MachineBuilder.Snapshot

Source: [src/builder.go#L113](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L113)

Snapshot boots from a snapshot taken without memory. The machine has a disk of its own, and removing the snapshot leaves it running. Without Cpus or Memory it gets those of the machine the snapshot was taken of.

```go
func (b *MachineBuilder) Snapshot(snapshot SnapshotRef) *MachineBuilder
```

#### MachineBuilder.Start

Source: [src/builder.go#L159](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L159)

Start retries once after a lost connection; the host replays the original machine.

```go
func (b *MachineBuilder) Start(ctx context.Context) (*Machine, error)
```

#### MachineBuilder.System

Source: [src/builder.go#L49](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/builder.go#L49)

```go
func (b *MachineBuilder) System(disk SystemDiskRef) *MachineBuilder
```

### MachineFiles

Source: [src/files.go#L24](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L24)

MachineFiles moves files in and out of a running machine.

```go
type MachineFiles struct {
	// contains filtered or unexported fields
}
```

#### MachineFiles.Read

Source: [src/files.go#L30](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L30)

Reads the whole file into memory.

```go
func (f MachineFiles) Read(ctx context.Context, path string, options *FileReadOptions) ([]byte, error)
```

#### MachineFiles.Upload

Source: [src/files.go#L90](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L90)

Streams the local regular file `localPath` (never a link, directory or pipe) to `remotePath` like `write`. A file that changes size while it is sent aborts the upload and leaves nothing. The only operation that reads a caller-selected local path.

```go
func (f MachineFiles) Upload(ctx context.Context, localPath, remotePath string, options *FileWriteOptions) (*FileWriteResult, error)
```

#### MachineFiles.Write

Source: [src/files.go#L55](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/files.go#L55)

Creates the file or atomically replaces it; the parent directory must exist. A string is UTF-8. A link at the final component is refused.

```go
func (f MachineFiles) Write(ctx context.Context, path string, data []byte, options *FileWriteOptions) (*FileWriteResult, error)
```

### MachineForward

Source: [src/model/network_gen.go#L111](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/network_gen.go#L111)

Where a forward is published: always the host's IPv4 loopback address. The endpoint is allocated before the machine starts and only reported once the VM has started with it; it says nothing about whether a service in the guest is ready.

```go
type MachineForward struct {
	// Host address the forward listens on: "127.0.0.1".
	Address string `json:"address"`
	// Host port allocated for the forward.
	Port uint32 `json:"port"`
	// The guest port it reaches.
	GuestPort uint32 `json:"guestPort"`
}
```

### MachineID

Source: [src/support.go#L56](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/support.go#L56)

MachineID is a machine referred to by its ID or name.

```go
type MachineID string
```

### MachineMount

Source: [src/model/volume_gen.go#L78](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/volume_gen.go#L78)

A volume mounted in a machine at a guest path.

```go
type MachineMount struct {
	// Name of the volume to mount, in the format of CreateVolumeRequest.name.
	Volume string `json:"volume"`
	// Absolute, normalized guest path with no traversal; mounts of one machine never overlap.
	Path string `json:"path"`
	// Presence is required: false mounts read-write, true read-only. The host always reports it.
	ReadOnly bool `json:"readOnly"`
	// Owner the guest sees on the mounted files. Absent is 0; the host always reports it.
	GuestUid uint32 `json:"guestUid"`
	// Group the guest sees on the mounted files. Absent is 0; the host always reports it.
	GuestGid uint32 `json:"guestGid"`
}
```

### MachineNetwork

Source: [src/model/network_gen.go#L39](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/network_gen.go#L39)

The latest guest observation of a machine's network. Address, prefix, gateway and DNS are set only when the state is `configured`; in every other state they are absent, never the old values. A confirmed address says nothing about whether a service on it is ready.

```go
type MachineNetwork struct {
	// Where the guest's address configuration stands.
	State NetworkState `json:"state"`
	// The requested mode: "dhcp", "static" or "nat".
	Mode string `json:"mode"`
	// IPv4 address without prefix; empty unless CONFIGURED.
	Address string `json:"address,omitempty"`
	// Prefix length of `address`; absent unless CONFIGURED.
	Prefix uint32 `json:"prefix,omitempty"`
	// IPv4 gateway; empty unless CONFIGURED.
	Gateway string `json:"gateway,omitempty"`
	// IPv4 resolvers; empty unless CONFIGURED.
	DNS []string `json:"dns"`
	// MAC of the guest NIC, always known.
	Mac string `json:"mac"`
	// Short reason when the state is not CONFIGURED (for example "duplicate address").
	Detail string `json:"detail,omitempty"`
	// When the host last heard from the guest; absent when it has not heard from it (the machine is
	// not running or the guest has not been observed yet).
	ObservedAt time.Time `json:"observedAt,omitempty"`
}
```

### MachineObserver

Source: [src/observer.go#L13](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L13)

MachineObserver is a read-only view of a machine by ID. It owns nothing: no owner stream, no place in the client's list, so closing the client or dropping the observer never changes the machine. State and the other accessors are what the host said at OpenMachine or the last Refresh.

```go
type MachineObserver struct {
	// contains filtered or unexported fields
}
```

#### MachineObserver.ID

Source: [src/observer.go#L32](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L32)

ID is the identity the host gave the machine.

```go
func (o *MachineObserver) ID() string
```

#### MachineObserver.IP

Source: [src/observer.go#L50](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L50)

IP is the confirmed IPv4 address of the guest, or "".

```go
func (o *MachineObserver) IP() string
```

#### MachineObserver.ImageDigest

Source: [src/observer.go#L38](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L38)

ImageDigest is the digest of the image the machine booted, or "" for a system disk.

```go
func (o *MachineObserver) ImageDigest() string
```

#### MachineObserver.Mounts

Source: [src/observer.go#L44](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L44)

Mounts are the effective mounts of a running machine; none once it has stopped.

```go
func (o *MachineObserver) Mounts() []MachineMount
```

#### MachineObserver.Name

Source: [src/observer.go#L35](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L35)

Name is the name given at start, or "".

```go
func (o *MachineObserver) Name() string
```

#### MachineObserver.Network

Source: [src/observer.go#L47](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L47)

Network is the latest guest observation of the machine's network, nil without one.

```go
func (o *MachineObserver) Network() *MachineNetwork
```

#### MachineObserver.Refresh

Source: [src/observer.go#L53](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L53)

Refresh asks the host again. A machine that is gone is a NotFound error.

```go
func (o *MachineObserver) Refresh(ctx context.Context) error
```

#### MachineObserver.Spawn

Source: [src/observer.go#L62](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L62)

Spawn runs a process in the machine, as Machine.Spawn does. It owns nothing: the machine is neither kept alive nor released by it, so this is how a client other than the creator's enters a machine.

```go
func (o *MachineObserver) Spawn(ctx context.Context, argv []string, options *ProcessOptions) (*Process, error)
```

#### MachineObserver.State

Source: [src/observer.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L41)

State is the state the host reported at the last Refresh.

```go
func (o *MachineObserver) State() MachineState
```

#### MachineObserver.Workload

Source: [src/observer.go#L56](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/observer.go#L56)

Workload reads the retained primary workload status without owning the machine.

```go
func (o *MachineObserver) Workload(ctx context.Context) (*wire.WorkloadStatus, error)
```

### MachineRef

Source: [src/support.go#L51](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/support.go#L51)

MachineRef names a machine: a \*Machine of this client, which must be running where the operation needs it, or a MachineID, the ID or name the host knows it by.

```go
type MachineRef interface {
	// contains filtered or unexported methods
}
```

### MachineReply

Source: [src/model/machine_gen.go#L34](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/machine_gen.go#L34)

A machine booted by the host: its identity and the last state the host reported for it.

```go
type MachineReply struct {
	// Identity the host assigned to the machine; never a name.
	ID string `json:"id"`
	// Name given when the machine was started; empty when none was.
	Name string `json:"name,omitempty"`
	// The last state the host reported.
	State MachineState `json:"state"`
	// Effective mounts of a running machine; empty once it has stopped.
	Mounts []MachineMount `json:"mounts"`
	// Digest of the image the machine booted, empty for a system disk.
	ImageDigest string `json:"imageDigest,omitempty"`
	// What the guest reports about its network, observed by the host while the machine runs;
	// absent for a machine without a network. Never a stale address: when the guest cannot be
	// asked, the state says so and the address is empty.
	Network *MachineNetwork `json:"network,omitempty"`
	// Where the requested forward is published; present only while the machine is RUNNING, and
	// absent once it has stopped or failed to start. Never implies application readiness.
	Forward *MachineForward `json:"forward,omitempty"`
}
```

### MachineState

Source: [src/model/machine_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/machine_gen.go#L10)

The last state the host reported for a machine.

```go
type MachineState string
```

### MountOptions

Source: [src/volumes.go#L20](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/volumes.go#L20)

MountOptions say how a volume is mounted; the zero value is a read-write mount whose files the guest sees owned by 0:0.

```go
type MountOptions struct {
	// ReadOnly mounts the volume read-only.
	ReadOnly bool
	// GuestUID and GuestGID are the owner and group the guest sees on the mounted files.
	GuestUID uint32
	GuestGID uint32
}
```

### NetworkPlan

Source: [src/plan/plan.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/plan/plan.go#L10)

NetworkPlan describes how a machine attaches to a network. Make it with Bridge or NAT; nothing happens until the machine starts, and the addressing is only requested: the machine's network reports what the guest confirmed.

```go
type NetworkPlan struct {
	// Mode is "dhcp", "static" or "nat".
	Mode string
	// One of the bridges NegotiateCapabilities reports. Empty selects NegotiateCapabilities.default_bridge; with no
	// default bridge the start fails with FAILED_PRECONDITION before any TAP exists.
	Bridge string
	// IPv4 address in CIDR form, a usable host address of its subnet (prefix 1..=30).
	Address string
	// IPv4 gateway, on the address's subnet and different from it.
	Gateway string
	// IPv4 resolvers, at most three.
	DNS []string
}
```

#### func NAT

Source: [src/network_plan.go#L19](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/network_plan.go#L19)

Explicit user-mode NAT: the guest reaches the outside, nothing reaches the guest. It is never a fallback and is only offered when NegotiateCapabilities.nat\_network is true.

```go
func NAT() NetworkPlan
```

### NetworkState

Source: [src/model/network_gen.go#L13](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/network_gen.go#L13)

`configuring`: no address yet. `configured`: the guest confirmed one. `lost`: it had one and lost it. `unknown`: the guest cannot be asked.

```go
type NetworkState string
```

### Process

Source: [src/process.go#L59](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L59)

Process is one process of a running machine. Its lifetime is its stream: Close, the end of the context given to Spawn, and a machine that stops, restarts or is destroyed end it. Read Stdout and Stderr together: a stream nobody reads holds the other back.

```go
type Process struct {
	// contains filtered or unexported fields
}
```

#### Process.Close

Source: [src/process.go#L116](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L116)

Close ends the process, which the guest kills when its stream goes away, and waits for the stream to end. It is safe to call more than once.

```go
func (p *Process) Close() error
```

#### Process.Resize

Source: [src/process.go#L95](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L95)

Resize changes the size of the terminal. It needs a process started with a terminal.

```go
func (p *Process) Resize(rows, cols uint32) error
```

#### Process.Stderr

Source: [src/process.go#L87](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L87)

Stderr is nil with a terminal.

```go
func (p *Process) Stderr() io.Reader
```

#### Process.Stdin

Source: [src/process.go#L75](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L75)

Stdin is nil unless the process was started with ProcessOptions.Stdin. Its Close ends the input.

```go
func (p *Process) Stdin() io.WriteCloser
```

#### Process.Stdout

Source: [src/process.go#L84](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L84)

Stdout reads what the process writes; with a terminal, also what it writes to stderr. It ends when the process does, with the error of the stream when that failed.

```go
func (p *Process) Stdout() io.Reader
```

#### Process.Wait

Source: [src/process.go#L109](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L109)

Wait blocks until the process has ended and returns how. The error is that of the stream when it failed: a machine that stopped meanwhile is an \*Error with code Aborted.

```go
func (p *Process) Wait() (ProcessExit, error)
```

### ProcessExit

Source: [src/process.go#L49](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L49)

ProcessExit is how a process ended: exactly one of the two is set.

```go
type ProcessExit struct {
	// Code is the exit status, set when the process exited by itself.
	Code *int32
	// Signal is the number of the signal that ended the process.
	Signal *int32
}
```

### ProcessOptions

Source: [src/process.go#L25](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L25)

ProcessOptions are the optional parts of Machine.Spawn.

```go
type ProcessOptions struct {
	// ImageDefault runs the image's Entrypoint followed by its Cmd, as StartMachineWorkloadRequest
	// does; pass no argv to Spawn with it. The host refuses it together with an argv, for a
	// system-disk machine, and for an image without a valid nonempty command.
	ImageDefault bool
	// Env is added to the machine's base environment: the image config's Env for an image machine,
	// only a default PATH for a system-disk machine. A name given here replaces the base value.
	// Nothing is inherited from the agent or from the caller.
	Env map[string]string
	// Cwd is an absolute directory in the machine's process root. Empty selects the image's working
	// directory for an image machine and "/" for a system-disk machine.
	Cwd string
	// User is "name[:group]", each a name or a number, resolved by the guest in its own
	// /etc/passwd and /etc/group; an unknown name fails the start. Empty selects the image's user
	// for an image machine and root for a system-disk machine. It selects the identity only: it is
	// not a sandbox, and root and numeric ids are valid choices.
	User string
	// Stdin makes the process take input through Process.Stdin; without it stdin is closed.
	Stdin bool
	// Terminal runs the process on a pseudo-terminal; its stderr then comes through Stdout.
	Terminal *TerminalSize
}
```

### PruneReport

Source: [src/model/image_gen.go#L154](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L154)

What an image prune deleted.

```go
type PruneReport struct {
	// Digests of the images that were deleted.
	RemovedDigests []string `json:"removedDigests"`
	// Bytes the deletion freed on the host.
	ReclaimedBytes uint64 `json:"reclaimedBytes"`
}
```

### PullImageOptions

Source: [src/images.go#L23](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/images.go#L23)

PullImageOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type PullImageOptions struct {
	Platform string
}
```

### RemoveReport

Source: [src/model/image_gen.go#L131](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/image_gen.go#L131)

What an image removal deleted.

```go
type RemoveReport struct {
	// The image that was removed or untagged.
	Image Image `json:"image"`
	// False when only a tag was removed.
	ContentDeleted bool `json:"contentDeleted"`
}
```

### RestartOptions

Source: [src/calls.go#L19](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/calls.go#L19)

RestartOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type RestartOptions struct {
	StartTimeoutMs uint32
}
```

### RestoreOptions

Source: [src/snapshots.go#L26](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L26)

RestoreOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type RestoreOptions struct {
	Name           string
	StartTimeoutMs uint32
}
```

### RestoreReport

Source: [src/model/snapshot_gen.go#L95](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/snapshot_gen.go#L95)

A machine restored from a snapshot and what it still shares with its source.

```go
type RestoreReport struct {
	// True only when the guest confirmed that its clock was set to the host's current time.
	ClockRefreshed bool `json:"clockRefreshed"`
	// Identity attributes the restored machine still shares with the source and with other
	// restores of the same snapshot, for example machine-id, ssh-host-keys, hostname,
	// entropy and boot-id. Only guest-confirmed changes are ever left out.
	SharedIdentity []string `json:"sharedIdentity"`
}
```

### Snapshot

Source: [src/model/snapshot_gen.go#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/snapshot_gen.go#L12)

A machine's disk, or its disk and memory, at one instant, kept by the host. It can hold credentials.

```go
type Snapshot struct {
	// Name given by the caller; unique among the caller's snapshots of both kinds.
	Name string `json:"name"`
	// ID of the machine the snapshot was taken from.
	SourceMachineID string `json:"sourceMachineId"`
	// The sealed generation the source was started from; empty for any other source.
	DiskID string `json:"diskId,omitempty"`
	// Virtual CPUs of the source machine.
	Cpus uint32 `json:"cpus"`
	// Memory of the source machine, in MiB.
	MemoryMiB uint32 `json:"memoryMiB"`
	// What a restore must find unchanged on the host: backend, machine type, CPU, versions. Empty
	// for a disk snapshot, which starts with a cold boot.
	Compatibility map[string]string `json:"compatibility"`
	// Whether guest memory is included: RestoreSnapshot starts machines from a snapshot with memory,
	// and CreateMachine from one without. The files are private to the host user, but memory and
	// disk can both contain credentials.
	ContainsMemory bool `json:"containsMemory"`
	// Issued by the host when the snapshot is taken; never reused.
	ID string `json:"id"`
	// When the snapshot was taken.
	CreatedAt time.Time `json:"createdAt"`
	// Space the snapshot's own files take on the host, in bytes. The disk of the image that a disk
	// snapshot shares with others is not counted.
	SizeBytes uint64 `json:"sizeBytes"`
	// Digest of the image the source runs; empty for a system disk machine.
	ImageDigest string `json:"imageDigest,omitempty"`
	// The reference that image was started by; empty for a system disk machine.
	ImageReference string `json:"imageReference,omitempty"`
}
```

### SnapshotName

Source: [src/model/snapshot_gen.go#L78](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/snapshot_gen.go#L78)

SnapshotName is a snapshot referred to by name.

```go
type SnapshotName string
```

### SnapshotOptions

Source: [src/snapshots.go#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/snapshots.go#L12)

SnapshotOptions are the optional arguments of an operation; the zero value of a member selects its default.

```go
type SnapshotOptions struct {
	// Memory also saves the memory, so that Restore continues the machine where it was. Not
	// available for a machine that runs an image.
	Memory    bool
	TimeoutMs uint32
	// VolumeMode is what a snapshot with memory does with the machine's directory mounts:
	// VolumeCheckpointModeShared keeps referring to the same live directories,
	// VolumeCheckpointModeCopy takes independent copies. Required then when the machine has
	// mounts. A disk snapshot never contains them and takes no mode.
	VolumeMode VolumeCheckpointMode
}
```

### SnapshotRef

Source: [src/model/snapshot_gen.go#L73](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/snapshot_gen.go#L73)

SnapshotRef names a snapshot: a \*Snapshot, which selects its exact generation, or a SnapshotName, which selects whatever the host calls that name now.

```go
type SnapshotRef interface {
	// contains filtered or unexported methods
}
```

### StaticIPv4

Source: [src/plan/plan.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/plan/plan.go#L41)

The guest applies this configuration without DHCP.

```go
type StaticIPv4 struct {
	// IPv4 address in CIDR form, a usable host address of its subnet (prefix 1..=30).
	Address string
	// IPv4 gateway, on the address's subnet and different from it.
	Gateway string
	// IPv4 resolvers, at most three.
	DNS []string
}
```

### SystemDisk

Source: [src/model/system_disk_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/system_disk_gen.go#L10)

One sealed generation of a system disk.

```go
type SystemDisk struct {
	// Generation ID, unique in the host's store.
	ID string `json:"id"`
	// Empty for an imported base.
	ParentID string `json:"parentId,omitempty"`
	// sha256 of the whole backing chain, lowercase hex.
	Digest string `json:"digest"`
}
```

### SystemDiskRef

Source: [src/model/system_disk.go#L4](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/system_disk.go#L4)

SystemDiskRef names a system disk: a \*SystemDisk, or a DiskID.

```go
type SystemDiskRef interface {
	// contains filtered or unexported methods
}
```

### SystemDiskSource

Source: [src/disks.go#L11](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/disks.go#L11)

SystemDiskSource identifies a standalone QCOW2 image to import into an embedded runtime.

```go
type SystemDiskSource struct {
	Path string
	ID   string
	Role string
}
```

### TerminalSize

Source: [src/process.go#L22](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/process.go#L22)

TerminalSize is the size of a terminal; both values are 1 to 65535.

```go
type TerminalSize struct{ Rows, Cols uint32 }
```

### Volume

Source: [src/model/volume_gen.go#L28](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/volume_gen.go#L28)

A named host directory registered by its owner, which any number of machines can mount.

```go
type Volume struct {
	// Unique name on the host, as given to CreateVolume.
	Name string `json:"name"`
	// Some running machine currently mounts the volume.
	Mounted bool `json:"mounted"`
	// Issued by the host when the volume is created; never reused.
	ID string `json:"id"`
	// Directory on the host that the volume serves: the supplied path, or the managed one.
	Path string `json:"path"`
}
```

### VolumeCheckpointMode

Source: [src/model/volume_gen.go#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/volume_gen.go#L10)

How a snapshot or fork treats the directories its machine has mounted.

```go
type VolumeCheckpointMode string
```

### VolumeName

Source: [src/model/volume_gen.go#L61](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/volume_gen.go#L61)

VolumeName is a volume referred to by name.

```go
type VolumeName string
```

### VolumeOptions

Source: [src/volumes.go#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/volumes.go#L12)

VolumeOptions are the optional arguments of CreateVolume; the zero value of a member selects its default.

```go
type VolumeOptions struct {
	// Path is an absolute directory on the host, which the host checks against the caller's own
	// access. Empty creates a managed directory, whose path the returned Volume reports.
	Path string
}
```

### VolumeRef

Source: [src/model/volume_gen.go#L56](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/model/volume_gen.go#L56)

VolumeRef names a volume: a \*Volume, which selects its exact generation, or a VolumeName, which selects whatever the host calls that name now.

```go
type VolumeRef interface {
	// contains filtered or unexported methods
}
```

## Constants and variables

Source: [src/models_alias_gen.go#L38](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L38)

```go
const MachineStateCleanupFailed = model.MachineStateCleanupFailed
```

Source: [src/models_alias_gen.go#L39](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L39)

```go
const MachineStateDestroyed = model.MachineStateDestroyed
```

Source: [src/models_alias_gen.go#L40](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L40)

```go
const MachineStateRunning = model.MachineStateRunning
```

Source: [src/models_alias_gen.go#L41](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L41)

```go
const MachineStateStopped = model.MachineStateStopped
```

Source: [src/models_alias_gen.go#L42](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L42)

```go
const NetworkStateConfigured = model.NetworkStateConfigured
```

Source: [src/models_alias_gen.go#L43](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L43)

```go
const NetworkStateConfiguring = model.NetworkStateConfiguring
```

Source: [src/models_alias_gen.go#L44](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L44)

```go
const NetworkStateLost = model.NetworkStateLost
```

Source: [src/models_alias_gen.go#L45](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L45)

```go
const NetworkStateUnknown = model.NetworkStateUnknown
```

Source: [src/models_alias_gen.go#L46](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L46)

```go
const VolumeCheckpointModeCopy = model.VolumeCheckpointModeCopy
```

Source: [src/models_alias_gen.go#L47](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/models_alias_gen.go#L47)

```go
const VolumeCheckpointModeShared = model.VolumeCheckpointModeShared
```

Source: [src/errors_reasons_gen.go#L9](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors_reasons_gen.go#L9)

```go
const (
	KindInternal                    ErrorKind = "internal"
	KindInvalidArgument             ErrorKind = "invalid-argument"
	KindNotFound                    ErrorKind = "not-found"
	KindAlreadyExists               ErrorKind = "already-exists"
	KindFailedPrecondition          ErrorKind = "failed-precondition"
	KindResourceExhausted           ErrorKind = "resource-exhausted"
	KindDeadlineExceeded            ErrorKind = "deadline-exceeded"
	KindUnavailable                 ErrorKind = "unavailable"
	KindVolumeInUse                 ErrorKind = "volume-in-use"
	KindNetworkUnavailable          ErrorKind = "network-unavailable"
	KindNetworkTimeout              ErrorKind = "network-timeout"
	KindAddressInUse                ErrorKind = "address-in-use"
	KindBridgeNotApproved           ErrorKind = "bridge-not-approved"
	KindUnsupportedForImageMachines ErrorKind = "unsupported-for-image-machines"
	KindRestartUnsupported          ErrorKind = "restart-unsupported"
	KindIncompatibleSnapshot        ErrorKind = "incompatible-snapshot"
	KindImageVerificationFailed     ErrorKind = "image-verification-failed"
	KindImageInUse                  ErrorKind = "image-in-use"
	KindRegistryNotPermitted        ErrorKind = "registry-not-permitted"
	KindRegistryDenied              ErrorKind = "registry-denied"
	KindImageNotFoundInRegistry     ErrorKind = "image-not-found-in-registry"
	KindFileNotFound                ErrorKind = "file-not-found"
	KindPathEscape                  ErrorKind = "path-escape"
	KindFileTooLarge                ErrorKind = "file-too-large"
	KindUnsupportedCapability       ErrorKind = "unsupported-capability"
	KindBuildFailed                 ErrorKind = "build-failed"
	KindCommitFailed                ErrorKind = "commit-failed"
	KindBuildContextInvalid         ErrorKind = "build-context-invalid"
)
```

Source: [src/errors.go#L27](https://github.com/tinfra-dev/nestlet/blob/sdks/go/v0.9.1/sdks/go/src/errors.go#L27)

ErrUnsupportedHost is returned when the host runs without the `system` configuration and does not serve machines.

```go
var ErrUnsupportedHost = errors.New("nestlet: host does not serve machines")
```
