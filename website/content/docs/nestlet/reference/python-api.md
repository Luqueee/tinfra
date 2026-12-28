---
title: Python API reference
description: Every public name of the nestlet Python package 0.9.1, with signatures, defaults and errors, taken from the published wheel.
group: SDKs
order: 46
languages: [python]
---

This page is generated from `nestlet==0.9.1` on PyPI: the names in `nestlet.__all__`, with their signatures and docstrings. For a walkthrough, start with the [Python SDK guide](/nestlet/python).

## Functions

### connect

Source: [nestlet/_client.py#L42](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_client.py#L42)

Makes a client. Nothing is opened until its first operation.

By default machines run in the engine inside this process. `socket_path`, or `NESTLET_SOCKET`,
selects a host that is already running instead. `data_dir`, or `NESTLET_DATA_DIR`, and
`image_cache_limit_mib` are for the embedded engine only.

```python
def connect(
    *,
    socket_path: str | os.PathLike[str] | None = None,
    data_dir: str | os.PathLike[str] | None = None,
    image_cache_limit_mib: int | None = None,
) -> Client
```

## Classes

### BuiltImage

Source: [nestlet/_facade/build.py#L13](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/build.py#L13)

The image a build produced and how the build went.

```python
class BuiltImage(Image):
    # The network mode applied: "none" or the approved network's name.
    network: str
    # How many steps the build reused from its cache.
    cached_steps: int
    # How many steps the build ran or reused, cached ones included.
    total_steps: int
    # Identity of the host that issued this handle.
    host_id: str
    # "sha256:<hex>" of the image manifest.
    digest: str
    # Local tags that point at this image; empty for an untagged image.
    tags: tuple[str, ...]
    # Sum of the manifest's config and layer sizes.
    size_bytes: int
    # Operating system the image runs on, from its config.
    os: str
    # CPU architecture the image runs on, from its config.
    architecture: str
    # Zero when the config records no creation time.
    created_at: datetime | None = None
```

#### BuiltImage.base

Starts the plan of a new image on `image`, or on a tag or digest.

```python
@staticmethod
def base(image: Image | str) -> ImagePlan
```

### Client

Source: [nestlet/_client.py#L16](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_client.py#L16)

One host, made by `connect`. Closing it destroys the machines it still owns.

It belongs to the event loop and the process that first used it.

```python
class Client(Resource):
    machines = Machines(session)
    images = Images(session)
    volumes = Volumes(session)
    snapshots = Snapshots(session)
    disks = Disks(session)
```

Works with `async with`.

#### Client.capabilities

What the host offers.

```python
async def capabilities() -> HostCapabilities
```

#### Client.close

Ends every operation, destroys the machines and closes the host. Safe to repeat.

```python
async def close() -> None
```

### Disks

Source: [nestlet/_resources.py#L154](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_resources.py#L154)

The sealed system disks of a host.

```python
class Disks
```

#### Disks.open

```python
async def open(id: str) -> SystemDisk
```

#### Disks.import_file

Copies a standalone QCOW2 image into the embedded engine's store under `id`.

```python
async def import_file(path: str | os.PathLike[str], *, id: str, role: str) -> SystemDisk
```

### ExecResult

Source: [nestlet/_facade/exec.py#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/exec.py#L12)

How a command ended and what it wrote.

```python
class ExecResult:
    # Standard output, up to the request's per-stream cap.
    stdout: bytes
    # Standard error, up to the request's per-stream cap.
    stderr: bytes
    # True when standard output went over the cap and the excess was dropped.
    stdout_truncated: bool
    # True when standard error went over the cap and the excess was dropped.
    stderr_truncated: bool
    # Exit status, set when the process exited by itself.
    exit_code: int | None = None
    # Number of the signal that ended the process, set when a signal did.
    signal: int | None = None
```

### FileWriteResult

Source: [nestlet/_facade/files.py#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/files.py#L10)

What a file write stored.

```python
class FileWriteResult:
    # Number of bytes stored.
    size_bytes: int
```

### ForkOptions

Source: [nestlet/_machines.py#L135](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L135)

The arguments of `Machines.fork`, which documents them.

```python
class ForkOptions(TypedDict):
    name: str | None
    cpus: int | None
    memory: str | None
    memory_mib: int | None
    network: NetworkPlan | Literal['dhcp'] | None
    volume_mode: VolumeCheckpointMode | Literal['shared', 'copy'] | None
```

### HostCapabilities

Source: [nestlet/_facade/capabilities.py#L10](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/capabilities.py#L10)

What the host reports it can do.

```python
class HostCapabilities:
    # Machines can be booted from sealed system disks (GetDisk, CreateMachine, SealMachine).
    system_disks: bool
    # Machines can be attached to an approved host bridge; see `bridges`.
    bridge_network: bool
    # Bridges the administrator approved. Empty when bridge networking is off.
    bridges: tuple[str, ...]
    # A running machine's disk can be captured live, so ForkMachine is available.
    live_disk_capture: bool
    # A running machine's memory can be saved and restored, so memory snapshots and RestoreSnapshot
    # are available. Implies live_disk_capture.
    memory_checkpoint: bool
    # CreateVolume and mounts in CreateMachine are available.
    volumes: bool
    # The image catalog RPCs are available.
    images: bool
    # Identity of this host's catalog; image handles carry it.
    host_id: str
    # Largest archive LoadImage accepts, in bytes. Zero when images are unavailable.
    max_archive_bytes: int
    # Upper bound, in milliseconds, between the loss of a machine's owner (its `OwnMachine` stream
    # ending or the connection going silent) and the host starting to destroy the running or stopped
    # machine; it also bounds how long a new machine waits for its first owner.
    machine_lease_ms: int
    # PullImage is available.
    image_pull: bool
    # Registries a pull may contact, as references name them.
    registries: tuple[str, ...]
    # DownloadMachineFile and UploadMachineFile are available.
    files: bool
    # Largest file DownloadMachineFile and UploadMachineFile move, in bytes. Zero when files are
    # unavailable.
    max_file_bytes: int
    # BuildImage is available.
    build: bool
    # Networks a build may ask for, besides none.
    build_networks: tuple[str, ...]
    # Largest build context BuildImage accepts, in bytes. Zero when builds are unavailable.
    max_context_bytes: int
    # PublishMachineImage is available (it needs the build VM).
    commit: bool
    # The bridge a network without a name selects; empty when none is configured.
    default_bridge: str | None = None
    # Explicit user-mode NAT is available.
    nat_network: bool
    # CreateMachineRequest.guest_tcp_port is available: user-mode NAT with host loopback forwards.
    tcp_forward: bool
    # RunMachineProcess is available. It also needs the machine's guest to run foreground processes
    # in the machine's process root, which a guest that lacks it refuses as `unsupported_capability`
    # naming `guest_foreground` (or `foreground`).
    machine_process: bool
    # CreateSnapshot can take a disk snapshot, and CreateMachine starts machines from one.
    disk_snapshots: bool
```

### Image

Source: [nestlet/_facade/image.py#L17](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/image.py#L17)

An OCI image in the host's verified local catalog. Host-scoped: only the host that issued it
accepts it. It is not a system disk; a machine boots it with `image`.

```python
class Image(ImageBase):
    # Identity of the host that issued this handle.
    host_id: str
    # "sha256:<hex>" of the image manifest.
    digest: str
    # Local tags that point at this image; empty for an untagged image.
    tags: tuple[str, ...]
    # Sum of the manifest's config and layer sizes.
    size_bytes: int
    # Operating system the image runs on, from its config.
    os: str
    # CPU architecture the image runs on, from its config.
    architecture: str
    # Zero when the config records no creation time.
    created_at: datetime | None = None
```

#### Image.base

Starts the plan of a new image on `image`, or on a tag or digest.

```python
@staticmethod
def base(image: Image | str) -> ImagePlan
```

### ImageDetail

Source: [nestlet/_facade/image.py#L51](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/image.py#L51)

An image with its layers and its config.

```python
class ImageDetail:
    # The image this detail describes.
    image: Image
    # The layers of the image, in manifest order.
    layers: tuple[ImageLayer, ...]
    # The image config as JSON; it is never executed.
    config: Any
```

### ImageLayer

Source: [nestlet/_facade/image.py#L39](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/image.py#L39)

One layer of an image.

```python
class ImageLayer:
    # Digest of the layer blob.
    digest: str
    # Size of the layer blob, in bytes.
    size_bytes: int
    # Media type of the layer blob.
    media_type: str
```

### ImagePlan

Source: [nestlet/_plans.py#L47](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_plans.py#L47)

An image described by a base and the steps on it; make one with `Image.base`.

Every method returns a new plan. Nothing is read or sent until `client.images.build`.

```python
class ImagePlan
```

#### ImagePlan.run

Runs a shell command line, or one program with its literal arguments.

```python
def run(command: str | Sequence[str]) -> ImagePlan
```

#### ImagePlan.env

Sets environment variables.

```python
def env(vars: Mapping[str, str]) -> ImagePlan
```

#### ImagePlan.workdir

Sets the working directory.

```python
def workdir(path: str) -> ImagePlan
```

#### ImagePlan.copy

Copies `source`, relative to the build context, to `destination` in the image.

```python
def copy(source: str, destination: str) -> ImagePlan
```

### Images

Source: [nestlet/_images.py#L36](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_images.py#L36)

The images of a host.

```python
class Images
```

#### Images.pull

Downloads an image from a registry and tags it with its reference.

```python
async def pull(reference: str, *, platform: str | None = None) -> Image
```

#### Images.load

Adds the image of an OCI layout tar, which the host verifies.

```python
async def load(path: str | os.PathLike[str], *, tag: str | None = None) -> Image
```

#### Images.save

Writes an image as an OCI layout tar to a new file, which appears once it is complete.

```python
async def save(image: Image | str, path: str | os.PathLike[str]) -> None
```

#### Images.list

```python
async def list() -> List[Image]
```

#### Images.inspect

The layers and configuration of an image.

```python
async def inspect(image: Image | str) -> ImageDetail
```

#### Images.tag

Points a tag at an image; a tag that moves leaves its old image in place.

```python
async def tag(image: Image | str, tag: str) -> Image
```

#### Images.remove

Removes a tag; with an `Image` or a digest, the image and every tag on it.

```python
async def remove(image: Image | str) -> RemoveReport
```

#### Images.prune

Deletes the images without a tag that no machine uses.

```python
async def prune() -> PruneReport
```

#### Images.commit

Publishes the disk of a stopped image machine as a new image.

```python
async def commit(machine: MachineRef | str, tag: str) -> Image
```

#### Images.build

Builds a plan, or the Dockerfile at a path, in an isolated machine of the host.

`context` is the directory files are copied from: for a Dockerfile its own by default, and
required by a plan that copies. `ignore` adds patterns to the context's `.dockerignore`.

```python
async def build(
    plan: ImagePlan | None = None,
    *,
    tag: str,
    dockerfile: str | os.PathLike[str] | None = None,
    context: str | os.PathLike[str] | None = None,
    ignore: Sequence[str] = (),
    network: str | None = None,
    cache: bool = True,
    timeout: float | None = None,
) -> BuiltImage
```

### Machine

Source: [nestlet/_machines.py#L284](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L284)

A machine of this program. It ends with its `async with` block, `destroy` or its client.

```python
class Machine(MachineObserver, Resource):
    id: str
    name: str | None
    state: MachineState
    # The mounts of a running machine; none once it has stopped.
    mounts: tuple[MachineMount, ...]
    # The digest of the image it booted; None for a system disk.
    image_digest: str | None
    # What the guest last confirmed about its network.
    network: MachineNetwork | None
    # The confirmed IPv4 address of the guest.
    ip: str | None
    # The loopback endpoint of the forwarded port, while the machine runs.
    #
    # It does not mean that the service in the guest is ready.
    forward: MachineForward | None
    files = MachineFiles(session, self.id)
    # What a machine made by `restore` still shares with its snapshot.
    restored: RestoreReport | None
```

Works with `async with`.

#### Machine.refresh

Asks the host for the state of the machine.

```python
async def refresh() -> None
```

#### Machine.workload

The workload of `Machine.start_workload`, if one was started.

```python
async def workload() -> WorkloadStatus | None
```

#### Machine.spawn

Starts an interactive process in the running machine.

`argv` are literal arguments, without a shell; `image_default` runs the command of the
image instead. `env` is added to the environment of the machine, which inherits nothing
from this process. `user` is `name[:group]`. With a `terminal`, error output comes through
`stdout`.

```python
def spawn(
    argv: Sequence[str] = (),
    *,
    env: Mapping[str, str] | None = None,
    cwd: str | None = None,
    user: str | None = None,
    stdin: bool = False,
    terminal: TerminalSize | None = None,
    image_default: bool = False,
) -> Pending[Process]
```

#### Machine.start

Starts a machine without a client, with the options of `Machines.start`.

It runs on a host of its own, chosen as `connect` does without arguments. That host ends
with the machine, and so does anything forked from it: use `connect` to share one.

```python
@classmethod
def start(**options: Unpack[StartOptions]) -> Pending[Machine]
```

#### Machine.exec

Runs a command as root and returns when it ends or a limit is reached.

A string is a line for the guest's shell; a sequence is one program and its arguments.

```python
async def exec(
    command: str | Sequence[str],
    *,
    timeout: float | None = None,
    max_output_bytes: int | None = None,
) -> ExecResult
```

#### Machine.stop

Shuts the guest down and keeps its disk, for `restart`, `seal` or `images.commit`.

```python
async def stop() -> None
```

#### Machine.restart

Boots the stopped machine again from its disk; memory and processes are gone.

```python
async def restart(*, start_timeout: float | None = None) -> None
```

#### Machine.destroy

Discards the machine and everything it owns. Safe to repeat.

Cancelling the caller does not stop it. After `Machine.start` it also ends the machine's
own host.

```python
async def destroy() -> None
```

#### Machine.delete

`destroy`, but for the host of `Machine.start`. Internal.

```python
async def delete() -> None
```

#### Machine.abandon

Stops keeping the machine alive, without destroying it.

The host reclaims it some time later, and closing the client no longer destroys it.

```python
def abandon() -> None
```

#### Machine.seal

Shuts the machine down and publishes its disk as a new system disk.

```python
async def seal(disk_id: str) -> SystemDisk
```

#### Machine.commit

Publishes the disk of this stopped image machine as a new image.

```python
async def commit(tag: str) -> Image
```

#### Machine.snapshot

Saves the machine, as `Snapshots.create` does, and keeps it running.

```python
async def snapshot(name: str, **options: Unpack[SnapshotOptions]) -> Snapshot
```

#### Machine.fork

Starts a copy of this running machine, as `Machines.fork` does.

```python
def fork(**options: Unpack[ForkOptions]) -> Pending[Machine]
```

#### Machine.start_workload

Starts the one primary workload, which does not depend on this program's connection.

`release_on_exit` destroys the machine when the workload ends. Repeating a `request_id`
returns the workload it started.

```python
async def start_workload(
    argv: Sequence[str] = (),
    *,
    image_default: bool = False,
    env: Mapping[str, str] | None = None,
    cwd: str | None = None,
    user: str | None = None,
    release_on_exit: bool = False,
    request_id: str | None = None,
) -> WorkloadStatus
```

#### Machine.renew_lease

Extends the lease of a machine started with `lease`; returns the seconds it has left.

```python
async def renew_lease() -> float | None
```

### MachineFiles

Source: [nestlet/_machines.py#L503](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L503)

Files of a running machine.

```python
class MachineFiles
```

#### MachineFiles.read

Reads a whole file into memory.

```python
async def read(path: str, *, max_bytes: int | None = None) -> bytes
```

#### MachineFiles.write

Creates or atomically replaces a file; text is written as UTF-8.

The directory must exist, and a link at `path` is refused.

```python
async def write(
    path: str,
    data: bytes | str,
    *,
    mode: int | None = None,
) -> FileWriteResult
```

#### MachineFiles.upload

Writes the content of a local regular file; one that changes meanwhile is an error.

```python
async def upload(
    local_path: str | os.PathLike[str],
    remote_path: str,
    *,
    mode: int | None = None,
) -> FileWriteResult
```

### MachineForward

Source: [nestlet/_facade/network.py#L56](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/network.py#L56)

Where a forward is published: always the host's IPv4 loopback address. The endpoint is
allocated before the machine starts and only reported once the VM has started with it; it says
nothing about whether a service in the guest is ready.

```python
class MachineForward:
    # Host address the forward listens on: "127.0.0.1".
    address: str
    # Host port allocated for the forward.
    port: int
    # The guest port it reaches.
    guest_port: int
```

### MachineMount

Source: [nestlet/_facade/volume.py#L36](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/volume.py#L36)

A volume mounted in a machine at a guest path.

```python
class MachineMount:
    # Name of the volume to mount, in the format of CreateVolumeRequest.name.
    volume: str
    # Absolute, normalized guest path with no traversal; mounts of one machine never overlap.
    path: str
    # Presence is required: false mounts read-write, true read-only. The host always reports it.
    read_only: bool
    # Owner the guest sees on the mounted files. Absent is 0; the host always reports it.
    guest_uid: int
    # Group the guest sees on the mounted files. Absent is 0; the host always reports it.
    guest_gid: int
```

### MachineNetwork

Source: [nestlet/_facade/network.py#L27](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/network.py#L27)

The latest guest observation of a machine's network. Address, prefix, gateway and DNS are set
only when the state is `configured`; in every other state they are absent, never the old values.
A confirmed address says nothing about whether a service on it is ready.

```python
class MachineNetwork:
    # Where the guest's address configuration stands.
    state: NetworkState
    # The requested mode: "dhcp", "static" or "nat".
    mode: Literal['dhcp', 'static', 'nat']
    # IPv4 address without prefix; empty unless CONFIGURED.
    address: str | None = None
    # Prefix length of `address`; absent unless CONFIGURED.
    prefix: int | None = None
    # IPv4 gateway; empty unless CONFIGURED.
    gateway: str | None = None
    # IPv4 resolvers; empty unless CONFIGURED.
    dns: tuple[str, ...]
    # MAC of the guest NIC, always known.
    mac: str
    # Short reason when the state is not CONFIGURED (for example "duplicate address").
    detail: str | None = None
    # When the host last heard from the guest; absent when it has not heard from it (the machine is
    # not running or the guest has not been observed yet).
    observed_at: datetime | None = None
```

### MachineObserver

Source: [nestlet/_machines.py#L146](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L146)

A machine seen without owning it: nothing here keeps it alive or destroys it.

The properties are what the host last said; `refresh` asks again.

```python
class MachineObserver(MachineRef):
    id: str
    name: str | None
    state: MachineState
    # The mounts of a running machine; none once it has stopped.
    mounts: tuple[MachineMount, ...]
    # The digest of the image it booted; None for a system disk.
    image_digest: str | None
    # What the guest last confirmed about its network.
    network: MachineNetwork | None
    # The confirmed IPv4 address of the guest.
    ip: str | None
    # The loopback endpoint of the forwarded port, while the machine runs.
    #
    # It does not mean that the service in the guest is ready.
    forward: MachineForward | None
```

#### MachineObserver.refresh

Asks the host for the state of the machine.

```python
async def refresh() -> None
```

#### MachineObserver.workload

The workload of `Machine.start_workload`, if one was started.

```python
async def workload() -> WorkloadStatus | None
```

#### MachineObserver.spawn

Starts an interactive process in the running machine.

`argv` are literal arguments, without a shell; `image_default` runs the command of the
image instead. `env` is added to the environment of the machine, which inherits nothing
from this process. `user` is `name[:group]`. With a `terminal`, error output comes through
`stdout`.

```python
def spawn(
    argv: Sequence[str] = (),
    *,
    env: Mapping[str, str] | None = None,
    cwd: str | None = None,
    user: str | None = None,
    stdin: bool = False,
    terminal: TerminalSize | None = None,
    image_default: bool = False,
) -> Pending[Process]
```

### MachineReply

Source: [nestlet/_facade/machine.py#L26](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/machine.py#L26)

A machine booted by the host: its identity and the last state the host reported for it.

```python
class MachineReply:
    # Identity the host assigned to the machine; never a name.
    id: str
    # Name given when the machine was started; empty when none was.
    name: str | None = None
    # The last state the host reported.
    state: MachineState
    # Effective mounts of a running machine; empty once it has stopped.
    mounts: tuple[MachineMount, ...]
    # Digest of the image the machine booted, empty for a system disk.
    image_digest: str | None = None
    # What the guest reports about its network, observed by the host while the machine runs; absent
    # for a machine without a network. Never a stale address: when the guest cannot be asked, the
    # state says so and the address is empty.
    network: MachineNetwork | None = None
    # Where the requested forward is published; present only while the machine is RUNNING, and
    # absent once it has stopped or failed to start. Never implies application readiness.
    forward: MachineForward | None = None
```

### MachineState

Source: [nestlet/_facade/machine.py#L17](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/machine.py#L17)

The last state the host reported for a machine.

```python
class MachineState(StrEnum):
    RUNNING = 'running'
    STOPPED = 'stopped'
    DESTROYED = 'destroyed'
    CLEANUP_FAILED = 'cleanup-failed'
```

### Machines

Source: [nestlet/_machines.py#L573](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L573)

The machines of a host.

```python
class Machines
```

#### Machines.start

Boots a machine on a disk of its own.

Args:
image: An image of the host, or a tag or digest. Its command is not run.
system: A sealed system disk, or its id.
snapshot: A snapshot taken without memory, or its name.
cpus: By default 1, or what the source of the snapshot had.
memory: A size such as `"512MiB"` or `"2GB"`, rounded up to whole MiB. By default
512 MiB, or what the source of the snapshot had. `memory_mib` is the same in MiB.
network: A plan from `Network`; none by default.
mounts: The volumes the guest sees, and where.
network_timeout: Seconds to wait for the guest to confirm its address.
forward: A TCP port of the guest to publish on this computer's loopback address.
lease: The host destroys it unless `renew_lease` is called in time, instead of when
this program's connection ends.
detached: It outlives this client; only on a host in another process.

```python
def start(
    *,
    image: Image | str | None = None,
    system: SystemDisk | str | None = None,
    snapshot: Snapshot | str | None = None,
    name: str | None = None,
    cpus: int | None = None,
    memory: str | None = None,
    memory_mib: int | None = None,
    network: NetworkPlan | Literal['dhcp'] | None = None,
    mounts: Sequence[Mount] = (),
    network_timeout: float | None = None,
    start_timeout: float | None = None,
    forward: int | None = None,
    lease: bool = False,
    detached: bool = False,
) -> Pending[Machine]
```

#### Machines.fork

Starts a copy of a running machine with a cold boot from its disk.

`volume_mode` says whether the copy mounts the same volumes or copies of them; it is
required when the source has mounts. CPUs and memory are those of the source by default.

```python
def fork(
    source: MachineRef | str,
    *,
    name: str | None = None,
    cpus: int | None = None,
    memory: str | None = None,
    memory_mib: int | None = None,
    network: NetworkPlan | Literal['dhcp'] | None = None,
    volume_mode: VolumeCheckpointMode | Literal['shared', 'copy'] | None = None,
) -> Pending[Machine]
```

#### Machines.restore

Continues a snapshot taken with its memory, in a new machine. Never a cold boot.

```python
def restore(
    snapshot: Snapshot | str,
    *,
    name: str | None = None,
    start_timeout: float | None = None,
) -> Pending[Machine]
```

#### Machines.list

Every machine of the caller on the host, including those of other clients.

```python
async def list() -> builtins.list[MachineReply]
```

#### Machines.open

Watches a machine that something else owns.

```python
async def open(id: str) -> MachineObserver
```

#### Machines.renew_lease

Extends the lease of a machine by id; returns the seconds it has left.

```python
async def renew_lease(id: str) -> float | None
```

#### Machines.delete

Destroys a machine by id, such as a detached one.

```python
async def delete(id: str) -> None
```

### Mount

Source: [nestlet/_plans.py#L138](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_plans.py#L138)

A directory volume at a path of the guest. Any number of machines can mount one volume.

```python
class Mount:
    volume: Volume | str
    path: str
    read_only: bool = False
    guest_uid: int = 0
    guest_gid: int = 0
```

### Network

Source: [nestlet/_plans.py#L96](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_plans.py#L96)

Makes network plans. The host validates bridges and addresses.

```python
class Network
```

#### Network.dhcp

An address from the DHCP service of a host bridge, by default the host's default one.

```python
@staticmethod
def dhcp(bridge: str | None = None) -> NetworkPlan
```

#### Network.static

A fixed IPv4 address in CIDR form on a host bridge.

```python
@staticmethod
def static(
    address: str,
    gateway: str,
    *,
    dns: Sequence[str] = (),
    bridge: str | None = None,
) -> NetworkPlan
```

#### Network.nat

User-mode NAT: the guest reaches the outside, nothing reaches the guest.

Only offered when the host's capabilities say so; it is never a fallback.

```python
@staticmethod
def nat() -> NetworkPlan
```

### NetworkPlan

Source: [nestlet/_plans.py#L82](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_plans.py#L82)

How a machine attaches to a network; make one with `Network`.

The addressing is only requested: `machine.network` reports what the guest confirmed.

```python
class NetworkPlan:
    mode: Literal['dhcp', 'static', 'nat']
    bridge: str | None = None
    address: str | None = None
    gateway: str | None = None
    dns: tuple[str, ...] = ()
```

### NetworkState

Source: [nestlet/_facade/network.py#L16](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/network.py#L16)

`configuring`: no address yet. `configured`: the guest confirmed one. `lost`: it had one and
lost it. `unknown`: the guest cannot be asked.

```python
class NetworkState(StrEnum):
    CONFIGURING = 'configuring'
    CONFIGURED = 'configured'
    LOST = 'lost'
    UNKNOWN = 'unknown'
```

### Pending

Source: [nestlet/_aio.py#L89](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_aio.py#L89)

Something on its way.

`async with` releases it at the end of the block; `await` leaves that to the caller.

```python
class Pending(Generic[R])
```

Works with `async with`. Can be awaited.

### Process

Source: [nestlet/_process.py#L107](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_process.py#L107)

A process of a running machine. It ends with its `async with` block, or by `kill`.

Read `stdout` and `stderr` together: output that nobody reads is held up to a bound, and then
the process waits.

```python
class Process(Resource):
    # The input of a process started with `stdin=True`.
    stdin: ProcessInput
    # What the process writes; with a terminal, its error output too.
    stdout: ProcessOutput
    stderr: ProcessOutput
```

Works with `async with`.

#### Process.wait

Waits until the process ends, which it may not while its output is unread.

```python
async def wait() -> ProcessExit
```

#### Process.resize

Changes the size of the terminal.

```python
async def resize(size: TerminalSize) -> None
```

#### Process.kill

Ends the process at once. Does nothing once it has ended.

```python
def kill() -> None
```

### ProcessExit

Source: [nestlet/_process.py#L31](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_process.py#L31)

How a process ended: an exit code, a signal, or neither for one ended by `kill`.

```python
class ProcessExit:
    exit_code: int | None
    signal: int | None
```

### ProcessInput

Source: [nestlet/_process.py#L209](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_process.py#L209)

The standard input of a process.

```python
class ProcessInput
```

#### ProcessInput.write

Sends `data`, text as UTF-8, waiting while the process does not read it.

```python
async def write(data: bytes | str) -> None
```

#### ProcessInput.close

Ends the input. Does nothing once the process has ended.

```python
async def close() -> None
```

### ProcessOutput

Source: [nestlet/_process.py#L232](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_process.py#L232)

An output of a process: iterate over it for the parts as they come, or `read` it all.

```python
class ProcessOutput
```

Works with `async for`.

#### ProcessOutput.read

Everything until the end.

```python
async def read() -> bytes
```

### PruneReport

Source: [nestlet/_facade/image.py#L73](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/image.py#L73)

What an image prune deleted.

```python
class PruneReport:
    # Digests of the images that were deleted.
    removed_digests: tuple[str, ...]
    # Bytes the deletion freed on the host.
    reclaimed_bytes: int
```

### RemoveReport

Source: [nestlet/_facade/image.py#L63](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/image.py#L63)

What an image removal deleted.

```python
class RemoveReport:
    # The image that was removed or untagged.
    image: Image
    # False when only a tag was removed.
    content_deleted: bool
```

### RestoreReport

Source: [nestlet/_facade/snapshot.py#L53](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/snapshot.py#L53)

A machine restored from a snapshot and what it still shares with its source.

```python
class RestoreReport:
    # True only when the guest confirmed that its clock was set to the host's current time.
    clock_refreshed: bool
    # Identity attributes the restored machine still shares with the source and with other restores
    # of the same snapshot, for example machine-id, ssh-host-keys, hostname, entropy and boot-id. Only
    # guest-confirmed changes are ever left out.
    shared_identity: tuple[str, ...]
```

### Snapshot

Source: [nestlet/_facade/snapshot.py#L14](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/snapshot.py#L14)

A machine's disk, or its disk and memory, at one instant, kept by the host. It can hold
credentials.

```python
class Snapshot:
    # Name given by the caller; unique among the caller's snapshots of both kinds.
    name: str
    # ID of the machine the snapshot was taken from.
    source_machine_id: str
    # The sealed generation the source was started from; empty for any other source.
    disk_id: str | None = None
    # Virtual CPUs of the source machine.
    cpus: int
    # Memory of the source machine, in MiB.
    memory_mib: int
    # What a restore must find unchanged on the host: backend, machine type, CPU, versions. Empty
    # for a disk snapshot, which starts with a cold boot.
    compatibility: Mapping[str, str]
    # Whether guest memory is included: RestoreSnapshot starts machines from a snapshot with
    # memory, and CreateMachine from one without. The files are private to the host user, but memory
    # and disk can both contain credentials.
    contains_memory: bool
    # Issued by the host when the snapshot is taken; never reused.
    id: str
    # When the snapshot was taken.
    created_at: datetime
    # Space the snapshot's own files take on the host, in bytes. The disk of the image that a disk
    # snapshot shares with others is not counted.
    size_bytes: int
    # Digest of the image the source runs; empty for a system disk machine.
    image_digest: str | None = None
    # The reference that image was started by; empty for a system disk machine.
    image_reference: str | None = None
```

### SnapshotOptions

Source: [nestlet/_resources.py#L74](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_resources.py#L74)

```python
class SnapshotOptions(TypedDict):
    # Also saves the memory, for `restore`. Not available for a machine that runs an image.
    memory: bool
    timeout: float | None
    # What a snapshot with memory does with mounted volumes: refer to them, or copy them.
    volume_mode: VolumeCheckpointMode | Literal['shared', 'copy'] | None
```

### Snapshots

Source: [nestlet/_resources.py#L82](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_resources.py#L82)

The snapshots of a host.

```python
class Snapshots
```

#### Snapshots.create

Saves the disk of a running machine under a name and keeps the machine running.

A snapshot of the disk stays until it is removed; one with `memory` lives as long as the
host's session.

```python
async def create(
    source: MachineRef | str,
    name: str,
    **options: Unpack[SnapshotOptions],
) -> Snapshot
```

#### Snapshots.list

```python
async def list() -> list[Snapshot]
```

#### Snapshots.open

```python
async def open(snapshot: Snapshot | str) -> Snapshot
```

#### Snapshots.remove

Deletes a snapshot. Machines started or restored from it keep running.

```python
async def remove(snapshot: Snapshot | str) -> Snapshot
```

### StartOptions

Source: [nestlet/_machines.py#L116](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L116)

The arguments of `Machines.start`, which documents them.

```python
class StartOptions(TypedDict):
    image: Image | str | None
    system: SystemDisk | str | None
    snapshot: Snapshot | str | None
    name: str | None
    cpus: int | None
    memory: str | None
    memory_mib: int | None
    network: NetworkPlan | Literal['dhcp'] | None
    mounts: Sequence[Mount]
    network_timeout: float | None
    start_timeout: float | None
    forward: int | None
    lease: bool
    detached: bool
```

### SystemDisk

Source: [nestlet/_facade/system_disk.py#L12](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/system_disk.py#L12)

One sealed generation of a system disk.

```python
class SystemDisk:
    # Generation ID, unique in the host's store.
    id: str
    # Empty for an imported base.
    parent_id: str | None = None
    # sha256 of the whole backing chain, lowercase hex.
    digest: str
```

### TerminalSize

Source: [nestlet/_process.py#L39](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_process.py#L39)

```python
class TerminalSize:
    rows: int
    cols: int
```

### Volume

Source: [nestlet/_facade/volume.py#L22](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/volume.py#L22)

A named host directory registered by its owner, which any number of machines can mount.

```python
class Volume:
    # Unique name on the host, as given to CreateVolume.
    name: str
    # Some running machine currently mounts the volume.
    mounted: bool
    # Issued by the host when the volume is created; never reused.
    id: str
    # Directory on the host that the volume serves: the supplied path, or the managed one.
    path: str
```

### VolumeCheckpointMode

Source: [nestlet/_facade/volume.py#L15](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/volume.py#L15)

How a snapshot or fork treats the directories its machine has mounted.

```python
class VolumeCheckpointMode(StrEnum):
    SHARED = 'shared'
    COPY = 'copy'
```

### Volumes

Source: [nestlet/_resources.py#L30](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_resources.py#L30)

The directory volumes of a host.

```python
class Volumes
```

#### Volumes.create

Creates a volume, in the host's own directory or for the existing directory `path`.

```python
async def create(name: str, *, path: str | os.PathLike[str] | None = None) -> Volume
```

#### Volumes.open

Finds a volume by name; one that was created again is not the volume of an old handle.

```python
async def open(volume: Volume | str) -> Volume
```

#### Volumes.remove

Deletes a volume that no machine mounts. A directory of the caller keeps its files.

```python
async def remove(volume: Volume | str) -> Volume
```

### WorkloadState

Source: [nestlet/_machines.py#L76](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L76)

```python
class WorkloadState(StrEnum):
    STARTING = 'starting'
    RUNNING = 'running'
    EXITED = 'exited'
    FAILED = 'failed'
```

### WorkloadStatus

Source: [nestlet/_machines.py#L83](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_machines.py#L83)

The primary workload of a machine, as the host last saw it.

```python
class WorkloadStatus:
    state: WorkloadState
    exit: ProcessExit | None
    failure: str | None
    cleanup_failure: str | None
    release_on_exit: bool
```

## Errors

### ConfigError

Source: [nestlet/_errors.py#L40](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L40)

An argument or environment variable is wrong. Raised before anything is sent.

```python
class ConfigError(NestletError, ValueError):
    kind = ErrorKind.INVALID_ARGUMENT
    reason = 'invalid_argument'
    field = field
    problem = problem
```

### EngineError

Source: [nestlet/_errors.py#L55](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L55)

The embedded engine is missing, was modified, or cannot start on this machine.

```python
class EngineError(NestletError)
```

### ErrorKind

Source: [nestlet/_facade/errors_reasons.py#L8](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_facade/errors_reasons.py#L8)

What an SDK error says about a failure.

```python
class ErrorKind(StrEnum):
    INTERNAL = 'internal'
    INVALID_ARGUMENT = 'invalid-argument'
    NOT_FOUND = 'not-found'
    ALREADY_EXISTS = 'already-exists'
    FAILED_PRECONDITION = 'failed-precondition'
    RESOURCE_EXHAUSTED = 'resource-exhausted'
    DEADLINE_EXCEEDED = 'deadline-exceeded'
    UNAVAILABLE = 'unavailable'
    VOLUME_IN_USE = 'volume-in-use'
    NETWORK_UNAVAILABLE = 'network-unavailable'
    NETWORK_TIMEOUT = 'network-timeout'
    ADDRESS_IN_USE = 'address-in-use'
    BRIDGE_NOT_APPROVED = 'bridge-not-approved'
    UNSUPPORTED_FOR_IMAGE_MACHINES = 'unsupported-for-image-machines'
    RESTART_UNSUPPORTED = 'restart-unsupported'
    INCOMPATIBLE_SNAPSHOT = 'incompatible-snapshot'
    IMAGE_VERIFICATION_FAILED = 'image-verification-failed'
    IMAGE_IN_USE = 'image-in-use'
    REGISTRY_NOT_PERMITTED = 'registry-not-permitted'
    REGISTRY_DENIED = 'registry-denied'
    IMAGE_NOT_FOUND_IN_REGISTRY = 'image-not-found-in-registry'
    FILE_NOT_FOUND = 'file-not-found'
    PATH_ESCAPE = 'path-escape'
    FILE_TOO_LARGE = 'file-too-large'
    UNSUPPORTED_CAPABILITY = 'unsupported-capability'
    BUILD_FAILED = 'build-failed'
    COMMIT_FAILED = 'commit-failed'
    BUILD_CONTEXT_INVALID = 'build-context-invalid'
```

### NestletError

Source: [nestlet/_errors.py#L36](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L36)

The base of every exception this package raises on purpose.

```python
class NestletError(Exception)
```

### OperationError

Source: [nestlet/_errors.py#L67](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L67)

The engine or host refused or failed an operation.

The host's own text is only in `detail`, and only for image builds and commits, where it is the
unsanitized output of the failing step and can contain secrets, and for a network timeout.

```python
class OperationError(NestletError):
    # The method that failed, such as `start` or `images.pull`.
    operation: str = operation
    # The gRPC status code.
    code: int = code
    # What happened; what a program should branch on.
    kind: ErrorKind = kind or _CODE_KINDS.get(code, ErrorKind.INTERNAL)
    # The host's stable reason, such as `volume_in_use`; None when it gave none.
    reason: str | None = reason
    # The host's structured details, such as the name of the volume. Can include caller input.
    metadata: Mapping[str, str] = dict(metadata or {})
    detail: str | None = detail
    # The host property that changed, when `kind` is `incompatible-snapshot`.
    property: str | None = changed if self.kind is ErrorKind.INCOMPATIBLE_SNAPSHOT and _PROPERTY.fullmatch(changed) else None
```

### ProtocolError

Source: [nestlet/_errors.py#L63](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L63)

The host sent a reply this package cannot read.

```python
class ProtocolError(NestletError)
```

### UnsupportedHostError

Source: [nestlet/_errors.py#L59](https://github.com/tinfra-dev/nestlet/blob/sdks/python/v0.9.1/sdks/python/src/nestlet/_errors.py#L59)

The host does not serve machines, or is too old for the operation.

```python
class UnsupportedHostError(NestletError)
```
