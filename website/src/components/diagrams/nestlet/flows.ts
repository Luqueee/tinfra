import type { Flow } from '../flow-diagram';
const logo = '/images/nestlet/icon.svg';

export const runFlow: Flow = {
  title: 'A command travels from the terminal to a process inside a guest',
  description:
    'The CLI connects to the Nestlet host over a Unix socket. The host boots a Linux guest and reaches its agent over virtio-serial. The agent starts the command, and its output and exit status return to the terminal.',
  nodes: [
    { label: 'Your terminal', detail: 'nestlet run', icon: 'terminal' },
    { label: 'Nestlet host', detail: ['owns the machine', 'starts QEMU'], logo },
    { label: 'Linux guest', detail: ['its own kernel', 'agent inside'], icon: 'server' },
    { label: 'Your command', detail: ['uses the image', 'filesystem'], icon: 'code' },
  ],
  wires: ['gRPC, socket', 'gRPC, serial', 'start'],
  back: 'output',
};

export const diskFlow: Flow = {
  title: 'An OCI image becomes a reusable disk with one overlay per machine',
  description:
    'A preparation virtual machine applies the image layers to a disk. The disk is stored read-only with a checksum and reused. Each machine writes to its own overlay.',
  nodes: [
    {
      label: 'OCI image',
      detail: ['compressed layers', 'and configuration'],
      icon: 'download',
    },
    {
      label: 'Preparation VM',
      detail: ['applies the layers', 'away from the host'],
      icon: 'server',
    },
    { label: 'Prepared disk', detail: ['read-only', 'verified on reuse'], icon: 'storage' },
  ],
  wires: ['unpack', 'publish'],
  branches: [
    { label: 'Machine A', detail: ['its own overlay', 'deleted with it'], icon: 'snapshot' },
    { label: 'Machine B', detail: ['its own overlay', 'cannot see A'], icon: 'snapshot' },
  ],
};

export const ownershipFlow: Flow = {
  title: 'A machine is reclaimed after its owner disappears',
  description:
    'The program holds an owner stream open. When the process dies the stream ends, a grace period starts, and the host stops the virtual machine before releasing its disks and network.',
  nodes: [
    { label: 'Your program', detail: ['holds a stream', 'for each machine'], icon: 'code' },
    { label: 'Nestlet host', detail: ['sees the stream end', 'no client timer'], logo },
    { label: 'Grace period', detail: ['3 s by default', 'then it expires'], icon: 'clock' },
    {
      label: 'Reclaimed',
      detail: ['stop the VM first', 'then free its disks'],
      icon: 'storage',
    },
  ],
  wires: ['process dies', 'no owner', 'clean up'],
};
