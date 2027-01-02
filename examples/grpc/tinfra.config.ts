import { fileURLToPath } from 'node:url';
import { tinfra } from 'tinfra';
import { service } from 'tinfra/resources';
import { grpc } from 'tinfra/protocols';

const t = tinfra.bind(
  'api',
  service({
    command: [process.execPath, fileURLToPath(new URL('./server.ts', import.meta.url))],
    listen: { env: 'PORT' },
    ready: { type: 'tcp', timeoutMs: 5000 },
    // `url` speaks gRPC, so a gRPC client can be bound to it.
    endpoints: { url: { protocol: 'grpc' } },
  }),
  {
    // `tinfra generate` writes the modules of this descriptor set; the configuration imports none.
    source: { kind: 'descriptor', path: 'greeter.binpb' },
    client: grpc.bindGenerated({ service: 'greeter.v1.Greeter', security: { kind: 'insecure' } }),
  },
);

export default t;
