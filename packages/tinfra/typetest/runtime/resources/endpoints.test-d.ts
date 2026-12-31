import { ref } from '../../../src/runtime/resources';
import type { Isolation } from '../../../src/runtime/resources';
import { container, external } from '../../../src/runtime/resources/providers';
import { job, port, service, serviceWith } from '../../../src/runtime/resources/processes';

const command = ['api'];
const ready = { type: 'tcp' } as const;
const http = { protocol: 'http' } as const;

const api = service({ command, ready, listen: { env: 'PORT' }, endpoints: { url: http } });
api.endpoints.url.protocol satisfies 'http';
api.provider.ownership satisfies 'owned';
ref(api, 'url');
serviceWith({})({ command, ready, endpoints: { url: { protocol: 'grpc' } } }).endpoints.url
  .protocol satisfies 'grpc';
// @ts-expect-error -- `listen` alone says nothing about the protocol
service({ command, ready }).endpoints.url satisfies unknown;
// @ts-expect-error -- only `url` has an address
service({ command, ready, endpoints: { url: http, admin: http } });
// @ts-expect-error -- a process without a port has no address
service({ command, ready: { type: 'started' }, endpoints: { url: http } });
job({ command }).endpoints satisfies undefined;
port().provider.ownership satisfies 'owned';

const borrowed = external({ url: 'https://x', admin: 'x:1' }, { endpoints: { url: http } });
borrowed.endpoints.url.protocol satisfies 'http';
borrowed.provider.ownership satisfies 'borrowed';
borrowed.config.url satisfies 'https://x';
// @ts-expect-error -- `admin` declared no protocol
borrowed.endpoints.admin satisfies unknown;
// @ts-expect-error -- not one of the outputs
external({ url: 'x' }, { endpoints: { admin: http } });

const box = container({ image: 'x', endpoints: { url: { protocol: 'http', port: 80 } } });
box.endpoints.url.protocol satisfies 'http';
box.endpoints.url.port satisfies 80;
box.provider.ownership satisfies 'owned';
const bare = container({ image: 'x', ready: { type: 'exec', command: ['true'] } });
// @ts-expect-error -- it declares no endpoint
bare.endpoints.url satisfies unknown;
// @ts-expect-error -- a plain container cannot give a test its own copy
box.isolation satisfies Isolation;
