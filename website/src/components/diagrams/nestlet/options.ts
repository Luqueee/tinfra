import type { FlowOption } from '../flow-diagram';
const logo = '/images/nestlet/icon.svg';

export const goalOptions: FlowOption[] = [
  {
    name: 'The goal',
    note: 'Each environment gets its own kernel and its own Docker engine, away from the ones on your computer. Not supported yet.',
    title: 'Each test environment is a machine with its own containers',
    description:
      'Tinfra asks Nestlet for an environment. Nestlet boots a machine with its own Docker engine, which runs the containers of that environment.',
    nodes: [
      {
        label: 'Tinfra',
        detail: ['asks for an', 'environment'],
        logo: '/images/tinfra/icon.svg',
      },
      { label: 'Nestlet', detail: ['creates it', 'and removes it'], logo },
      {
        label: 'Linux machine',
        detail: ['its own kernel', 'its own Docker'],
        icon: 'server',
      },
      { label: 'Containers', detail: ['api, database', 'and cache'], icon: 'snapshot' },
    ],
    wires: ['from a test', 'boot', 'run inside'],
  },
  {
    name: 'What works today',
    note: 'One HTTP service per machine. Nestlet uses its image as the filesystem and forwards its port to localhost, so the test only sees a URL.',
    title: 'Tinfra runs one service image in a Nestlet machine',
    description:
      'Tinfra asks Nestlet for a service. Nestlet boots a machine from the service image and forwards its port to the loopback address of the host.',
    nodes: [
      {
        label: 'Tinfra',
        detail: ['asks for one', 'HTTP service'],
        logo: '/images/tinfra/icon.svg',
      },
      { label: 'Nestlet', detail: ['boots its image', 'without Docker'], logo },
      { label: 'Linux machine', detail: ['its own kernel', 'one service'], icon: 'server' },
      { label: 'Your test', detail: ['receives a URL', 'on localhost'], icon: 'code' },
    ],
    wires: ['from a test', 'boot', 'forward port'],
  },
];

export const bindingsOptions: FlowOption[] = [
  {
    name: 'TypeScript',
    note: 'A native addon turns each call into promises. It is loaded only after its SHA-256 has been checked.',
    title: 'TypeScript reaches the runtime through a Node-API addon',
    description:
      'The TypeScript SDK calls a Node-API addon, which calls the C interface of the Rust runtime.',
    nodes: [
      { label: 'TypeScript', detail: ['promises', 'await using'], icon: 'code' },
      {
        label: 'Node-API addon',
        detail: ['native module', 'in its own package'],
        icon: 'config',
      },
      { label: 'C interface', detail: ['same for all', 'protobuf bytes'], icon: 'merge' },
      { label: 'Rust runtime', detail: ['same process', 'same service'], logo },
    ],
    wires: ['call', 'C call', 'dispatch'],
  },
  {
    name: 'Python',
    note: 'There is no compiled extension to write: ctypes loads the shared library, and asyncio waits on the file descriptors that it offers.',
    title: 'Python reaches the runtime through ctypes',
    description:
      'The Python SDK loads the shared library with ctypes and calls the C interface of the Rust runtime.',
    nodes: [
      { label: 'Python', detail: ['asyncio', 'async with'], icon: 'code' },
      { label: 'ctypes', detail: ['shared library', 'inside the wheel'], icon: 'config' },
      { label: 'C interface', detail: ['same for all', 'protobuf bytes'], icon: 'merge' },
      { label: 'Rust runtime', detail: ['same process', 'same service'], logo },
    ],
    wires: ['call', 'C call', 'dispatch'],
  },
  {
    name: 'Go',
    note: 'The runtime is linked into your binary and the engine is embedded in it, so you deploy a single file. The binary grows accordingly.',
    title: 'Go links the runtime into the application',
    description: 'The Go SDK uses cgo to call the C interface of a statically linked Rust runtime.',
    nodes: [
      { label: 'Go', detail: ['contexts', 'and errors'], icon: 'code' },
      { label: 'cgo', detail: ['static library', 'in your binary'], icon: 'config' },
      { label: 'C interface', detail: ['same for all', 'protobuf bytes'], icon: 'merge' },
      { label: 'Rust runtime', detail: ['same process', 'same service'], logo },
    ],
    wires: ['call', 'C call', 'dispatch'],
  },
];

export const copiesOptions: FlowOption[] = [
  {
    name: 'Fork',
    note: 'A second machine, right now. Files written before the fork are there; running processes are not. The source keeps running, and destroying either one leaves the other alone.',
    title: 'A fork boots a new machine from a live copy of the disk',
    description:
      'The disk of a running machine is captured without stopping it, and a new machine boots from the captured files.',
    nodes: [
      { label: 'Running machine', detail: ['keeps running', 'meanwhile'], icon: 'server' },
      {
        label: 'Disk, right now',
        detail: ['files only', 'no name to manage'],
        icon: 'storage',
      },
      {
        label: 'New machine',
        detail: ['boots from cold', 'no network by default'],
        icon: 'server',
      },
    ],
    wires: ['capture', 'boot'],
  },
  {
    name: 'Disk snapshot',
    note: 'A named starting point. It stays on disk until you remove it, so another program can start from it tomorrow with Machine.start({ snapshot: "ready" }), even if the image has been deleted.',
    title: 'A disk snapshot keeps the files under a name',
    description:
      'The disk of a running machine is saved under a name. Machines started later boot from those files with their own resources.',
    nodes: [
      { label: 'Running machine', detail: ['keeps running', 'meanwhile'], icon: 'server' },
      {
        label: 'Named snapshot',
        detail: ['files only', 'stays until removed'],
        icon: 'storage',
      },
      {
        label: 'New machine',
        detail: ['boots from cold', 'any later run'],
        icon: 'server',
      },
    ],
    wires: ['save', 'boot'],
  },
  {
    name: 'Memory snapshot',
    note: 'Processes continue exactly where they were. The restored machine has no network and shares its machine ID and SSH host keys with the source. It lasts only as long as the runtime or host that took it.',
    title: 'A memory snapshot continues the running processes',
    description:
      'The disk and memory of a system-disk machine are saved together. A restore continues its processes instead of booting.',
    nodes: [
      {
        label: 'Running machine',
        detail: ['system disk', 'without a network'],
        icon: 'server',
      },
      {
        label: 'Disk + memory',
        detail: ['processes included', 'secrets included'],
        icon: 'snapshot',
      },
      {
        label: 'Restored machine',
        detail: ['does not boot', 'shared identity'],
        icon: 'server',
      },
    ],
    wires: ['save', 'continue'],
  },
];
