import { ref } from '../../../src/runtime/resources';
import { container } from '../../../src/runtime/resources/providers';

const api = container({
  image: 'x',
  endpoints: {
    url: { protocol: 'http', port: 8080 },
    inventory: { protocol: 'grpc', port: 50051 },
  },
  ready: { type: 'http', path: '/health', endpoint: 'url' },
});

// The declared names are the outputs, and the protocols stay literal for clients to select by.
ref(api, 'url');
ref(api, 'inventory');
export const inventory: 'grpc' | undefined = api.config.endpoints?.inventory.protocol;
// @ts-expect-error -- not a declared endpoint
ref(api, 'uri');
// @ts-expect-error -- there is no implicit address output
ref(api, 'host');

const derived = container({
  image: 'x',
  endpoints: { url: { protocol: 'postgres', port: 5432 } },
  expose: { url: ({ host }) => host, password: () => 'x' },
});
ref(derived, 'url');
ref(derived, 'password');
// @ts-expect-error -- neither an endpoint nor a key of expose
ref(derived, 'port');

const job = container({ image: 'x', ready: { type: 'exec', command: ['true'] } });
// @ts-expect-error -- a container without endpoints has no outputs
ref(job, 'url');

container({
  image: 'x',
  endpoints: { url: { protocol: 'http', port: 80 } },
  // @ts-expect-error -- readiness names a declared endpoint
  ready: { type: 'tcp', endpoint: 'uri' },
});
container({
  image: 'x',
  endpoints: { inventory: { protocol: 'grpc', port: 50051 } },
  // @ts-expect-error -- an HTTP probe needs an endpoint that speaks HTTP
  ready: { type: 'http', path: '/', endpoint: 'inventory' },
});
// @ts-expect-error -- ports are declared in endpoints
container({ image: 'x', port: 80 });
// @ts-expect-error -- host paths and volumes are declared in mounts
container({ image: 'x', binds: { '/a': '/b' } });
container({
  image: 'x',
  // @ts-expect-error -- a volume has no source
  mounts: [{ type: 'volume', source: '/a', target: '/b' }],
});
