export const nestletRevision = 'af93f2673c9ee6e2a54e99659fd265ed4824d28e';
export type NestletDiagramKind =
  | 'goal'
  | 'contract'
  | 'bindings'
  | 'run'
  | 'disk'
  | 'copies'
  | 'ownership';

export const nestletDiagramSources: Record<
  NestletDiagramKind,
  { label: string; path: string; line: number; endLine: number }[]
> = {
  goal: [
    {
      label: 'Docker inside a machine, as proposed',
      path: 'web/app/features/inside/inside.tsx',
      line: 97,
      endLine: 108,
    },
    {
      label: 'Docker left for a later change',
      path: 'openspec/changes/archive/2026-12-11-guest-networking/design.md',
      line: 35,
      endLine: 35,
    },
  ],
  contract: [
    {
      label: 'Public contract',
      path: 'api/nestlet/machines/v1/machines.proto',
      line: 19,
      endLine: 19,
    },
    {
      label: 'gRPC server of nestletd',
      path: 'crates/nestlet-runtime/src/host_grpc/serve.rs',
      line: 554,
      endLine: 557,
    },
    {
      label: 'Embedded calls to the same service',
      path: 'crates/nestlet-runtime/src/embedded.rs',
      line: 184,
      endLine: 241,
    },
    {
      label: 'Embedded or explicit host',
      path: 'sdks/typescript/src/host/index.ts',
      line: 7,
      endLine: 26,
    },
  ],
  bindings: [
    { label: 'C interface', path: 'crates/nestlet-ffi/include/nestlet.h', line: 59, endLine: 75 },
    {
      label: 'Dispatch by method and mode',
      path: 'crates/nestlet-ffi/src/lib.rs',
      line: 375,
      endLine: 413,
    },
    { label: 'Node-API addon', path: 'crates/nestlet-node/src/lib.rs', line: 222, endLine: 255 },
    { label: 'Python ctypes', path: 'sdks/python/src/nestlet/_native.py', line: 94, endLine: 118 },
    { label: 'Go cgo', path: 'sdks/go/src/embedded_linux.go', line: 5, endLine: 10 },
    {
      label: 'Sealed engine files',
      path: 'crates/nestlet-runtime/src/verified_engine.rs',
      line: 170,
      endLine: 268,
    },
  ],
  run: [
    {
      label: 'gRPC over the serial stream',
      path: 'crates/nestlet-runtime/src/control.rs',
      line: 230,
      endLine: 299,
    },
    {
      label: 'Control port of the guest',
      path: 'crates/nestlet-vmm/src/qemu/launch.rs',
      line: 286,
      endLine: 297,
    },
    {
      label: 'Host side of the control session',
      path: 'crates/nestlet-runtime/src/lifecycle.rs',
      line: 1380,
      endLine: 1393,
    },
    {
      label: 'Agent negotiation',
      path: 'crates/nestlet-agent/src/service.rs',
      line: 110,
      endLine: 122,
    },
  ],
  disk: [
    {
      label: 'Preparation VM',
      path: 'crates/nestlet-runtime/src/guest_oci.rs',
      line: 343,
      endLine: 618,
    },
    {
      label: 'Verified reuse of a prepared disk',
      path: 'crates/nestlet-runtime/src/guest_oci/cache.rs',
      line: 337,
      endLine: 353,
    },
    {
      label: 'Read-only publication',
      path: 'crates/nestlet-runtime/src/guest_oci/cache.rs',
      line: 355,
      endLine: 392,
    },
  ],
  copies: [
    {
      label: 'Fork from a live disk',
      path: 'crates/nestlet-runtime/src/host_grpc/machines.rs',
      line: 1994,
      endLine: 2070,
    },
    {
      label: 'Disk snapshot',
      path: 'crates/nestlet-runtime/src/host_grpc/machines/snapshots.rs',
      line: 488,
      endLine: 524,
    },
    {
      label: 'Memory restore',
      path: 'crates/nestlet-runtime/src/host_grpc/machines/snapshots.rs',
      line: 636,
      endLine: 781,
    },
  ],
  ownership: [
    {
      label: 'Owner stream',
      path: 'crates/nestlet-runtime/src/host_grpc/machines.rs',
      line: 2942,
      endLine: 3012,
    },
    {
      label: 'Longest time without an owner',
      path: 'crates/nestlet-runtime/src/host_grpc/machines.rs',
      line: 825,
      endLine: 841,
    },
    {
      label: 'Reclaiming unowned machines',
      path: 'crates/nestlet-runtime/src/host_grpc/machines.rs',
      line: 2348,
      endLine: 2373,
    },
    {
      label: 'Children that die with the process',
      path: 'crates/nestlet-vmm/src/spawner.rs',
      line: 1,
      endLine: 8,
    },
  ],
};
