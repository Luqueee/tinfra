import { container } from '../../../src/runtime/resources/providers';
import type { Ready } from '../../../src/runtime/resources/providers';

const endpoints = {
  url: { protocol: 'http', port: 80 },
  wire: { protocol: 'tcp', port: 81 },
} as const;

container({
  image: 'x',
  endpoints,
  ready: {
    all: [
      { type: 'imageHealth' },
      { type: 'log', matches: /up/ },
      {
        any: [
          { type: 'http', path: '/ready', endpoint: 'url' },
          { type: 'tcp', endpoint: 'wire' },
        ],
      },
      { type: 'probe', probe: async (outputs, { signal }) => !signal.aborted && 'url' in outputs },
    ],
    timeoutMs: 1000,
  },
});
// A container without ports waits for what needs none.
container({ image: 'x', ready: { any: [{ type: 'log', matches: /up/ }] } });

// What a technology declares fits a container.
declare const own: Ready;
container({ image: 'x', endpoints, ready: own });

const wire = { type: 'http', path: '/', endpoint: 'wire' } as const;
// @ts-expect-error -- `wire` does not speak HTTP, also inside a group
container({ image: 'x', endpoints, ready: { any: [wire] } });
const unknown = { type: 'tcp', endpoint: 'admin' } as const;
// @ts-expect-error -- not a declared endpoint, however deep
container({ image: 'x', endpoints, ready: { all: [{ any: [unknown] }] } });
// @ts-expect-error -- a group has at least one condition
({ all: [] }) satisfies Ready;
const tcp = { type: 'tcp' } as const;
// @ts-expect-error -- one kind of group at a time
({ all: [tcp], any: [tcp] }) satisfies Ready;
