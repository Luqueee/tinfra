import { container } from '../../../../src/infrastructure';
import { tinfra } from '../../../../src/runtime/environment';
import type {
  ClientFactory,
  EndpointRequirement,
} from '../../../../src/runtime/environment/clients';

/*
 * Completion positions for the TypeScript LanguageService. Inside each empty name the editor offers
 * the endpoints that speak the protocol written next to it: `url` and `admin` for http, `inventory`
 * for grpc. The factory infers its whole requirement, which is what lets the protocol filter them.
 */

declare function factory<const Requirement extends EndpointRequirement>(
  endpoint: Requirement,
): ClientFactory<unknown> & { readonly endpoint: Requirement };

const shop = container({
  image: 'shop:1.0',
  endpoints: {
    url: { protocol: 'http', port: 8080 },
    admin: { protocol: 'http', port: 8081 },
    inventory: { protocol: 'grpc', port: 50051 },
  },
  ready: { type: 'tcp', endpoint: 'url' },
});

// @ts-expect-error -- no endpoint has an empty name; completes `url` and `admin`
void tinfra.bind('api', shop, { client: factory({ protocol: 'http', name: '' }) });
// @ts-expect-error -- completes `url` and `admin`
void tinfra.bind('api', shop, { clients: { ops: factory({ protocol: 'http', name: '' }) } });
// @ts-expect-error -- completes `inventory`
void tinfra.bind('api', shop, { clients: { stock: factory({ protocol: 'grpc', name: '' }) } });
