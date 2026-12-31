import { ref, template } from '../../../src/runtime/resources';
import type { Handle } from '../../../src/runtime/resources';
import { port, service, serviceWith } from '../../../src/runtime/resources/processes';

declare const database: Handle<{ url: string; port: string }>;
const reserved = port();
const ready = { type: 'tcp' } as const;
const command = ['api'];

service({ command, ready, listen: { env: 'PORT' } });
service({ command, ready, listen: { env: 'PORT', port: 8080 } });
service({ command, ready, listen: { port: ref(reserved, 'port') } });
serviceWith({})({ command, ready, listen: { port: ref(database, 'port') } });

// @ts-expect-error -- a URL is not a port
service({ command, ready, listen: { port: ref(database, 'url') } });
// @ts-expect-error -- neither is a string built from references
service({ command, ready, listen: { port: template`${ref(reserved, 'port')}` } });
// @ts-expect-error -- `listen` needs the variable or the port
service({ command, ready, listen: {} });
// @ts-expect-error -- no other keys
service({ command, ready, listen: { env: 'PORT', host: 'localhost' } });
// @ts-expect-error -- the flat option is gone
service({ command, ready, port: 8080 });

// A service that needs no port has no `url`, also with a group of conditions.
const portless = service({ command, ready: { all: [{ type: 'log', matches: /up/ }] } });
const served = service({ command, ready: { all: [ready, { type: 'log', matches: /up/ }] } });
void ref(served, 'url');
void ref(portless, 'log');
// @ts-expect-error -- no `url` without tcp, http or `listen`
void ref(portless, 'url');
// @ts-expect-error -- a command needs a container
service({ command, ready: { all: [{ type: 'exec', command: ['true'] }] } });
